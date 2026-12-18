// Comments → Linear issues (MAS-67). One issue per comment, created one after the other.
// The local issue's id is also Linear's issue id: Linear refuses a second issue with the same id,
// so a retry after an unclear outcome can never create a twin.
import { i18n } from '#i18n';
import {
  confirmIssue,
  deleteCommentMedia,
  deleteInteractions,
  deleteLogs,
  deleteSessionLogs,
  listSessionLogs,
  LOG_LEVEL,
  type SessionLog,
  deleteMedia,
  deleteSessionVideos,
  listSessionVideos,
  allSent,
  getSession,
  claimComment,
  getIssue,
  requestedIssue,
  forgetSentInteractions,
  listInteractions,
  dropIssue,
  MEDIA_TYPE,
  saveMedia,
  type CommentView,
  type SessionView,
} from '../../lib/db.ts';
import { inProse, linkify, titleOf } from '../feedback/issue.ts';
import { withMentions, type Member } from './mentions.ts';
import { layoutOf, pageKey, sendOrder } from '../feedback/organize.ts';
// Relative .ts imports: the unit tests run this file in Node, which has no @/ alias.
import { gql, LinearError } from './api.ts';

export interface Destination {
  teamId: string;
  projectId?: string;
  priority?: number;
  labelIds?: string[];
  // MAS-243: the other fields Linear offers. One Linear refuses stops the sending with its reason.
  assigneeId?: string;
  stateId?: string;
  cycleId?: string;
  estimate?: number;
  dueDate?: string;
  milestoneId?: string;
  /** UC-90; the default template when unset. */
  titleTemplate?: string;
  /** The session's parent issue on the board: the comments become its sub-issues. */
  parentId?: string;
  /** The team's members: their "@username" becomes a mention (UC-80). */
  members?: Member[];
}

export interface CreatedIssue {
  id: string;
  identifier: string;
  url: string;
}

/** Puts a file (a screenshot, the trail) in Linear's storage; returns its URL. */
export async function uploadFile(
  token: string,
  file: Blob,
  name: string,
  fetchImpl: typeof fetch = fetch,
) {
  const d = await gql<{
    fileUpload: {
      success: boolean;
      uploadFile?: {
        uploadUrl: string;
        assetUrl: string;
        headers: { key: string; value: string }[];
      };
    };
  }>(
    token,
    `mutation($contentType: String!, $filename: String!, $size: Int!) {
      fileUpload(contentType: $contentType, filename: $filename, size: $size) {
        success uploadFile { uploadUrl assetUrl headers { key value } }
      }
    }`,
    { contentType: file.type || 'image/png', filename: name, size: file.size },
    fetchImpl,
  );
  const upload = d.fileUpload.uploadFile;
  if (!d.fileUpload.success || !upload)
    throw new LinearError(i18n.t('send.uploadRefused'), 'rejected');
  const headers = new Headers({
    'Content-Type': file.type || 'image/png',
    'Cache-Control': 'public, max-age=31536000',
  });
  upload.headers.forEach(({ key, value }) => headers.set(key, value));
  let res: Response;
  try {
    res = await fetchImpl(upload.uploadUrl, { method: 'PUT', headers, body: file });
  } catch (e) {
    throw new LinearError(i18n.t('send.uploadFailed', [(e as Error).message]), 'network');
  }
  if (!res.ok) throw new LinearError(i18n.t('send.uploadHttp', [res.status]), 'rejected');
  return upload.assetUrl;
}

const code = (s: string) => `\`${s.replace(/`/g, "'")}\``;
/** A code block that no backtick in the text can close early. */
const fence = (s: string) => `\`\`\`\n${s.replace(/`/g, "'")}\n\`\`\``;
const MAX_ERRORS = 5;

