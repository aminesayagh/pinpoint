import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as db from '../src/lib/db.ts';
import { linearClient } from '../src/features/board/linear/client.ts';
import { ensureParent, reconcile, sendBatch, sendTrail } from '../src/features/board/submit.ts';

/**
 * A fake Linear: answers by operation; `create` decides what issueCreate does per call. `attach`:
 * whether attachmentCreate succeeds; `onUpload`: runs while a file is being uploaded.
 */
function fakeLinear(
  create: (n: number) => Response | Error,
  { attach = true, onUpload }: { attach?: boolean; onUpload?: () => Promise<unknown> } = {},
) {
  const calls: { url: string; body?: string }[] = [];
  let creates = 0;
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    const body = typeof init?.body === 'string' ? init.body : undefined;
    calls.push({ url, body });
    if (url.startsWith('https://storage.test/')) {
      await onUpload?.();
      return new Response(null, { status: 200 });
    }
    if (body?.includes('attachmentCreate'))
      return Response.json({ data: { attachmentCreate: { success: attach } } });
    if (body?.includes('fileUpload')) {
      return Response.json({
        data: {
          fileUpload: {
            success: true,
            uploadFile: {
              uploadUrl: 'https://storage.test/put',
              assetUrl: 'https://uploads.linear.app/shot.png',
              headers: [{ key: 'x-goog-meta', value: '1' }],
            },
          },
        },
      });
    }
    const r = create(++creates);
    if (r instanceof Error) throw r;
    return r;
  }) as typeof fetch;
  return { fetchImpl, calls };
}

const ok = (n: number) =>
  Response.json({
    data: {
      issueCreate: {
        success: true,
        issue: { id: `id${n}`, identifier: `MAS-${n}`, url: `https://linear.app/i/MAS-${n}` },
      },
    },
  });

async function session(n: number) {
  const s = await db.createSession({ name: 'Shop review' });
  for (let i = 0; i < n; i++)
    await db.addComment(
      {
        session_id: s.id,
        content: { text: `Problem ${i + 1}` },
        page_url: 'https://shop.test/a',
        metadata: { viewport_width: 1280, viewport_height: 800 },
        element: {
          selector: 'main > button',
          tag: 'button',
          x: 0,
          y: 0,
          width: 10,
          height: 10,
          page_x: 0,
          page_y: 0,
        },
      },
      new Blob(['png'], { type: 'image/png' }),
    );
  return { s, items: await db.listComments(s.id) };
}
const saved = async (id: string) => db.listComments(id);

test('each comment becomes one issue, with its screenshot and context', async () => {
  const { s, items } = await session(2);
  const linear = fakeLinear(ok);
  const r = await sendBatch(linearClient('key', linear.fetchImpl), s, items, {
    teamId: 'team',
    projectId: 'proj',
    priority: 3,
  });
  assert.deepEqual(r, { created: 2, failed: 0, unknown: 0 });
  const after = await saved(s.id);
  assert.deepEqual(
    after.map((c) => [c.status, c.issue?.external_id]),
    [
      ['sent', 'MAS-1'],
      ['sent', 'MAS-2'],
    ],
  );
  const create = JSON.parse(linear.calls.find((c) => c.body?.includes('issueCreate'))!.body!);
  assert.equal(create.variables.input.id, after[0]!.issue_id, 'the local issue id is the issue id');
  assert.equal(create.variables.input.title, 'Problem 1');
  assert.equal(create.variables.input.projectId, 'proj');
  assert.equal(create.variables.input.priority, 3);
  const text: string = create.variables.input.description;
  assert.ok(
    // MAS-220: the words, where it is, then what it looks like.
    /^Problem 1\n\n\*\*Page:\*\* .+ · Desktop, \d+×\d+\n\n!\[Screenshot of the element\]\(https:\/\/uploads\.linear\.app\/shot\.png\)/.test(
      text,
    ),
  );
  assert.match(
    text,
    /\+\+\+ Technical context[\s\S]*`main > button`[\s\S]*comment #1[\s\S]*\+\+\+$/,
  );
  assert.doesNotMatch(text, /Review session/, 'the parent issue already names the session');
  const shot = await db.getMedia(after[0]!.id, db.MEDIA_TYPE.element_screenshot);
  assert.equal(shot, undefined, 'once in Linear, nothing stays in the browser');
});

