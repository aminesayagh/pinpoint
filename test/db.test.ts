import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as db from '../src/lib/db.ts';

const page = {
  page_url: 'https://example.com/a',
  metadata: { viewport_width: 1280, viewport_height: 800 },
};
const text = (t: string) => ({ content: { text: t } });

test('session lifecycle, comment order, media and cascade delete', async () => {
  const s1 = await db.createSession({ name: 'One' });
  const s2 = await db.createSession({});
  const status = async (id: string) => (await db.getSession(id))?.status;
  assert.equal(
    await status(s1.id),
    db.SESSION_STATUS.paused,
    'starting a session pauses the other',
  );
  assert.equal(await status(s2.id), db.SESSION_STATUS.in_progress);

  const a = await db.addComment(
    { ...page, ...text('first'), session_id: s1.id },
    new Blob(['png']),
  );
  const b = await db.addComment({ ...page, ...text('page-level'), session_id: s1.id });
  await db.addComment({ ...page, ...text('other session'), session_id: s2.id }, new Blob(['png']));
  assert.deepEqual(
    (await db.listComments(s1.id)).map((c) => c.sequence_number),
    [1, 2],
  );
  const shot = await db.getMedia(a.id, db.MEDIA_TYPE.element_screenshot);
  assert.equal(shot?.comment_id, a.id);
  assert.equal(await db.getMedia(b.id, db.MEDIA_TYPE.element_screenshot), undefined);

  await db.editComment(a.id, 'edited');
  assert.equal((await db.listComments(s1.id))[0]?.content.text, 'edited');

  await db.deleteComment(b.id);
  const c = await db.addComment({ ...page, ...text('later'), session_id: s1.id });
  assert.equal(c.sequence_number, 2, 'sequence continues after the highest one');

  await db.deleteSession(s1.id);
  assert.equal(await db.getSession(s1.id), undefined);
  assert.deepEqual(await db.listComments(s1.id), []);
  assert.equal(await db.getMedia(a.id, db.MEDIA_TYPE.element_screenshot), undefined);
  assert.equal((await db.listComments(s2.id)).length, 1, 'other sessions untouched');
});

test('a comment is a draft, then not confirmed once its issue is requested, then sent', async () => {
  const s = await db.createSession({});
  const c = await db.addComment({ ...page, ...text('Price is wrong'), session_id: s.id });
  const statusOf = async () => (await db.listComments(s.id)).find((x) => x.id === c.id)?.status;
  assert.equal(await statusOf(), 'draft');
  const { issue } = await db.claimComment(c.id, () => 'Checkout · Price is wrong');
  assert.equal(await statusOf(), 'unconfirmed');
  await assert.rejects(
    db.claimComment(c.id, () => 'again'),
    /being sent/,
    'never claimed twice',
  );
  await db.confirmIssue(issue.id, 'WEB-1', 'https://linear.app/x/issue/WEB-1');
  assert.equal(await statusOf(), 'sent');
  const other = await db.addComment({ ...page, ...text('Refused'), session_id: s.id });
  await db.claimComment(other.id, () => 'x');
  await db.dropIssue(other.id);
  assert.equal((await db.listComments(s.id)).find((x) => x.id === other.id)?.status, 'draft');
  assert.equal(
    (await db.claimComment(other.id, () => 'x')).issue.id,
    other.id,
    'after a drop, the next send asks for the same issue: the board refuses a twin',
  );
  // Claimed: it can no longer be edited, split or deleted here.
  await assert.rejects(db.deleteComment(other.id), /being sent/);
  await assert.rejects(db.setCommentImages(other.id, []), /being sent/);
  // An edit or a resize is all or nothing: refused whole, the text stays as it was.
  await assert.rejects(db.editComment(other.id, 'y', [new Blob(['i'])]), /being sent/);
  await assert.rejects(db.resizeComment(other.id, undefined, new Blob(['s'])), /being sent/);
  assert.equal((await db.getComment(other.id))?.content.text, 'Refused');
  await db.dropIssue(other.id);
  await db.editComment(other.id, 'Edited', [new Blob(['i'])]);
  assert.equal((await db.getComment(other.id))?.content.text, 'Edited');
  assert.equal((await db.listCommentImages(other.id)).length, 1);
  await db.deleteComment(other.id);
  assert.equal(await (await db.db()).get('issues', other.id), undefined, 'no orphan issue');
});

