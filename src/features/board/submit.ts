// Comments → issues on the board (MAS-67). One issue per comment, created one after the other,
// through the board's client (BoardClient: Linear's is linear/client.ts). Each local issue's id
// lets the board tell a retry from a new issue, so a retry never creates a twin.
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
import type { LinearError } from './linear/api.ts';

/** What every board's destination carries, besides its own fields. */
export interface Target {
  /** UC-90; the default template when unset. */
  titleTemplate?: string;
  /** The session's parent issue on the board: the comments become its sub-issues. */
  parentId?: string;
  /** The members: their "@username" becomes a mention (UC-80). */
  members?: Member[];
}

/**
 * What the sending asks of a board. Errors are LinearError kinds: `auth` stops the sending,
 * `rejected` makes the comment a draft again, `network`/`server` leave it not confirmed, and
 * `exists` from createIssue means an earlier attempt created it.
 */
export interface BoardClient<D extends Target = Target> {
  /** Stores a file on the board; its URL. */
  upload(file: Blob, name: string): Promise<string>;
  /** A parent is the review's folder: the comments' own fields don't apply to it. */
  createIssue(
    issue: { id: string; title: string },
    description: string,
    to: D,
    asParent?: boolean,
  ): Promise<CreatedIssue>;
  /** The issue created under this local id, or null when the board has none. Throws when unclear. */
  findIssue(id: string): Promise<(CreatedIssue & { title: string }) | null>;
  renameIssue(id: string, title: string): Promise<void>;
  /** Links an uploaded file to an issue. Throws unless the board confirms it. */
  attach(issueId: string, url: string, title: string, subtitle: string): Promise<void>;
}