test('refused, unclear and auth outcomes are kept apart', async () => {
  const { s, items } = await session(4);
  const linear = fakeLinear((n) =>
    n === 1
      ? Response.json({ errors: [{ message: 'Title too long' }] }, { status: 400 })
      : n === 2
        ? new TypeError('Failed to fetch')
        : Response.json(
            { errors: [{ message: 'x', extensions: { code: 'AUTHENTICATION_ERROR' } }] },
            { status: 401 },
          ),
  );
  const r = await sendBatch(linearClient('key', linear.fetchImpl), s, items, { teamId: 'team' });
  assert.equal(r.failed, 2);
  assert.equal(r.unknown, 1);
  assert.match(r.stoppedBy!, /ended the connection/);
  assert.deepEqual(
    (await saved(s.id)).map((c) => c.status),
    ['draft', 'unconfirmed', 'draft', 'draft'],
  );
});

test('unclear outcomes are checked in Linear, never resent blindly', async () => {
  const { s, items } = await session(3);
  for (const c of items) {
    await db.claimComment(c.id, () => 'x');
    await db.requestedIssue(c.id); // asked of Linear, then the panel closed
  }
  const [created, missing] = await saved(s.id);
  assert.ok((await saved(s.id)).every((c) => c.status === 'unconfirmed'));

  const fetchImpl = (async (_url: string, init?: RequestInit) => {
    const { query, variables } = JSON.parse(init!.body as string);
    assert.ok(!query.includes('issueCreate'), 'checking never creates');
    if (variables.id === created!.issue_id)
      return Response.json({
        data: {
          issue: { id: variables.id, identifier: 'MAS-9', url: 'https://linear.app/i/MAS-9' },
        },
      });
    if (variables.id === missing!.issue_id)
      return Response.json({ errors: [{ message: 'Entity not found: Issue' }] });
    throw new TypeError('Failed to fetch');
  }) as typeof fetch;
  const { reconcile } = await import('../src/features/board/submit.ts');
  const now = await saved(s.id);
  assert.equal(await reconcile(linearClient('key', fetchImpl), now[0]!), 'created');
  assert.equal(await reconcile(linearClient('key', fetchImpl), now[1]!), 'missing');
  assert.equal(await reconcile(linearClient('key', fetchImpl), now[2]!), 'unclear');
  const after = await saved(s.id);
  assert.deepEqual(
    after.map((c) => c.status),
    ['sent', 'draft', 'unconfirmed'],
  );
  assert.equal(after[0]!.issue?.external_id, 'MAS-9');
});

test('a failed local write while checking leaves it not confirmed, never throws', async () => {
  const { s, items } = await session(1);
  await db.claimComment(items[0]!.id, () => 'x');
  await db.requestedIssue(items[0]!.id);
  const [c] = await saved(s.id);
  const fetchImpl = (async () =>
    Response.json({
      data: { issue: { id: c!.issue_id, identifier: 'MAS-9', url: 'https://l/MAS-9' } },
    })) as unknown as typeof fetch;
  const put = IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put = () => {
    throw new DOMException('full', 'QuotaExceededError');
  };
  try {
    assert.equal(await reconcile(linearClient('key', fetchImpl), c!), 'unclear');
  } finally {
    IDBObjectStore.prototype.put = put;
  }
  assert.equal((await saved(s.id))[0]!.status, 'unconfirmed');
});

test('an unreadable answer to the issue request leaves it not confirmed, never a draft', async () => {
  const { s, items } = await session(1);
  const linear = fakeLinear(() => new Response('<html>oops</html>', { status: 200 }));
  const r = await sendBatch(linearClient('key', linear.fetchImpl), s, items, { teamId: 'team' });
  assert.equal(r.unknown, 1, 'it may exist in Linear');
  assert.equal((await saved(s.id))[0]!.status, 'unconfirmed');
});

test('a comment still uploading is never released by a check in Linear', async () => {
  const { items } = await session(1);
  const c = items[0]!;
  await db.claimComment(c.id, () => 'x');
  let asked = 0;
  const fetchImpl = (async () => {
    asked++;
    return Response.json({ errors: [{ message: 'Entity not found' }] });
  }) as typeof fetch;
  assert.equal(
    await reconcile(linearClient('key', fetchImpl), { ...c, issue_id: c.id }),
    'unclear',
  );
  assert.equal(asked, 0, 'Linear is not even asked');
  assert.equal((await db.getComment(c.id))?.status, 'unconfirmed', 'still claimed by its send');
});