test('a send cut off mid-upload is released; one already asked of the board stays', async () => {
  const s = await db.createSession({ name: 'Has a parent issue' });
  const uploading = await db.addComment({ ...page, ...text('Uploading'), session_id: s.id });
  const asked = await db.addComment({ ...page, ...text('Asked'), session_id: s.id });
  await db.claimComment(uploading.id, () => 'x');
  await db.claimComment(asked.id, () => 'y');
  assert.equal(await db.requestedIssue(asked.id), true);
  assert.equal(await db.requestedIssue(asked.id), false, 'asked once');
  await db.releaseUploads();
  const status = async (id: string) => (await db.getComment(id))?.status;
  assert.equal(await status(uploading.id), 'draft', 'the board was never asked: a draft again');
  assert.equal(await status(asked.id), 'unconfirmed', 'may exist on the board: kept');
  assert.equal((await db.getSession(s.id))?.name, 'Has a parent issue', 'the parent issue stays');
  assert.equal(await db.requestedIssue(uploading.id), false, 'a released send asks nothing');
});

test("a comment needs its session; a parent issue that is also a comment's issue survives", async () => {
  await assert.rejects(
    db.addComment({ ...page, ...text('Lost'), session_id: 'gone' }),
    /no longer exists/,
  );
  const a = await db.createSession({});
  const c = await db.addComment({ ...page, ...text('Sent'), session_id: a.id });
  await db.claimComment(c.id, () => 'Sent');
  await db.requestedIssue(c.id);
  await db.confirmIssue(c.id, 'WEB-9', 'u9');
  // That sent comment's issue is picked as another session's parent, then that session goes.
  const b = await db.createSession({});
  await db.setSessionParent(b.id, { id: c.id, external_id: 'WEB-9', title: 'Sent', url: 'u9' });
  await db.deleteSession(b.id);
  assert.equal((await db.getComment(c.id))?.status, 'sent', 'still sent');
});

test("a session's name is its parent issue's title", async () => {
  const s = await db.createSession({ name: 'Shop review' });
  assert.ok(s.parent_issue_id, 'naming records the parent issue');
  assert.equal((await db.getSession(s.id))?.name, 'Shop review');
  await db.renameSession(s.id, 'Checkout review');
  assert.equal((await db.getSession(s.id))?.name, 'Checkout review');
  await db.renameSession(s.id, '');
  const unnamed = await db.getSession(s.id);
  assert.equal(unnamed?.name, undefined);
  assert.equal(unnamed?.parent_issue_id, undefined, 'an unsent parent issue goes with the name');
  await new Promise((r) => setTimeout(r, 5)); // a later millisecond: "newest" is then clear
  const later = await db.createSession({});
  await db.renameSession(later.id, 'Named later');
  assert.equal((await db.getSession(later.id))?.name, 'Named later');
  assert.equal((await db.listSessions())[0]?.id, later.id, 'newest first');
});

test('deleting a comment deletes its answers too, and nothing else', async () => {
  const s = await db.createSession({});
  const c = await db.addComment({ ...page, ...text('Size list'), session_id: s.id });
  const answer = await db.addComment({
    ...page,
    ...text('Same on mobile'),
    session_id: s.id,
    parent_comment_id: c.id,
  });
  const other = await db.addComment({ ...page, ...text('Other'), session_id: s.id });
  assert.equal((await db.getComment(answer.id))?.status, 'draft');
  await db.deleteComment(c.id);
  assert.equal(await db.getComment(c.id), undefined);
  assert.equal(await db.getComment(answer.id), undefined, 'the answer goes with it');
  assert.ok(await db.getComment(other.id));
});