/** The issue text: the reviewer's words and screenshot first, technical details folded. */
export function issueDescription(
  c: CommentView,
  session: Pick<SessionView, 'name' | 'created_at' | 'metadata'>,
  screenshotUrl?: string,
  pageShotUrl?: string,
  members: Member[] = [],
  /** The console errors of the comment's page, up to the comment (UC-50). */
  errors: Pick<SessionLog, 'message'>[] = [],
  /** UC-49: the uploaded pasted images, in order. */
  imageUrls: string[] = [],
  /** MAS-239: the uploaded recording of the box. */
  videoUrl?: string,
) {
  const { metadata: m, element: e } = c;
  const text = (t: string) => inProse(linkify(t), (prose) => withMentions(prose, members));
  const page = c.page_title ? `[${c.page_title}](${c.page_url})` : c.page_url;
  const size = `${layoutOf(m)}, ${m.viewport_width}×${m.viewport_height}`;
  const { browser, operating_system } = session.metadata;
  // MAS-220: open, what the developer needs to fix it; folded, what helps to find it.
  const details = [
    e && `**Element:** ${code(e.selector)}`,
    e?.visible_text && `**Element text:** ${e.visible_text}`,
    e?.html_snippet && `**HTML:** ${code(e.html_snippet)}`,
    e && `**Position on page:** x ${e.page_x}, y ${e.page_y}, ${e.width}×${e.height}`,
    (browser || operating_system) &&
      `**Browser:** ${[browser, operating_system].filter(Boolean).join(' · ')}`,
    `**Captured:** ${new Date(c.created_at).toLocaleString()}, comment #${c.sequence_number}`,
  ].filter(Boolean);
  return [
    text(c.content.text),
    c.page_url ? `**Page:** ${page} · ${size}` : `**Screen:** ${size}`,
    screenshotUrl && `![Screenshot of the element](${screenshotUrl})`,
    videoUrl && `**Recording:** [the recorded box](${videoUrl})`,
    ...c.answers.map((a) => `**Answer:** ${text(a.content.text)}`),
    // UC-49: the reviewer's own images, after their words.
    ...imageUrls.map((u, i) => `![Reference image ${i + 1}](${u})`),
    pageShotUrl && `![Screenshot of the page](${pageShotUrl})`,
    // An exception: shown open, only when there is one (UC-50).
    errors.length &&
      `**Console errors on this page (${errors.length}):**\n\n${fence(
        errors
          .slice(-MAX_ERRORS)
          .map((x) => x.message.split('\n')[0])
          .join('\n'),
      )}${errors.length > MAX_ERRORS ? `\n\nThe last ${MAX_ERRORS}.` : ''}`,
    `+++ Technical context\n\n${details.join('\n\n')}\n\n+++`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

export async function createIssue(
  token: string,
  issue: { id: string; title: string },
  description: string,
  to: Destination,
  fetchImpl: typeof fetch = fetch,
): Promise<CreatedIssue> {
  const d = await gql<{ issueCreate: { success: boolean; issue?: CreatedIssue } }>(
    token,
    `mutation($input: IssueCreateInput!) {
      issueCreate(input: $input) { success issue { id identifier url } }
    }`,
    {
      input: {
        id: issue.id,
        teamId: to.teamId,
        projectId: to.projectId,
        title: issue.title,
        description,
        priority: to.priority || undefined,
        labelIds: to.labelIds?.length ? to.labelIds : undefined,
        assigneeId: to.assigneeId,
        stateId: to.stateId,
        cycleId: to.cycleId,
        estimate: to.estimate,
        dueDate: to.dueDate,
        projectMilestoneId: to.milestoneId,
        parentId: to.parentId,
      },
    },
    fetchImpl,
  );
  if (!d.issueCreate.success || !d.issueCreate.issue) {
    throw new LinearError(i18n.t('send.notCreated'), 'rejected');
  }
  return d.issueCreate.issue;
}

export interface BatchResult {
  created: number;
  failed: number;
  unknown: number;
  /** UC-87: media that couldn't be uploaded; their issues were created without them. */
  mediaFailed?: number;
  /** The last refusal, to show with the count: comments keep no error of their own. */
  error?: string;
  stoppedBy?: string;
}

/**
 * UC-06: the session's parent issue, created in Linear before its comments if it isn't there
 * yet. It keeps the session's own id, so a retry never makes a twin. Returns its id.
 */
export async function ensureParent(
  token: string,
  session: Pick<SessionView, 'parent' | 'created_at'>,
  to: Destination,
  fetchImpl: typeof fetch = fetch,
) {
  const p = session.parent;
  if (!p) throw new Error(i18n.t('send.nameFirst'));
  if (p.external_id) return p.id;
  let created: CreatedIssue;
  try {
    created = await createIssue(
      token,
      p,
      `Review made with Pinpoint on ${new Date(session.created_at).toLocaleDateString()}. Each comment is a sub-issue.`,
      // A folder for the review, not a problem: no priority or labels of the comments.
      { teamId: to.teamId, projectId: to.projectId },
      fetchImpl,
    );
  } catch (e) {
    const err = e as LinearError;
    if (err.kind !== 'rejected' || !/already exists/i.test(err.message)) throw e;
    // Created by an earlier attempt: pick up its key and link.
    const d = await gql<{ issue: (CreatedIssue & { title: string }) | null }>(
      token,
      'query($id: String!) { issue(id: $id) { id identifier url title } }',
      { id: p.id },
      fetchImpl,
    );
    if (!d.issue) throw e;
    created = d.issue;
    // Renamed after that attempt: Linear gets the new name too.
    if (d.issue.title !== p.title)
      await gql(
        token,
        'mutation($id: String!, $title: String!) { issueUpdate(id: $id, input: { title: $title }) { success } }',
        { id: p.id, title: p.title },
        fetchImpl,
      );
  }
  await confirmIssue(p.id, created.identifier, created.url);
  return p.id;
}

/**
 * Once every comment is in Linear, the trail goes to the parent issue (UC-51). Sending no longer
 * ends the session (MAS-253): it is ended already. A failed attachment throws, to try again. No
 * parent issue on the board (sessions sent before MAS-206): the trail is forgotten. True once
 * attached.
 */
export async function finishSession(
  token: string,
  sessionId: string,
  /** Run first, only once all is sent: a recording still running stops (UC-51). */
  stopRecording: () => Promise<unknown> = async () => {},
) {
  const s = await getSession(sessionId);
  if (!s) return false;
  const parentId = s.parent?.external_id ? s.parent.id : undefined;
  if (!(await allSent(sessionId))) return false;
  await stopRecording();
  if (!parentId) {
    await deleteSessionLogs(sessionId);
    await deleteSessionVideos(sessionId);
    await deleteInteractions(sessionId);
    return true;
  }
  await sendTrail(token, s, parentId).catch((e: Error) => {
    throw new Error(i18n.t('send.trailNotAttached', [e.message]));
  });
  await sendConsole(token, s, parentId).catch((e: Error) => {
    throw new Error(i18n.t('send.logNotAttached', [e.message]));
  });
  await sendVideos(token, s, parentId).catch((e: Error) => {
    throw new Error(i18n.t('send.recordingNotAttached', [e.message]));
  });
  return true;
}

const LEVEL_NAME: Record<number, string> = Object.fromEntries(
  Object.entries(LOG_LEVEL).map(([name, n]) => [n, name.toUpperCase()]),
);

/** UC-50: the whole console log of the session goes to its parent issue as one file. */
export async function sendConsole(
  token: string,
  session: Pick<SessionView, 'id'>,
  issueId: string,
  fetchImpl: typeof fetch = fetch,
) {
  const logs = await listSessionLogs(session.id);
  if (!logs.length) return;
  const errors = logs.filter((l) => l.level === LOG_LEVEL.error).length;
  const lines = logs.map(
    (l) => `${l.logged_at} ${LEVEL_NAME[l.level]?.padEnd(5)} ${l.page_url}\n  ${l.message}`,
  );
  const file = new Blob([lines.join('\n')], { type: 'text/plain' });
  const url = await uploadFile(token, file, 'pinpoint-console.log', fetchImpl);
  await attach(
    token,
    {
      issueId,
      url,
      title: 'Console log',
      subtitle: `${logs.length} entries, ${errors} ${errors === 1 ? 'error' : 'errors'}`,
    },
    fetchImpl,
  );
  // Only those sent: entries printed during the upload stay for the next try.
  await deleteLogs(logs.map((l) => l.id));
}

/**
 * Attaches an uploaded file to an issue. Throws unless Linear confirms it, so the caller keeps
 * what it would otherwise forget here (the logs, videos and trail are deleted only after this).
 */
async function attach(token: string, input: Record<string, unknown>, fetchImpl: typeof fetch) {
  const d = await gql<{ attachmentCreate?: { success: boolean } }>(
    token,
    `mutation($input: AttachmentCreateInput!) { attachmentCreate(input: $input) { success } }`,
    { input },
    fetchImpl,
  );
  if (!d.attachmentCreate?.success) throw new Error(i18n.t('send.notAttached'));
}

/** UC-51: the session's tab recordings go to its parent issue, then are forgotten here. */
export async function sendVideos(
  token: string,
  session: Pick<SessionView, 'id'>,
  issueId: string,
  fetchImpl: typeof fetch = fetch,
) {
  const videos = await listSessionVideos(session.id);
  for (const [i, v] of videos.entries()) {
    const n = videos.length > 1 ? ` ${i + 1}` : '';
    const url = await uploadFile(token, v.file, `pinpoint-recording${n}.webm`, fetchImpl);
    await attach(
      token,
      { issueId, url, title: `Screen recording${n}`, subtitle: 'The review tab, as seen' },
      fetchImpl,
    );
    // Each one as soon as it is attached: a retry after a failure never attaches it twice.
    await deleteMedia(v.id);
  }
}

/**
 * UC-108: attaches the session's interaction trail to its parent issue, as a Chrome DevTools
 * Recorder file, then forgets it here. Nothing recorded: nothing attached.
 */
export async function sendTrail(
  token: string,
  session: Pick<SessionView, 'id' | 'name'>,
  issueId: string,
  fetchImpl: typeof fetch = fetch,
) {
  const kept = await listInteractions(session.id);
  const steps = kept.map((i) => i.step);
  if (!steps.length) return;
  const file = new Blob(
    [JSON.stringify({ title: session.name || 'Pinpoint review', steps }, null, 2)],
    {
      type: 'application/json',
    },
  );
  const url = await uploadFile(token, file, 'pinpoint-trail.json', fetchImpl);
  await attach(
    token,
    {
      issueId,
      url,
      title: 'Interaction trail',
      subtitle: 'Replay it in Chrome DevTools › Recorder › Import',
    },
    fetchImpl,
  );
  // Only those sent: steps recorded during the upload stay for the next try.
  await forgetSentInteractions(session.id, kept);
}

/**
 * Sends comments one by one, in the given (reading) order. Each issue is recorded before the
 * board is asked for it, so a closed panel or a crash loses nothing:
 * - sent: the board confirmed the issue (its key and link are kept);
 * - draft again: the board refused, or the screenshot never got there; retrying is safe;
 * - not confirmed: no clear answer after the request; the issue may exist (see MAS-65).
 * A refused connection stops the batch: the remaining comments stay drafts.
 */
export async function sendBatch(
  token: string,
  session: Pick<SessionView, 'name' | 'created_at' | 'metadata'>,
  comments: CommentView[],
  to: Destination,
  onProgress?: (done: number, total: number) => void,
  fetchImpl: typeof fetch = fetch,
): Promise<BatchResult> {
  const result: BatchResult = { created: 0, failed: 0, unknown: 0 };
  comments = [...comments].sort(sendOrder); // UC-109: sub-issues come in this order
  // UC-50: read once; each issue takes the errors of its own page.
  const logs = comments[0] ? await listSessionLogs(comments[0].session_id) : [];
  for (const [n, listed] of comments.entries()) {
    onProgress?.(n, comments.length);
    // Claimed first: from here the comment and its answers no longer change, and what is sent is
    // what was read now, from the upload to the cleanup.
    let claim: Awaited<ReturnType<typeof claimComment>>;
    try {
      claim = await claimComment(listed.id, (x) => titleOf(x, to.titleTemplate));
    } catch (e) {
      result.failed++; // deleted, or already being sent from elsewhere
      result.error = (e as Error).message;
      continue;
    }
    const { issue, comment: c, media } = claim;
    /** The connection ended: nothing was requested yet, so it is a draft again. */
    const stop = async (e: unknown) => {
      await dropIssue(c.id);
      result.failed++;
      return { ...result, stoppedBy: (e as Error).message };
    };
    const urls: string[] = [];
    for (const [type, name] of [
      [MEDIA_TYPE.element_screenshot, 'element.png'],
      [MEDIA_TYPE.page_screenshot, 'page.png'],
      [MEDIA_TYPE.video, 'recording.webm'], // MAS-239: the recorded box
    ] as const) {
      const shot = media.find((m) => m.comment_id === c.id && m.type === type);
      if (!shot) continue;
      try {
        const url =
          shot.url ??
          (await uploadFile(token, shot.file, `pinpoint-${c.sequence_number}-${name}`, fetchImpl));
        urls[type] = url;
        if (!shot.url) await saveMedia({ ...shot, url }).catch(() => {});
      } catch (e) {
        if ((e as LinearError).kind === 'auth') return stop(e);
        // UC-87: any other failure costs the screenshot, not the issue.
        result.mediaFailed = (result.mediaFailed ?? 0) + 1;
      }
    }
    // UC-49: the pasted images, the same way: kept once uploaded, a failure costs only that one.
    // The comment's first, then its answers', in order: they all go in the one issue.
    const imageUrls: string[] = [];
    const images = media.filter((m) => m.type === MEDIA_TYPE.image);
    for (const [i, image] of images.entries()) {
      try {
        const ext = image.file.type.split('/')[1] ?? 'png';
        const url =
          image.url ??
          (await uploadFile(
            token,
            image.file,
            `pinpoint-${c.sequence_number}-image-${i + 1}.${ext}`,
            fetchImpl,
          ));
        imageUrls.push(url);
        if (!image.url) await saveMedia({ ...image, url }).catch(() => {});
      } catch (e) {
        if ((e as LinearError).kind === 'auth') return stop(e);
        result.mediaFailed = (result.mediaFailed ?? 0) + 1;
      }
    }
    // The board is asked now: from here a check in Linear may find it. Released meanwhile (the
    // background thought this send was gone): nothing is asked, it is a draft already.
    if (!(await requestedIssue(issue.id))) {
      result.failed++;
      result.error = i18n.t('send.interrupted');
      continue;
    }
    let created: CreatedIssue;
    try {
      created = await createIssue(
        token,
        issue,
        issueDescription(
          c,
          session,
          urls[MEDIA_TYPE.element_screenshot],
          urls[MEDIA_TYPE.page_screenshot],
          to.members,
          logs.filter(
            (l) =>
              l.level === LOG_LEVEL.error &&
              pageKey(l.page_url) === pageKey(c.page_url ?? '') &&
              l.logged_at <= c.created_at,
          ),
          imageUrls,
          urls[MEDIA_TYPE.video],
        ),
        to,
        fetchImpl,
      );
    } catch (e) {
      const err = e as LinearError;
      if (err.kind === 'rejected' && /already exists/i.test(err.message)) {
        // The same id was created before (an earlier attempt): pick up its link. It exists, so
        // it is never dropped: without a clear answer it stays "not confirmed".
        if ((await reconcile(token, c, fetchImpl)) === 'created') result.created++;
        else result.unknown++;
        continue;
      }
      if (err.kind === 'network' || err.kind === 'server') {
        result.unknown++; // stays recorded: not confirmed
      } else {
        result.failed++;
        result.error = err.message;
        await dropIssue(c.id); // refused: nothing was created, it is a draft again
      }
      if (err.kind === 'auth') return { ...result, stoppedBy: err.message };
      continue;
    }
    // Created on the board: a failed local write must not turn it back into a draft.
    result.created++;
    await confirmIssue(issue.id, created.identifier, created.url).catch(() => {});
    await forgetMedia(c);
  }
  onProgress?.(comments.length, comments.length);
  return result;
}

/** Sent: the media of the comment and of its answers are in Linear, forgotten here. */
async function forgetMedia(c: { id: string; answers?: { id: string }[] }) {
  for (const id of [c.id, ...(c.answers ?? []).map((a) => a.id)])
    await deleteCommentMedia(id).catch(() => {});
}

/**
 * For a comment whose issue isn't confirmed: asks the board whether it exists (same id).
 * Found: it was created, keep the link. Not found: nothing was created, it is a draft again.
 * No clear answer: it stays "not confirmed". Never creates anything itself.
 */
export async function reconcile(
  token: string,
  c: Pick<CommentView, 'id' | 'issue_id'> & { answers?: { id: string }[] },
  fetchImpl: typeof fetch = fetch,
) {
  if (!c.issue_id) return 'missing' as const;
  // Still uploading its media: the board was never asked, so it can't be there yet. Its send
  // goes on (or the background releases it): never dropped from here.
  if (!(await getIssue(c.issue_id))?.requested_at) return 'unclear' as const;
  try {
    const d = await gql<{ issue: CreatedIssue | null }>(
      token,
      'query($id: String!) { issue(id: $id) { id identifier url } }',
      { id: c.issue_id },
      fetchImpl,
    );
    if (!d.issue) throw new LinearError('Entity not found', 'rejected');
    await confirmIssue(c.issue_id, d.issue.identifier, d.issue.url);
    await forgetMedia(c);
    return 'created' as const;
  } catch (e) {
    const err = e as LinearError;
    if (err.kind === 'rejected' && /not found/i.test(err.message)) {
      await dropIssue(c.id);
      return 'missing' as const;
    }
    return 'unclear' as const;
  }
}