test('a duplicate-id refusal confirms the existing issue instead of failing', async () => {
  const { s, items } = await session(1);
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    if (url.startsWith('https://storage.test/')) return new Response(null);
    const { query, variables } = JSON.parse(init!.body as string);
    if (query.includes('fileUpload'))
      return Response.json({
        data: {
          fileUpload: {
            success: true,
            uploadFile: { uploadUrl: 'https://storage.test/p', assetUrl: 'a', headers: [] },
          },
        },
      });
    if (query.includes('issueCreate'))
      return Response.json({ errors: [{ message: 'Entity already exists' }] });
    return Response.json({ data: { issue: { id: variables.id, identifier: 'MAS-4', url: 'u' } } });
  }) as typeof fetch;
  const r = await sendBatch(linearClient('key', fetchImpl), s, items, { teamId: 'team' });
  assert.deepEqual(r, { created: 1, failed: 0, unknown: 0 });
  assert.equal((await saved(s.id))[0]!.issue?.external_id, 'MAS-4');
});

test('a screenshot that fails to upload costs the screenshot, not the issue', async () => {
  const { s, items } = await session(1);
  const linear = fakeLinear(ok);
  const failingStorage = (async (url: string, init?: RequestInit) =>
    url.startsWith('https://storage.test/')
      ? new Response(null, { status: 500 })
      : linear.fetchImpl(url, init)) as typeof fetch;
  const r = await sendBatch(linearClient('key', failingStorage), s, items, { teamId: 'team' });
  assert.deepEqual(r, { created: 1, failed: 0, unknown: 0, mediaFailed: 1 });
  const create = linear.calls.find((c) => c.body?.includes('issueCreate'));
  assert.doesNotMatch(create!.body!, /Screenshot of the element/, 'created without it');
  assert.equal((await saved(s.id))[0]?.status, 'sent');
});

test('issues go by page, then window width, then time; each with the page screenshot too', async () => {
  const s = await db.createSession({ name: 'Order' });
  const add = (url: string, width: number) =>
    db.addComment(
      {
        session_id: s.id,
        content: { text: `${url} ${width}` },
        page_url: url,
        metadata: { viewport_width: width, viewport_height: 800 },
      },
      undefined,
      new Blob(['page'], { type: 'image/png' }),
    );
  await add('https://shop.test/b', 1280);
  await add('https://shop.test/a', 1280);
  await add('https://shop.test/a', 390);
  const linear = fakeLinear(ok);
  await sendBatch(linearClient('key', linear.fetchImpl), s, await db.listComments(s.id), {
    teamId: 't',
  });
  const creates = linear.calls.filter((c) => c.body?.includes('issueCreate')).map((c) => c.body!);
  assert.deepEqual(
    creates.map((b) => /shop\.test\/(\w) (\d+)/.exec(b)!.slice(1).join(' ')),
    ['a 390', 'a 1280', 'b 1280'],
  );
  assert.match(creates[0]!, /Screenshot of the page/);
});

test('the trail goes to the parent issue as a Recorder file, then is forgotten', async () => {
  const s = await db.createSession({ name: 'Trail' });
  const page = { url: 'https://shop.test/', width: 1280, height: 800, scale: 1 };
  await db.addInteraction(page);
  await db.addInteraction(page, { type: 'click', selectors: [['#buy']], offsetX: 1, offsetY: 2 });
  await db.addInteraction(page, { type: 'change', selectors: [['#q']], value: 'x' });
  assert.deepEqual(
    (await db.listInteractions(s.id)).map((i) => (i.step as { type: string }).type),
    ['setViewport', 'navigate', 'click', 'change'],
    'starts where the reviewer is, once, and keeps the order',
  );
  const linear = fakeLinear(ok);
  await sendTrail(linearClient('key', linear.fetchImpl), s, 'parent-1');
  const put = linear.calls.find((c) => c.url.startsWith('https://storage.test/'));
  assert.ok(put, 'the file was uploaded');
  const attach = linear.calls.find((c) => c.body?.includes('attachmentCreate'));
  assert.match(attach!.body!, /"issueId":"parent-1"/);
  assert.deepEqual(await db.listInteractions(s.id), []);
});