test('answers sit under their comment, and one can be made its own issue', async () => {
  const s = await db.createSession({});
  const c = await db.addComment(
    {
      ...page,
      ...text('Size list'),
      session_id: s.id,
      element: {
        selector: '#size',
        tag: 'ul',
        x: 1,
        y: 2,
        width: 3,
        height: 4,
        page_x: 5,
        page_y: 6,
      },
    },
    new Blob(['png'], { type: 'image/png' }),
  );
  const a = await db.addComment({
    ...text('Same on mobile'),
    session_id: s.id,
    parent_comment_id: c.id,
    metadata: c.metadata,
  });
  let list = await db.listComments(s.id);
  assert.deepEqual(
    list.map((x) => [x.id, x.answers.map((y) => y.id)]),
    [[c.id, [a.id]]],
    'the answer is not a comment of its own',
  );
  assert.equal((await db.commentCounts()).get(s.id)?.total, 1);

  const split = await db.splitAnswer(a.id);
  assert.equal(split.sequence_number, 2);
  assert.deepEqual(split.element, c.element, 'keeps a copy of the element');
  assert.ok(split.element?.selector, 'the parent had an element');
  const shot = await db.getMedia(a.id, db.MEDIA_TYPE.element_screenshot);
  assert.equal(await shot?.file.text(), 'png', 'and of the screenshot');
  const kept = await db.getComment(c.id);
  assert.deepEqual(
    kept?.element,
    split.element,
    'copied, not moved: the comment keeps its element',
  );
  const own = await db.getMedia(c.id, db.MEDIA_TYPE.element_screenshot);
  assert.equal(await own?.file.text(), 'png', 'and its screenshot');
  list = await db.listComments(s.id);
  assert.deepEqual(
    list.map((x) => [x.sequence_number, x.answers.length]),
    [
      [1, 0],
      [2, 0],
    ],
  );
});

test('an answer needs its comment, still a draft', async () => {
  const s = await db.createSession({});
  const c = await db.addComment({ ...page, ...text('Size list'), session_id: s.id });
  const answer = { ...text('Same on mobile'), session_id: s.id, metadata: page.metadata };
  await db.claimComment(c.id, () => 'Size list');
  await assert.rejects(db.addComment({ ...answer, parent_comment_id: c.id }), /no longer/);
  await assert.rejects(db.addComment({ ...answer, parent_comment_id: 'gone' }), /no longer/);
});

test('an ended session still takes answers on its drafts, not new comments', async () => {
  const s = await db.createSession({});
  const draft = await db.addComment({ ...page, ...text('Size list'), session_id: s.id });
  const sent = await db.addComment({ ...page, ...text('Pay now'), session_id: s.id });
  await db.claimComment(sent.id, () => 'Pay now');
  await db.setSessionStatus(s.id, db.SESSION_STATUS.ended);
  const answer = { ...text('Same on mobile'), session_id: s.id, metadata: page.metadata };
  await db.addComment({ ...answer, parent_comment_id: draft.id });
  assert.equal((await db.getComment(draft.id))?.answers.length, 1);
  await assert.rejects(db.addComment({ ...answer, parent_comment_id: sent.id }), /no longer/);
  await assert.rejects(db.addComment({ ...page, ...text('New'), session_id: s.id }), /ended/);
});

test('a board issue picked for two sessions stays while one of them is left', async () => {
  const parent = { id: 'lin-1', external_id: 'WEB-42', title: 'Checkout redesign', url: 'u' };
  const a = await db.createSession({ parent });
  const b = await db.createSession({ parent });
  await db.deleteSession(a.id);
  assert.equal((await db.getSession(b.id))?.name, 'Checkout redesign');
});