export interface CreatedIssue {
  id: string;
  identifier: string;
  url: string;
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
    // An agent writes for both: the reviewer never reads the developer's version.
    text(c.content.developer_text ?? c.content.text),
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
export async function ensureParent<D extends Target>(
  board: BoardClient<D>,
  session: Pick<SessionView, 'parent' | 'created_at'>,
  to: D,
) {
  const p = session.parent;
  if (!p) throw new Error(i18n.t('send.nameFirst'));
  if (p.external_id) return p.id;
  let created: CreatedIssue;
  try {
    created = await board.createIssue(
      p,
      `Review made with Pinpoint on ${new Date(session.created_at).toLocaleDateString()}. Each comment is a sub-issue.`,
      to,
      true,
    );
  } catch (e) {
    if ((e as LinearError).kind !== 'exists') throw e;
    // Created by an earlier attempt: pick up its key and link.
    const found = await board.findIssue(p.id);
    if (!found) throw e;
    created = found;
    // Renamed after that attempt: the board gets the new name too.
    if (found.title !== p.title) await board.renameIssue(p.id, p.title);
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
  board: BoardClient,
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
  await sendTrail(board, s, parentId).catch((e: Error) => {
    throw new Error(i18n.t('send.trailNotAttached', [e.message]));
  });
  await sendConsole(board, s, parentId).catch((e: Error) => {
    throw new Error(i18n.t('send.logNotAttached', [e.message]));
  });
  await sendVideos(board, s, parentId).catch((e: Error) => {
    throw new Error(i18n.t('send.recordingNotAttached', [e.message]));
  });
  return true;
}

const LEVEL_NAME: Record<number, string> = Object.fromEntries(
  Object.entries(LOG_LEVEL).map(([name, n]) => [n, name.toUpperCase()]),
);

/** UC-50: the whole console log of the session goes to its parent issue as one file. */
export async function sendConsole(
  board: BoardClient,
  session: Pick<SessionView, 'id'>,
  issueId: string,
) {
  const logs = await listSessionLogs(session.id);
  if (!logs.length) return;
  const errors = logs.filter((l) => l.level === LOG_LEVEL.error).length;
  const lines = logs.map(
    (l) => `${l.logged_at} ${LEVEL_NAME[l.level]?.padEnd(5)} ${l.page_url}\n  ${l.message}`,
  );
  await attachFile(board, issueId, {
    file: new Blob([lines.join('\n')], { type: 'text/plain' }),
    name: 'pinpoint-console.log',
    title: 'Console log',
    subtitle: `${logs.length} entries, ${errors} ${errors === 1 ? 'error' : 'errors'}`,
  });
  // Only those sent: entries printed during the upload stay for the next try.
  await deleteLogs(logs.map((l) => l.id));
}

/**
 * Uploads a file and attaches it to an issue. Throws unless the board confirms it, so the caller
 * keeps what it would otherwise forget here (the logs, videos and trail are deleted only after this).
 */
async function attachFile(
  board: BoardClient,
  issueId: string,
  { file, name, title, subtitle }: { file: Blob; name: string; title: string; subtitle: string },
) {
  await board.attach(issueId, await board.upload(file, name), title, subtitle);
}

/** UC-51: the session's tab recordings go to its parent issue, then are forgotten here. */
export async function sendVideos(
  board: BoardClient,
  session: Pick<SessionView, 'id'>,
  issueId: string,
) {
  const videos = await listSessionVideos(session.id);
  for (const [i, v] of videos.entries()) {
    const n = videos.length > 1 ? ` ${i + 1}` : '';
    await attachFile(board, issueId, {
      file: v.file,
      name: `pinpoint-recording${n}.webm`,
      title: `Screen recording${n}`,
      subtitle: 'The review tab, as seen',
    });
    // Each one as soon as it is attached: a retry after a failure never attaches it twice.
    await deleteMedia(v.id);
  }
}

/**
 * UC-108: attaches the session's interaction trail to its parent issue, as a Chrome DevTools
 * Recorder file, then forgets it here. Nothing recorded: nothing attached.
 */
export async function sendTrail(
  board: BoardClient,
  session: Pick<SessionView, 'id' | 'name'>,
  issueId: string,
) {
  const kept = await listInteractions(session.id);
  const steps = kept.map((i) => i.step);
  if (!steps.length) return;
  const trail = JSON.stringify({ title: session.name || 'Pinpoint review', steps }, null, 2);
  await attachFile(board, issueId, {
    file: new Blob([trail], { type: 'application/json' }),
    name: 'pinpoint-trail.json',
    title: 'Interaction trail',
    subtitle: 'Replay it in Chrome DevTools › Recorder › Import',
  });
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
export async function sendBatch<D extends Target>(
  board: BoardClient<D>,
  session: Pick<SessionView, 'name' | 'created_at' | 'metadata'>,
  comments: CommentView[],
  to: D,
  onProgress?: (done: number, total: number) => void,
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
    /** Uploaded once, then kept; a failure costs only this media (UC-87). Throws on a lost connection. */
    const upload = async (m: (typeof media)[number], name: string) => {
      try {
        const url = m.url ?? (await board.upload(m.file, `pinpoint-${c.sequence_number}-${name}`));
        if (!m.url) await saveMedia({ ...m, url }).catch(() => {});
        return url;
      } catch (e) {
        if ((e as LinearError).kind === 'auth') throw e;
        result.mediaFailed = (result.mediaFailed ?? 0) + 1;
      }
    };
    const urls: (string | undefined)[] = [];
    const imageUrls: string[] = [];
    try {
      for (const [type, name] of [
        [MEDIA_TYPE.element_screenshot, 'element.png'],
        [MEDIA_TYPE.page_screenshot, 'page.png'],
        [MEDIA_TYPE.video, 'recording.webm'], // MAS-239: the recorded box
      ] as const) {
        const shot = media.find((m) => m.comment_id === c.id && m.type === type);
        if (shot) urls[type] = await upload(shot, name);
      }
      // UC-49: the pasted images, the comment's first, then its answers', in order: they all go
      // in the one issue.
      const images = media.filter((m) => m.type === MEDIA_TYPE.image);
      for (const [i, image] of images.entries()) {
        const url = await upload(image, `image-${i + 1}.${image.file.type.split('/')[1] ?? 'png'}`);
        if (url) imageUrls.push(url);
      }
    } catch (e) {
      return stop(e);
    }
    // The board is asked now: from here a check on the board may find it. Released meanwhile (the
    // background thought this send was gone): nothing is asked, it is a draft already.
    if (!(await requestedIssue(issue.id))) {
      result.failed++;
      result.error = i18n.t('send.interrupted');
      continue;
    }
    let created: CreatedIssue;
    try {
      created = await board.createIssue(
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
      );
    } catch (e) {
      const err = e as LinearError;
      if (err.kind === 'exists') {
        // The same id was created before (an earlier attempt): pick up its link. It exists, so
        // it is never dropped: without a clear answer it stays "not confirmed".
        if ((await reconcile(board, c)) === 'created') result.created++;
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

/** Sent: the media of the comment and of its answers are on the board, forgotten here. */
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
  board: BoardClient,
  c: Pick<CommentView, 'id' | 'issue_id'> & { answers?: { id: string }[] },
) {
  if (!c.issue_id) return 'missing' as const;
  // Still uploading its media: the board was never asked, so it can't be there yet. Its send
  // goes on (or the background releases it): never dropped from here.
  if (!(await getIssue(c.issue_id))?.requested_at) return 'unclear' as const;
  // A failed answer or local write leaves it "not confirmed": a send in progress never throws here.
  try {
    const found = await board.findIssue(c.issue_id);
    if (!found) {
      await dropIssue(c.id);
      return 'missing' as const;
    }
    await confirmIssue(c.issue_id, found.identifier, found.url);
    await forgetMedia(c);
    return 'created' as const;
  } catch {
    return 'unclear' as const;
  }
}