test('a refused attachment keeps the trail for the next try', async () => {
  const s = await db.createSession({ name: 'Trail refused' });
  const page = { url: 'https://shop.test/', width: 1280, height: 800, scale: 1 };
  await db.addInteraction(page, { type: 'click', selectors: [['#buy']], offsetX: 1, offsetY: 2 });
  const before = (await db.listInteractions(s.id)).length;
  const linear = fakeLinear(ok, { attach: false });
  await assert.rejects(sendTrail(linearClient('key', linear.fetchImpl), s, 'parent-1'));
  assert.equal((await db.listInteractions(s.id)).length, before, 'nothing forgotten');
});

test('steps recorded while the trail uploads stay for the next send', async () => {
  const s = await db.createSession({ name: 'Trail meanwhile' });
  const page = { url: 'https://shop.test/', width: 1280, height: 800, scale: 1 };
  await db.addInteraction(page, { type: 'click', selectors: [['#buy']], offsetX: 1, offsetY: 2 });
  const late = { type: 'change', selectors: [['#q']], value: 'late' };
  const linear = fakeLinear(ok, { onUpload: () => db.addInteraction(page, late) });
  await sendTrail(linearClient('key', linear.fetchImpl), s, 'parent-1');
  assert.deepEqual(
    (await db.listInteractions(s.id)).map((i) => (i.step as { type: string }).type),
    ['setViewport', 'navigate', 'change'],
    'only the step added during the upload is left, still starting where the reviewer was',
  );
  assert.deepEqual((await db.listInteractions(s.id)).at(-1)?.step, late);
});

test('a review without a board issue gets its parent created first, once', async () => {
  const s = await db.createSession({ name: 'Checkout review' });
  const fresh = (await db.getSession(s.id))!;
  const linear = fakeLinear(ok);
  const id = await ensureParent(linearClient('key', linear.fetchImpl), fresh, { teamId: 't' });
  assert.equal(id, fresh.parent!.id);
  assert.equal((await db.getSession(s.id))?.parent?.external_id, 'MAS-1');
  await ensureParent(linearClient('key', linear.fetchImpl), (await db.getSession(s.id))!, {
    teamId: 't',
  });
  assert.equal(linear.calls.filter((c) => c.body?.includes('issueCreate')).length, 1);
  await assert.rejects(
    ensureParent(linearClient('key'), (await db.getSession((await db.createSession({})).id))!, {
      teamId: 't',
    }),
    /Name this review/,
  );
});

test("the parent issue is a folder: it takes neither the comments' priority nor labels", async () => {
  const s = await db.createSession({ name: 'Folder' });
  const linear = fakeLinear(ok);
  const to = { teamId: 't', priority: 1, labelIds: ['bug'] };
  await ensureParent(linearClient('key', linear.fetchImpl), (await db.getSession(s.id))!, to);
  const body = linear.calls.find((c) => c.body?.includes('issueCreate'))!.body!;
  assert.doesNotMatch(body, /"priority"|"labelIds"/);
});

test('mentions become links in the prose only, never in code or in a link', async () => {
  const { issueDescription } = await import('../src/features/board/submit.ts');
  const s = await db.createSession({ name: 'Mentions' });
  await db.addComment({
    session_id: s.id,
    content: { text: 'Ask @sara. `npm i @sara` [ping @sara](https://x.io)' },
    page_url: 'https://shop.test/a',
    metadata: { viewport_width: 1280, viewport_height: 800 },
  });
  const [c] = await db.listComments(s.id);
  const sara = {
    id: '1',
    name: 'Sara',
    displayName: 'sara',
    url: 'https://linear.app/w/profiles/sara',
  };
  assert.equal(
    issueDescription(c!, s, undefined, undefined, [sara]).split('\n\n')[0],
    'Ask https://linear.app/w/profiles/sara. `npm i @sara` [ping @sara](https://x.io)',
  );
});