test('all sent once every comment is in Linear; an ended session can continue', async () => {
  const s = await db.createSession({});
  const other = await db.createSession({});
  const a = await db.addComment({ ...page, ...text('One'), session_id: s.id });
  const b = await db.addComment({ ...page, ...text('Two'), session_id: s.id });
  await db.claimComment(a.id, () => 'One');
  await db.confirmIssue(a.id, 'WEB-1', 'u1');
  assert.equal(await db.allSent(s.id), false, 'one is still a draft');
  await db.claimComment(b.id, () => 'Two');
  assert.equal(await db.allSent(s.id), false, 'one is not confirmed');
  await db.confirmIssue(b.id, 'WEB-2', 'u2');
  assert.equal(await db.allSent(s.id), true);
  // MAS-253: Review done ends it; Continue review brings it back, and pauses the other one.
  await db.setSessionStatus(other.id, db.SESSION_STATUS.in_progress);
  await db.setSessionStatus(s.id, db.SESSION_STATUS.ended);
  assert.ok((await db.getSession(s.id))?.ended_at);
  await assert.rejects(db.addComment({ ...page, ...text('Three'), session_id: s.id }), /ended/);
  await db.setSessionStatus(s.id, db.SESSION_STATUS.in_progress);
  assert.equal((await db.getSession(s.id))?.status, db.SESSION_STATUS.in_progress);
  assert.equal((await db.getSession(s.id))?.ended_at, undefined);
  assert.equal((await db.getSession(other.id))?.status, db.SESSION_STATUS.paused);
  // Back pauses only a session in progress: an ended one stays ended, with its end time.
  await db.setSessionStatus(s.id, db.SESSION_STATUS.ended);
  await db.setSessionStatus(s.id, db.SESSION_STATUS.paused, db.SESSION_STATUS.in_progress);
  assert.equal((await db.getSession(s.id))?.status, db.SESSION_STATUS.ended);
  assert.ok((await db.getSession(s.id))?.ended_at);
});

test('UC-157: a paused session ends once all its comments are sent, not before', async () => {
  const s = await db.createSession({});
  await db.createSession({}); // pauses s
  const a = await db.addComment({ ...page, ...text('One'), session_id: s.id });
  const b = await db.addComment({ ...page, ...text('Two'), session_id: s.id });
  const status = async () => (await db.getSession(s.id))?.status;
  await db.claimComment(a.id, () => 'One');
  await db.confirmIssue(a.id, 'WEB-1', 'u1');
  await db.endIfAllSent(s.id);
  assert.equal(await status(), db.SESSION_STATUS.paused, 'one is still a draft');
  await db.claimComment(b.id, () => 'Two');
  await db.confirmIssue(b.id, 'WEB-2', 'u2');
  await db.endIfAllSent(s.id);
  assert.equal(await status(), db.SESSION_STATUS.ended);
  // A session in progress is never ended this way.
  await db.setSessionStatus(s.id, db.SESSION_STATUS.in_progress);
  await db.endIfAllSent(s.id);
  assert.equal(await status(), db.SESSION_STATUS.in_progress);
  // Paused by another session while all is sent, with no screen showing it: it ends too.
  await db.createSession({});
  assert.equal(await status(), db.SESSION_STATUS.ended);
  await db.setSessionStatus(s.id, db.SESSION_STATUS.in_progress);
  await db.setSessionStatus(s.id, db.SESSION_STATUS.paused);
  assert.equal(await status(), db.SESSION_STATUS.ended, 'paused with nothing left to send');
});

test('the connected person is kept once per board, and forgotten on disconnect', async () => {
  await db.saveBoard({ connected_at: '2026-01-01T00:00:00Z' });
  await db.saveUser({ id: 'u1', name: 'Amine', avatar_url: 'https://x/a.png' });
  const first = await db.getUser();
  assert.equal(first?.name, 'Amine');
  assert.equal(first?.is_agent, false);
  await db.saveUser({ id: 'u1', name: 'Amine S.' });
  assert.equal(
    (await db.getUser())?.created_at,
    first?.created_at,
    'the same person keeps their date',
  );
  await db.saveUser({ id: 'u2', name: 'Sara' });
  assert.equal((await db.getUser())?.id, 'u2', 'another account replaces the first');
  await db.deleteUsers();
  assert.equal(await db.getUser(), undefined);
  // Its name arriving after the disconnect: not saved again.
  await db.saveBoard({ connected_at: undefined });
  await db.saveUser({ id: 'u1', name: 'Amine' });
  assert.equal(await db.getUser(), undefined);
});

test('editing a comment replaces its images, in the new order', async () => {
  const s = await db.createSession({});
  const c = await db.addComment(
    { ...page, ...text('With images'), session_id: s.id },
    undefined,
    undefined,
    [new Blob(['a']), new Blob(['b'])],
  );
  await db.setCommentImages(c.id, [new Blob(['b']), new Blob(['c'])]);
  const files = await Promise.all((await db.listCommentImages(c.id)).map((m) => m.file.text()));
  assert.deepEqual(files, ['b', 'c']);
});

test('UC-06: a session gets a name or a board issue at any time, either way round', async () => {
  const s = await db.createSession({});
  assert.equal((await db.getSession(s.id))?.name, undefined, 'no name at the start');
  await db.renameSession(s.id, 'Checkout');
  const named = await db.getSession(s.id);
  const board = { id: 'b-42', external_id: 'WEB-42', title: 'Checkout redesign', url: 'u' };
  await db.setSessionParent(s.id, board);
  const picked = await db.getSession(s.id);
  assert.equal(picked?.parent?.external_id, 'WEB-42');
  assert.equal(
    (await (await db.db()).get('issues', named!.parent_issue_id!)) ?? 'gone',
    'gone',
    'the name given before is dropped',
  );
  await db.renameSession(s.id, 'Checkout, round 2');
  const renamed = await db.getSession(s.id);
  assert.equal(renamed?.name, 'Checkout, round 2');
  assert.equal(renamed?.parent?.external_id, undefined, 'a new parent issue, not on the board');
  assert.equal(
    (await (await db.db()).get('issues', 'b-42'))?.title,
    'Checkout redesign',
    "the board's issue is never renamed",
  );
});

test('the trail waits while all is sent but a recording is still here (MAS-257)', async () => {
  const s = await db.createSession({});
  const c = await db.addComment({ ...page, ...text('One'), session_id: s.id });
  await db.addSessionVideo(s.id, new Blob(['rec']));
  assert.equal(await db.trailWaiting(s.id), false, 'a comment is still a draft');
  await db.claimComment(c.id, () => 'One');
  await db.confirmIssue(c.id, 'WEB-1', 'u1');
  assert.equal(await db.trailWaiting(s.id), true);
  await db.deleteSessionVideos(s.id);
  assert.equal(await db.trailWaiting(s.id), false, 'attached, so deleted here');
});

test('MAS-227: the trail stays right when it is deleted or forgotten between steps', async () => {
  const s = await db.createSession({ name: 'Trail tail' });
  const page = { url: 'https://shop.test/', width: 1280, height: 800, scale: 1 };
  const types = async () =>
    (await db.listInteractions(s.id)).map((i) => (i.step as { type: string }).type);
  await db.addInteraction(page, { type: 'click' });
  await db.addInteraction(page, { type: 'click' });
  assert.deepEqual(await types(), ['setViewport', 'navigate', 'click', 'click']);
  await db.deleteInteractions(s.id);
  await db.addInteraction(page, { type: 'click' });
  assert.deepEqual(await types(), ['setViewport', 'navigate', 'click'], 'starts again');
  await db.forgetSentInteractions(s.id, await db.listInteractions(s.id));
  await db.addInteraction({ ...page, url: 'https://shop.test/b' }, { type: 'click' });
  await db.addInteraction({ ...page, url: 'https://shop.test/b' }, { type: 'click' });
  assert.deepEqual(await types(), ['setViewport', 'navigate', 'click', 'click']);
});

test('MAS-227: console lines go to the session in progress when printed, even if it ends before they are written', async () => {
  const s = await db.createSession({ name: 'Logs' });
  const session_id = (await db.inProgressId())!;
  assert.equal(session_id, s.id);
  const line = {
    level: db.LOG_LEVEL.error,
    message: 'boom',
    page_url: 'https://a.test/',
    logged_at: '2026-01-01T00:00:00Z',
  };
  await db.setSessionStatus(s.id, db.SESSION_STATUS.ended);
  await db.addSessionLogs([{ ...line, session_id }]);
  assert.equal((await db.listSessionLogs(s.id)).length, 1, 'ended meanwhile: kept');
  await db.deleteSession(s.id);
  await db.addSessionLogs([{ ...line, session_id }]);
  assert.equal(
    (await db.listSessionLogs(s.id)).length,
    0,
    'deleted meanwhile: nothing left behind',
  );
});