test('console entries: kept only for the session in progress, errors on their page in each issue, the whole log on the parent', async () => {
  const { issueDescription, sendConsole } = await import('../src/features/board/submit.ts');
  const s = await db.createSession({ name: 'Console' });
  const log = (level: number, message: string, page_url: string, logged_at: string) =>
    db.addSessionLog({ level: level as 1, message, page_url, logged_at });
  await log(
    db.LOG_LEVEL.error,
    'TypeError: x is undefined',
    'https://shop.test/a',
    '2026-01-01T00:00:01Z',
  );
  await log(db.LOG_LEVEL.warn, 'slow', 'https://shop.test/a', '2026-01-01T00:00:02Z');
  await log(db.LOG_LEVEL.error, 'other page', 'https://shop.test/b', '2026-01-01T00:00:03Z');
  await db.setSessionStatus(s.id, db.SESSION_STATUS.paused);
  await log(db.LOG_LEVEL.error, 'while paused', 'https://shop.test/a', '2026-01-01T00:00:04Z');
  const logs = await db.listSessionLogs(s.id);
  assert.equal(logs.length, 3, 'nothing while paused');

  const c = { ...(await db.listComments(s.id))[0], page_url: 'https://shop.test/a' };
  const errors = logs.filter((l) => l.level === db.LOG_LEVEL.error && l.page_url === c.page_url);
  const text = issueDescription(
    {
      id: 'c',
      sequence_number: 1,
      content: { text: 'Broken' },
      page_url: c.page_url,
      metadata: { viewport_width: 1280, viewport_height: 800 },
      created_at: '2026-01-01T00:00:05Z',
      answers: [],
    } as never,
    s,
    undefined,
    undefined,
    [],
    errors,
  );
  assert.match(
    text,
    /Console errors on this page \(1\):\*\*\n\n```\nTypeError: x is undefined\n```/,
  );
  assert.doesNotMatch(text, /other page/);

  const linear = fakeLinear(ok);
  await sendConsole(linearClient('key', linear.fetchImpl), s, 'parent-4');
  const attach = linear.calls.find((x) => x.body?.includes('attachmentCreate'));
  assert.match(attach!.body!, /"title":"Console log","subtitle":"3 entries, 2 errors"/);
  assert.deepEqual(await db.listSessionLogs(s.id), []);
});

test('the tab recordings go to the parent issue, then are forgotten', async () => {
  const { sendVideos } = await import('../src/features/board/submit.ts');
  const s = await db.createSession({ name: 'Recorded' });
  await db.addSessionVideo(s.id, new Blob(['webm'], { type: 'video/webm' }));
  const linear = fakeLinear(ok);
  await sendVideos(linearClient('key', linear.fetchImpl), s, 'parent-2');
  assert.ok(
    linear.calls.some((c) => c.url.startsWith('https://storage.test/')),
    'uploaded',
  );
  const attach = linear.calls.find((c) => c.body?.includes('attachmentCreate'));
  assert.match(attach!.body!, /"issueId":"parent-2".*"title":"Screen recording"/);
  assert.deepEqual(await db.listSessionVideos(s.id), []);
});

test('a failed upload keeps only the videos not yet attached, so none is attached twice', async () => {
  const { sendVideos } = await import('../src/features/board/submit.ts');
  const s = await db.createSession({ name: 'Two recordings' });
  await db.addSessionVideo(s.id, new Blob(['one']));
  await db.addSessionVideo(s.id, new Blob(['two']));
  let puts = 0;
  const linear = fakeLinear(ok);
  const secondFails = (async (url: string, init?: RequestInit) =>
    url.startsWith('https://storage.test/') && ++puts === 2
      ? new Response(null, { status: 500 })
      : linear.fetchImpl(url, init)) as typeof fetch;
  await assert.rejects(sendVideos(linearClient('key', secondFails), s, 'parent-3'));
  assert.equal((await db.listSessionVideos(s.id)).length, 1, 'the first is attached and gone');
});

test('a recording that ends after its session was deleted is not kept', async () => {
  const s = await db.createSession({});
  await db.deleteSession(s.id);
  await db.addSessionVideo(s.id, new Blob(['late']));
  assert.deepEqual(await db.listSessionVideos(s.id), []);
});

test('pasted images keep their order and come after the element screenshot, as reference images', async () => {
  const s = await db.createSession({ name: 'Images' });
  await db.addComment(
    {
      session_id: s.id,
      content: { text: 'Compare with the mockup' },
      page_url: 'https://shop.test/a',
      metadata: { viewport_width: 1280, viewport_height: 800 },
    },
    new Blob(['shot'], { type: 'image/png' }),
    undefined,
    [new Blob(['one'], { type: 'image/png' }), new Blob(['two'], { type: 'image/jpeg' })],
  );
  const [c] = await db.listComments(s.id);
  assert.deepEqual(
    await Promise.all((await db.listCommentImages(c!.id)).map((m) => m.file.text())),
    ['one', 'two'],
  );
  const linear = fakeLinear(ok);
  await sendBatch(linearClient('key', linear.fetchImpl), s, [c!], { teamId: 't' });
  const body = linear.calls.find((x) => x.body?.includes('issueCreate'))!.body!;
  const { description } = JSON.parse(body).variables.input as { description: string };
  assert.match(
    description,
    /!\[Screenshot of the element\]\(.+\)\n\n!\[Reference image 1\]\(.+\)\n\n!\[Reference image 2\]/,
  );
  assert.ok(
    linear.calls.some((x) => x.body?.includes('pinpoint-1-image-2.jpeg')),
    'named by type',
  );
});