// #183: the AI's local tables.

const put = async <S extends 'avatars' | 'stories' | 'story_runs' | 'story_run_steps'>(
  store: S,
  value: Record<string, unknown>,
) => (await db.db()).put(store, value as never);

/** An avatar, its story, one run in the session and one step. */
async function story(sessionId: string) {
  const id = () => crypto.randomUUID();
  const created_at = new Date().toISOString();
  const avatar = { id: id(), name: 'Nurse', who_they_are: 'Works at night', created_at };
  const s = {
    id: id(),
    avatar_id: avatar.id,
    text: 'Buy shoes',
    page_url: page.page_url,
    created_at,
  };
  const run = { id: id(), story_id: s.id, session_id: sessionId, status: 0, created_at };
  const step = {
    id: id(),
    story_run_id: run.id,
    position: 1,
    title: 'Choose a size',
    status: 3,
    actions: [],
  };
  for (const [store, v] of [
    ['avatars', avatar],
    ['stories', s],
    ['story_runs', run],
    ['story_run_steps', step],
  ] as const)
    await put(store, v);
  return { avatar, story: s, run, step };
}

test('the draft rule: AI drafts are found by a story or written by an agent, never answers', () => {
  assert.equal(db.isAiDraft({}), false, 'written by the reviewer');
  assert.equal(db.isAiDraft({ story_run_step_id: 's' }), true);
  assert.equal(db.isAiDraft({ ai_answer_id: 'a' }), true);
  assert.equal(
    db.isAiDraft({ ai_answer_id: 'a', parent_comment_id: 'c' }),
    false,
    "an agent's answer in a comment",
  );
  assert.equal(db.isAiDraft({ story_run_step_id: 's', validated_at: 'now' }), false, 'validated');
});

test('an AI draft has no number, and is never listed, counted or sent', async () => {
  const s = await db.createSession({});
  const { step } = await story(s.id);
  const mine = await db.addComment({ ...page, ...text('mine'), session_id: s.id });
  const draft = await db.addComment({
    ...page,
    ...text('found'),
    session_id: s.id,
    story_run_step_id: step.id,
  });
  assert.equal(draft.sequence_number, undefined);
  const next = await db.addComment({ ...page, ...text('mine again'), session_id: s.id });
  assert.equal(next.sequence_number, 2, 'a draft takes no number');
  assert.deepEqual(
    (await db.listComments(s.id)).map((c) => c.id),
    [mine.id, next.id],
  );
  assert.equal((await db.commentCounts()).get(s.id)?.total, 2);
  await assert.rejects(
    db.claimComment(draft.id, () => 'x'),
    /draft/,
  );
  const answer = await db.addComment({
    ...page,
    ...text('agent answer'),
    session_id: s.id,
    parent_comment_id: mine.id,
    ai_answer_id: 'a1',
  });
  assert.deepEqual(
    (await db.listComments(s.id))[0]?.answers.map((a) => a.id),
    [answer.id],
  );
});

test('deleting a session deletes its drafts and chat, and keeps its stories', async () => {
  const s = await db.createSession({});
  const { story: st, run, step } = await story(s.id);
  const draft = await db.addComment({
    ...page,
    ...text('found'),
    session_id: s.id,
    story_run_step_id: step.id,
  });
  const d = await db.db();
  await d.put('story_run_comments', { story_run_id: run.id, comment_id: draft.id, found: true });
  await d.put('chat_messages', {
    id: 'm1',
    session_id: s.id,
    page_url: page.page_url,
    screen: 1,
    created_at: '',
  });
  await d.put('ai_answers', { id: 'a1', chat_message_id: 'm1', status: 1, created_at: '' });
  await d.put('ai_answers', { id: 'a2', comment_id: draft.id, status: 1, created_at: '' });
  await db.deleteSession(s.id);
  assert.equal(await d.get('comments', draft.id), undefined);
  assert.equal(await d.count('story_run_comments'), 0);
  assert.equal(await d.get('chat_messages', 'm1'), undefined);
  assert.equal(await d.get('ai_answers', 'a1'), undefined);
  assert.equal(await d.get('ai_answers', 'a2'), undefined);
  assert.ok(await d.get('stories', st.id), 'the story stays');
  assert.equal(
    (await d.get('story_runs', run.id))?.session_id,
    undefined,
    'its run loses the session',
  );
  assert.equal((await d.get('story_runs', run.id))?.status, -1, 'and is stopped');
});

test('deleting a comment deletes the AI answers asked in it', async () => {
  const s = await db.createSession({});
  const c = await db.addComment({ ...page, ...text('mine'), session_id: s.id });
  const d = await db.db();
  await d.put('ai_answers', { id: 'q1', comment_id: c.id, status: 0, created_at: '' });
  await db.deleteComment(c.id);
  assert.equal(await d.get('ai_answers', 'q1'), undefined);
});

test('deleting a story or an avatar marks it deleted and drops its drafts; validated comments stay', async () => {
  const s = await db.createSession({});
  const one = await story(s.id);
  const draft = await db.addComment({
    ...page,
    ...text('found'),
    session_id: s.id,
    story_run_step_id: one.step.id,
  });
  const kept = await db.addComment({
    ...page,
    ...text('validated'),
    session_id: s.id,
    story_run_step_id: one.step.id,
    validated_at: new Date().toISOString(),
  });
  const reply = await db.addComment(
    { ...page, ...text('my answer'), session_id: s.id, parent_comment_id: draft.id },
    new Blob(['x']),
  );
  const d = await db.db();
  await db.deleteStory(one.story.id);
  assert.equal(await d.get('comments', reply.id), undefined, "the draft's answers go with it");
  assert.equal(await d.countFromIndex('media', 'comment_id', reply.id), 0, 'and their media');
  assert.equal((await d.get('story_runs', one.run.id))?.status, -1, 'its run is stopped');
  assert.ok((await d.get('stories', one.story.id))?.deleted_at);
  assert.equal(await d.get('comments', draft.id), undefined);
  assert.ok(await d.get('comments', kept.id));

  const two = await story(s.id);
  const draft2 = await db.addComment({
    ...page,
    ...text('found'),
    session_id: s.id,
    story_run_step_id: two.step.id,
  });
  await db.deleteAvatar(two.avatar.id);
  assert.ok((await d.get('avatars', two.avatar.id))?.deleted_at);
  assert.ok((await d.get('stories', two.story.id))?.deleted_at, 'its stories too');
  assert.equal(await d.get('comments', draft2.id), undefined);
});

test("UC-76: an AI answer can't be made its own issue", async () => {
  const s = await db.createSession({});
  const mine = await db.addComment({ ...page, ...text('mine'), session_id: s.id });
  const ai = await db.addComment({
    ...page,
    ...text('agent answer'),
    session_id: s.id,
    parent_comment_id: mine.id,
    ai_answer_id: 'a1',
  });
  await assert.rejects(db.splitAnswer(ai.id), /stays in its comment/);
  assert.equal((await db.getComment(ai.id))?.parent_comment_id, mine.id, 'it stays an answer');
});

// #184: the chat, an agent's answer and its drafts.

test('the chat lists each message with its answers and their comments, validated or not', async () => {
  const s = await db.createSession({});
  const m = await db.addChatMessage({
    session_id: s.id,
    page_url: page.page_url,
    screen: db.SCREEN.laptop,
  });
  const a = await db.addAiAnswer({ chat_message_id: m.id, agent: db.AGENT.prices });
  assert.equal((await db.listChat(s.id))[0]?.answers[0]?.status, db.AI_ANSWER_STATUS.pending);
  const one = await db.addComment({
    ...page,
    ...text('Fees appear late'),
    session_id: s.id,
    ai_answer_id: a.id,
  });
  // Drafts are listed by their time: two in the same millisecond would come in any order.
  await new Promise((ok) => setTimeout(ok, 5));
  const two = await db.addComment({
    ...page,
    ...text('Total is unclear'),
    session_id: s.id,
    ai_answer_id: a.id,
  });
  await db.setAiAnswer(a.id, { status: db.AI_ANSWER_STATUS.answered });
  await db.validateComment(two.id);
  const [msg] = await db.listChat(s.id);
  assert.equal(msg?.answers[0]?.status, db.AI_ANSWER_STATUS.answered);
  assert.deepEqual(
    msg?.answers[0]?.comments.map((c) => c.id),
    [one.id, two.id],
  );
  assert.deepEqual(await db.listChat('other'), []);
});