test('the images of an answer go into the issue, after those of the comment', async () => {
  const s = await db.createSession({ name: 'Answer images' });
  const meta = { viewport_width: 1280, viewport_height: 800 };
  const c = await db.addComment(
    {
      session_id: s.id,
      content: { text: 'Main' },
      page_url: 'https://shop.test/a',
      metadata: meta,
    },
    undefined,
    undefined,
    [new Blob(['main'], { type: 'image/png' })],
  );
  await db.addComment(
    { session_id: s.id, parent_comment_id: c.id, content: { text: 'More' }, metadata: meta },
    undefined,
    undefined,
    [new Blob(['answer'], { type: 'image/png' })],
  );
  const [view] = await db.listComments(s.id);
  const linear = fakeLinear(ok);
  await sendBatch(linearClient('key', linear.fetchImpl), s, [view!], { teamId: 't' });
  const body = linear.calls.find((x) => x.body?.includes('issueCreate'))!.body!;
  const { description } = JSON.parse(body).variables.input as { description: string };
  assert.match(description, /!\[Reference image 1\][^]*!\[Reference image 2\]/);
  assert.deepEqual(await db.listCommentImages(view!.answers[0]!.id), [], 'sent, then gone here');
});

test('while a comment is sent, its answers can no longer be split, edited or added to', async () => {
  const s = await db.createSession({ name: 'Split while sending' });
  const meta = { viewport_width: 1280, viewport_height: 800 };
  const c = await db.addComment({
    session_id: s.id,
    content: { text: 'Main' },
    page_url: 'https://shop.test/a',
    metadata: meta,
  });
  const answer = await db.addComment(
    { session_id: s.id, parent_comment_id: c.id, content: { text: 'More' }, metadata: meta },
    undefined,
    undefined,
    [new Blob(['answer'], { type: 'image/png' })],
  );
  const [view] = await db.listComments(s.id);
  const tried: Promise<unknown>[] = []; // each change tried, and why it was refused
  // During the upload of the answer's image, the reviewer splits the answer and edits it.
  const linear = fakeLinear(ok, {
    onUpload: async () => {
      tried.push(
        ...[db.splitAnswer(answer.id), db.editComment(answer.id, 'x')].map((p) =>
          p.then(
            () => 'saved',
            (e: Error) => e.message,
          ),
        ),
      );
    },
  });
  await sendBatch(linearClient('key', linear.fetchImpl), s, [view!], { teamId: 't' });
  for (const t of tried) assert.match(String(await t), /being sent/);
  const body = linear.calls.find((x) => x.body?.includes('issueCreate'))!.body!;
  const { description } = JSON.parse(body).variables.input as { description: string };
  assert.match(description, /More[^]*!\[Reference image 1\]/, 'the answer, its text and image');
  const [sent, ...others] = await db.listComments(s.id);
  assert.equal(sent!.status, 'sent');
  assert.deepEqual(others, [], 'no split comment, without its image');
  await assert.rejects(
    db.addComment({
      session_id: s.id,
      parent_comment_id: c.id,
      content: { text: 'Late' },
      metadata: meta,
    }),
    /no longer/,
  );
});

test('MAS-239: a recorded comment keeps its video, and its issue links it', async () => {
  const { issueDescription } = await import('../src/features/board/submit.ts');
  const s = await db.createSession({ name: 'Recorded' });
  const c = await db.addComment(
    {
      session_id: s.id,
      content: { text: 'It flickers' },
      page_url: 'https://shop.test/a',
      metadata: { viewport_width: 1280, viewport_height: 800 },
    },
    undefined,
    undefined,
    [],
    new Blob(['webm'], { type: 'video/webm' }),
  );
  const video = await db.getMedia(c.id, db.MEDIA_TYPE.video);
  assert.equal(video?.comment_id, c.id, 'the comment holds its video');
  assert.equal((await db.listSessionVideos(s.id)).length, 0, 'not a session recording');
  const text = issueDescription(
    { ...c, answers: [] } as never,
    s,
    undefined,
    undefined,
    [],
    [],
    [],
    'https://uploads.test/v.webm',
  );
  assert.match(text, /\*\*Recording:\*\* \[the recorded box\]\(https:\/\/uploads\.test\/v\.webm\)/);
});