test('validating a draft gives it the next number, once', async () => {
  const s = await db.createSession({});
  await db.addComment({ ...page, ...text('mine'), session_id: s.id });
  const draft = await db.addComment({
    ...page,
    ...text('found'),
    session_id: s.id,
    ai_answer_id: 'a',
  });
  const done = await db.validateComment(draft.id);
  assert.equal(done.sequence_number, 2);
  assert.ok(done.validated_at);
  assert.equal(db.isAiDraft(done), false);
  assert.deepEqual(
    (await db.listComments(s.id)).map((c) => c.content.text),
    ['mine', 'found'],
  );
  await assert.rejects(db.validateComment(draft.id), /no longer a draft/);
  const mine = (await db.listComments(s.id))[0]!;
  await assert.rejects(db.validateComment(mine.id), /no longer a draft/, "the reviewer's own");
});

test('#184: an agent knows what the review says of a page; a check cut short can be run again', async () => {
  const s = await db.createSession({});
  const mine = await db.addComment({ ...page, ...text('mine'), session_id: s.id });
  await db.addComment({
    ...page,
    ...text('a reply'),
    session_id: s.id,
    parent_comment_id: mine.id,
  });
  await db.addComment({ ...page, ...text('a draft'), session_id: s.id, ai_answer_id: 'x' });
  await db.addComment({ ...page, ...text('other'), session_id: s.id, page_url: 'https://b.test/' });
  assert.deepEqual((await db.listTexts(s.id, page.page_url)).sort(), ['a draft', 'mine']);
  const lost = await db.addAiAnswer({ agent: db.AGENT.prices });
  const done = await db.addAiAnswer({ agent: db.AGENT.prices });
  await db.setAiAnswer(done.id, { status: db.AI_ANSWER_STATUS.answered });
  await db.failPendingAnswers();
  const d = await db.db();
  assert.equal((await d.get('ai_answers', lost.id))?.status, db.AI_ANSWER_STATUS.failed);
  assert.equal((await d.get('ai_answers', done.id))?.status, db.AI_ANSWER_STATUS.answered);
});

test('the Drafts group: AI drafts apart from the comments, each with its agent', async () => {
  const s = await db.createSession({});
  const m = await db.addChatMessage({
    session_id: s.id,
    page_url: page.page_url,
    screen: db.SCREEN.laptop,
  });
  const a = await db.addAiAnswer({ chat_message_id: m.id, agent: db.AGENT.prices });
  const mine = await db.addComment({ ...page, ...text('mine'), session_id: s.id });
  const draft = await db.addComment({
    ...page,
    ...text('Fees appear late'),
    session_id: s.id,
    ai_answer_id: a.id,
  });
  const drafts = await db.listDrafts(s.id);
  assert.deepEqual(
    drafts.map((c) => c.id),
    [draft.id],
  );
  assert.equal(drafts[0]?.agent, db.AGENT.prices);
  assert.deepEqual(
    (await db.listComments(s.id)).map((c) => c.id),
    [mine.id],
    'not among the comments',
  );
  await db.validateComment(draft.id);
  assert.deepEqual(await db.listDrafts(s.id), []);
  const [, validated] = await db.listComments(s.id);
  assert.equal(validated?.id, draft.id, 'validated, it goes with the others');
  assert.equal(validated?.agent, db.AGENT.prices, 'with its agent');
  assert.equal((await db.listComments(s.id))[0]?.agent, undefined, "the reviewer's own has none");
});