test('reordering the list renumbers draft comments, never a sent one', async () => {
  const s = await db.createSession({ name: 'Reorder' });
  const add = (text: string) =>
    db.addComment({
      session_id: s.id,
      content: { text },
      page_url: 'https://shop.test/a',
      metadata: { viewport_width: 1280, viewport_height: 800 },
    });
  const a = await add('a'); // #1
  const b = await add('b'); // #2
  const sent = await add('sent'); // #3
  await db.claimComment(sent.id, () => 'x');
  await db.renumberComments([
    { id: b.id, n: 1 },
    { id: a.id, n: 2 },
    { id: sent.id, n: 9 },
  ]);
  const n = Object.fromEntries(
    (await db.listComments(s.id)).map((c) => [c.content.text, c.sequence_number]),
  );
  assert.deepEqual(n, { a: 2, b: 1, sent: 3 });
});

test('MAS-243: the issue carries every field set for the session', async () => {
  let input: Record<string, unknown> = {};
  const fetchImpl = (async (_url: string, init?: RequestInit) => {
    input = JSON.parse(init!.body as string).variables.input;
    return Response.json({
      data: { issueCreate: { success: true, issue: { id: 'i', identifier: 'T-1', url: 'u' } } },
    });
  }) as typeof fetch;
  await linearClient('token', fetchImpl).createIssue(
    { id: 'i', title: 'Price is wrong' },
    'description',
    {
      teamId: 't',
      assigneeId: 'u1',
      stateId: 's1',
      cycleId: 'c1',
      estimate: 3,
      dueDate: '2027-01-15',
      milestoneId: 'm1',
    },
  );
  assert.equal(input.assigneeId, 'u1');
  assert.equal(input.stateId, 's1');
  assert.equal(input.cycleId, 'c1');
  assert.equal(input.estimate, 3);
  assert.equal(input.dueDate, '2027-01-15');
  assert.equal(input.projectMilestoneId, 'm1');
});

test('the settings rows reach the issue as the send screen builds them; filters never do', async () => {
  const { readConfiguration } = await import('../src/features/board/configuration.ts');
  const v = (field: string, value: string | number) => ({
    id: field,
    configuration_id: 'c',
    type: db.SETTING.issue_value,
    field,
    value,
  });
  const rows = [
    v('team', 't'),
    v('project', 'p1'),
    v('priority', 2),
    v('label', 'l1'),
    v('label', 'l2'),
    v('assignee', 'u1'),
    v('state', 's1'),
    v('cycle', 'c1'),
    v('estimate', 3),
    v('dueDate', '2027-01-15'),
    v('milestone', 'm1'),
    { ...v('project', 'other'), id: 'f', type: db.SETTING.issue_filter },
  ];
  let input: Record<string, unknown> = {};
  const fetchImpl = (async (_url: string, init?: RequestInit) => {
    input = JSON.parse(init!.body as string).variables.input;
    return Response.json({
      data: { issueCreate: { success: true, issue: { id: 'i', identifier: 'T-1', url: 'u' } } },
    });
  }) as typeof fetch;
  // As SendScreen: the session's settings, then its team.
  const to = { ...readConfiguration(rows), teamId: 't' };
  await linearClient('token', fetchImpl).createIssue(
    { id: 'i', title: 'Price is wrong' },
    'text',
    to,
  );
  assert.deepEqual(
    {
      teamId: input.teamId,
      projectId: input.projectId,
      priority: input.priority,
      labelIds: input.labelIds,
      assigneeId: input.assigneeId,
      stateId: input.stateId,
      cycleId: input.cycleId,
      estimate: input.estimate,
      dueDate: input.dueDate,
      projectMilestoneId: input.projectMilestoneId,
    },
    {
      teamId: 't',
      projectId: 'p1',
      priority: 2,
      labelIds: ['l1', 'l2'],
      assigneeId: 'u1',
      stateId: 's1',
      cycleId: 'c1',
      estimate: 3,
      dueDate: '2027-01-15',
      projectMilestoneId: 'm1',
    },
  );
});

test('a parent created by an earlier attempt is picked up, and renamed if the review was', async () => {
  const s = await db.createSession({ name: 'New name' });
  const linear = fakeLinear((n) =>
    n === 1
      ? Response.json({ errors: [{ message: 'Entity already exists' }] }, { status: 400 })
      : n === 2
        ? Response.json({
            data: { issue: { id: 'x', identifier: 'MAS-9', url: 'https://l/MAS-9', title: 'Old' } },
          })
        : Response.json({ data: { issueUpdate: { success: true } } }),
  );
  await ensureParent(linearClient('key', linear.fetchImpl), (await db.getSession(s.id))!, {
    teamId: 't',
  });
  assert.equal((await db.getSession(s.id))?.parent?.external_id, 'MAS-9', 'its key is kept');
  const update = linear.calls.find((c) => c.body?.includes('issueUpdate'));
  assert.match(update!.body!, /"title":"New name"/);
});

test('ending a send attaches the trail, then the console log, then the recordings', async () => {
  const { finishSession } = await import('../src/features/board/submit.ts');
  const { s, items } = await session(1);
  await sendBatch(linearClient('key', fakeLinear(ok).fetchImpl), s, items, { teamId: 't' });
  const parent = (await db.getSession(s.id))!.parent!;
  await db.confirmIssue(parent.id, 'MAS-1', 'https://l/MAS-1');
  const page = { url: 'https://shop.test/', width: 1280, height: 800, scale: 1 };
  await db.addInteraction(page, { type: 'click', selectors: [['#buy']], offsetX: 1, offsetY: 2 });
  await db.addSessionLog({
    level: db.LOG_LEVEL.error,
    message: 'boom',
    page_url: 'https://shop.test/',
    logged_at: '2026-01-01T00:00:01Z',
  });
  await db.addSessionVideo(s.id, new Blob(['webm'], { type: 'video/webm' }));
  const linear = fakeLinear(ok);
  const real = globalThis.fetch;
  globalThis.fetch = linear.fetchImpl;
  let stopped = false;
  try {
    assert.equal(
      await finishSession(linearClient('key'), s.id, async () => (stopped = true)),
      true,
    );
  } finally {
    globalThis.fetch = real;
  }
  assert.ok(stopped, 'a recording still running stops first');
  const titles = linear.calls
    .filter((c) => c.body?.includes('attachmentCreate'))
    .map((c) => JSON.parse(c.body!).variables.input.title);
  assert.deepEqual(titles, ['Interaction trail', 'Console log', 'Screen recording']);
  assert.equal(await db.trailWaiting(s.id), false, 'all attached, nothing waits');
});

test('ending a send without a parent on the board forgets the trail, log and recordings', async () => {
  const { finishSession } = await import('../src/features/board/submit.ts');
  const { s, items } = await session(1); // named, but its parent never reached the board
  const page = { url: 'https://shop.test/', width: 1280, height: 800, scale: 1 };
  await db.addInteraction(page, { type: 'click', selectors: [['#buy']], offsetX: 1, offsetY: 2 });
  await db.addSessionVideo(s.id, new Blob(['webm']));
  let stopped = false;
  const stop = async () => (stopped = true);
  assert.equal(await finishSession(linearClient('key'), s.id, stop), false, 'not all sent yet');
  assert.ok(!stopped, 'nothing stops before all is sent');
  await sendBatch(linearClient('key', fakeLinear(ok).fetchImpl), s, items, { teamId: 't' });
  assert.equal(await finishSession(linearClient('key'), s.id, stop), true);
  assert.deepEqual(await db.listInteractions(s.id), []);
  assert.deepEqual(await db.listSessionVideos(s.id), []);
});

test("an agent's comment is sent in the developer's version, a validated one only", async () => {
  const s = await db.createSession({ name: 'Shop review' });
  const c = await db.addComment({
    session_id: s.id,
    ai_answer_id: 'a',
    content: { text: 'The total is wrong', developer_text: 'Shown 72, expected 68' },
    page_url: 'https://shop.test/a',
    metadata: { viewport_width: 1280, viewport_height: 800 },
  });
  assert.deepEqual(await db.listComments(s.id), [], 'a draft is not there to send');
  await db.validateComment(c.id);
  const linear = fakeLinear(ok);
  const items = await db.listComments(s.id);
  await sendBatch(linearClient('key', linear.fetchImpl), s, items, { teamId: 'team' });
  const create = linear.calls.find((x) => x.body?.includes('issueCreate'))!.body!;
  const { description } = JSON.parse(create).variables.input;
  assert.match(description, /^Shown 72, expected 68\n/);
  assert.doesNotMatch(description, /The total is wrong/);
});
