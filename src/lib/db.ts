// Local review storage (MAS-72), shaped as the data drawing on the board (MAS-211, MAS-212).
// Lives in the extension origin: the side panel and the background open it; the content script
// talks to them through messages.
import { i18n } from '#i18n';
import {
  openDB,
  type DBSchema,
  type IDBPDatabase,
  type IDBPTransaction,
  type StoreNames,
} from 'idb';

export const SESSION_STATUS = { in_progress: 0, paused: 1, ended: 2 } as const;
export type SessionStatus = (typeof SESSION_STATUS)[keyof typeof SESSION_STATUS];

export interface Session {
  id: string;
  /** Its own copy of the reviewer's configuration, made at the start (UC-124). */
  configuration_id: string;
  /**
   * The parent issue, whose title is the session's name (UC-06, MAS-213). Either a board issue
   * picked at the start (UC-93, already on the board), or one recorded when the session is named
   * and confirmed by the board at sending. Unset while the session has no name.
   */
  parent_issue_id?: string;
  status: SessionStatus;
  metadata: { operating_system?: string; browser?: string };
  /** "Ended · sent 3 days ago". */
  ended_at?: string;
  created_at: string;
}

/** A session with its name, read from its parent issue, as the screens read it. */
export interface SessionView extends Session {
  name?: string;
  /** Its parent issue; `external_id` set when it is on the board (picked at the start, UC-93). */
  parent?: Issue;
}

export interface CommentElement {
  selector: string;
  tag: string;
  html_snippet?: string;
  /** Accessible name or visible text, short. Never what was typed in a field. */
  visible_text?: string;
  /** In the viewport, CSS px. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** In the document, scroll included. */
  page_x: number;
  page_y: number;
  /** The rectangle drawn, from the element's top-left corner, CSS px. Resizing changes it. */
  area?: { x: number; y: number; width: number; height: number };
}

export interface Comment {
  id: string;
  session_id: string;
  parent_comment_id?: string;
  /** Set from the moment its issue is requested; see `commentStatus`. */
  issue_id?: string;
  /** Set: found by an avatar in a story; see `isAiDraft`. */
  story_run_step_id?: string;
  /** Set: written by an agent, in its answer; see `isAiDraft`. */
  ai_answer_id?: string;
  /** When the reviewer validated a comment the AI wrote. Unset: still an AI draft. */
  validated_at?: string;
  /** Unset on an AI draft: it gets its number when it is validated. */
  sequence_number?: number;
  content: {
    text: string;
    why_it_matters?: string;
    /** For the issue sent to the board only: never shown, never in the CSV export. */
    developer_text?: string;
  };
  after_interaction_id?: string;
  element?: CommentElement;
  page_url?: string;
  page_title?: string;
  /**
   * `screen`: the tablet or phone size the toolkit emulated when the comment was made (none at
   * laptop size). A site without a viewport tag is laid out 980 px wide at phone size: the width
   * alone would call it a tablet comment.
   */
  metadata: { viewport_width: number; viewport_height: number; screen?: 'tablet' | 'phone' };
  created_at: string;
}

/** An issue on the board. Its id is also the board's issue id, so a retry never makes a twin. */
export interface Issue {
  id: string;
  /** Unset while the board hasn't confirmed it. */
  external_id?: string;
  title: string;
  url?: string;
  /** When Pinpoint asked the board for it. Unset while its media are still uploading. */
  requested_at?: string;
}

export const MEDIA_TYPE = {
  element_screenshot: 1,
  page_screenshot: 2,
  image: 3,
  video: 4,
} as const;
export type MediaType = (typeof MEDIA_TYPE)[keyof typeof MEDIA_TYPE];

/**
 * A comment's media: its screenshots, images and recorded box (MAS-239, a video). A video with a
 * session and no comment is the hidden whole-tab recording (MAS-76).
 */
export interface Media {
  id: string;
  comment_id?: string;
  session_id?: string;
  file: Blob;
  /** Unset until the issue is sent. */
  url?: string;
  type: MediaType;
}

export const LOG_LEVEL = { debug: 1, log: 2, info: 3, warn: 4, error: 5 } as const;
export interface SessionLog {
  id: string;
  session_id: string;
  level: (typeof LOG_LEVEL)[keyof typeof LOG_LEVEL];
  message: string;
  page_url: string;
  logged_at: string;
}

export interface SessionInteraction {
  id: string;
  session_id: string;
  step: unknown;
  created_at: string;
}

/** The board Pinpoint sends to, and the reviewer's connection to it (MAS-191). */
export interface Board {
  id: string;
  name: string;
  /** Unset: disconnected. */
  connected_at?: string;
  access_token?: string;
  refresh_token?: string;
  token_expires_at?: string;
}

/** A set of settings: the reviewer's default (no base), or a session's copy of it. */
export interface Configuration {
  id: string;
  board_id: string;
  base_id?: string;
}

export const SETTING = { issue_value: 1, issue_filter: 2, title_template: 3 } as const;
export type SettingType = (typeof SETTING)[keyof typeof SETTING];

/**
 * One setting of a configuration. issue_value and issue_filter: a board field (team, project,
 * priority, label) and its value (an id, or a number for priority). title_template: no field,
 * the template as value.
 */
export interface ConfigurationSetting {
  id: string;
  configuration_id: string;
  type: SettingType;
  field?: string;
  value: string | number;
}

/** The person connected to a board (MAS-221): their name and picture on comments and pins. */
export interface User {
  id: string;
  name: string;
  avatar_url?: string;
  board_id: string;
  is_agent: boolean;
  created_at: string;
}

/** A client the reviewer described, played by the AI. Deleting it only sets `deleted_at`. */
export interface Avatar {
  id: string;
  name: string;
  who_they_are: string;
  what_they_need?: string;
  what_makes_them_leave?: string;
  /** Unset until generated. */
  picture?: Blob;
  deleted_at?: string;
  created_at: string;
}

/** What an avatar comes to do on a site. It belongs to the avatar and the site, not a session. */
export interface Story {
  id: string;
  avatar_id: string;
  text: string;
  /** Where it was started. */
  page_url: string;
  deleted_at?: string;
  created_at: string;
}

export const STORY_RUN_STATUS = {
  in_progress: 0,
  paused: 1,
  done: 2,
  stopped: -1,
  failed: -2,
} as const;
export type StoryRunStatus = (typeof STORY_RUN_STATUS)[keyof typeof STORY_RUN_STATUS];

/** One time a story was played. */
export interface StoryRun {
  id: string;
  story_id: string;
  /** Unset once its session is deleted: the story stays. */
  session_id?: string;
  status: StoryRunStatus;
  /** Why it failed (status failed). */
  reason?: string;
  created_at: string;
}

export const STEP_STATUS = { to_do: 0, in_progress: 1, your_turn: 2, done: 3, failed: -1 } as const;
export type StepStatus = (typeof STEP_STATUS)[keyof typeof STEP_STATUS];

/** What the reviewer must do themselves: never done by the avatar. */
export const TURN = { card_number: 1, payment: 2, button: 3, sign_in: 4 } as const;
export type Turn = (typeof TURN)[keyof typeof TURN];

/** A step of a run's plan. */
export interface StoryRunStep {
  id: string;
  story_run_id: string;
  position: number;
  title: string;
  status: StepStatus;
  /** Unset: done by the avatar. */
  turn?: Turn;
  actions: { page_title?: string; do: string; label?: string; selector?: string; value?: string }[];
}

/** A comment a run looked for again (Run again): still there, or not found this time. */
export interface StoryRunComment {
  story_run_id: string;
  comment_id: string;
  found: boolean;
}

export const SCREEN = { laptop: 1, tablet: 2, phone: 3 } as const;
export type Screen = (typeof SCREEN)[keyof typeof SCREEN];

/** What the reviewer asked in the chat. */
export interface ChatMessage {
  id: string;
  session_id: string;
  page_url: string;
  screen: Screen;
  /** Unset: an agent started with a click. */
  text?: string;
  created_at: string;
}

export const AGENT = { prices: 1, reading: 2, wording: 3, next_step: 4 } as const;
export type Agent = (typeof AGENT)[keyof typeof AGENT];

export const AI_ANSWER_STATUS = { pending: 0, answered: 1, failed: -1 } as const;
export type AiAnswerStatus = (typeof AI_ANSWER_STATUS)[keyof typeof AI_ANSWER_STATUS];

/** An answer of the AI, or of one of its agents, to a chat message or in a comment. */
export interface AiAnswer {
  id: string;
  /** Asked in the chat. */
  chat_message_id?: string;
  /** Asked in a comment. */
  comment_id?: string;
  /** Unset: the main AI. */
  agent?: Agent;
  status: AiAnswerStatus;
  /** Only the main AI's answer. */
  text?: string;
  offered_agents?: Agent[];
  /** Unset: the dot on the AI button. */
  seen_at?: string;
  created_at: string;
}

/**
 * An AI draft: a comment an avatar found or an agent wrote, not validated yet. An agent's answer
 * inside the reviewer's own comment (it has a parent) is not one. A draft is never sent,
 * exported or counted among the comments to send.
 */
export function isAiDraft(
  c: Pick<Comment, 'story_run_step_id' | 'ai_answer_id' | 'parent_comment_id' | 'validated_at'>,
) {
  return !!(c.story_run_step_id || c.ai_answer_id) && !c.parent_comment_id && !c.validated_at;
}

/** Pinpoint has one board for now. */
export const BOARD_ID = 'linear';

interface PinpointDB extends DBSchema {
  boards: { key: string; value: Board };
  users: { key: string; value: User; indexes: { board_id: string } };
  configurations: { key: string; value: Configuration; indexes: { board_id: string } };
  configuration_settings: {
    key: string;
    value: ConfigurationSetting;
    indexes: { configuration_id: string };
  };
  sessions: { key: string; value: Session };
  comments: {
    key: string;
    value: Comment;
    indexes: { session_id: string; story_run_step_id: string };
  };
  issues: { key: string; value: Issue };
  media: { key: string; value: Media; indexes: { comment_id: string; session_id: string } };
  session_logs: { key: string; value: SessionLog; indexes: { session_id: string } };
  session_interactions: {
    key: string;
    value: SessionInteraction;
    indexes: { session_id: string };
  };
  chat_messages: { key: string; value: ChatMessage; indexes: { session_id: string } };
  ai_answers: {
    key: string;
    value: AiAnswer;
    indexes: { chat_message_id: string; comment_id: string };
  };
  avatars: { key: string; value: Avatar };
  stories: { key: string; value: Story; indexes: { avatar_id: string } };
  story_runs: {
    key: string;
    value: StoryRun;
    indexes: { story_id: string; session_id: string };
  };
  story_run_steps: { key: string; value: StoryRunStep; indexes: { story_run_id: string } };
  story_run_comments: {
    key: [string, string];
    value: StoryRunComment;
    indexes: { comment_id: string };
  };
}

const now = () => new Date().toISOString();

let dbPromise: Promise<IDBPDatabase<PinpointDB>> | undefined;
export function db() {
  if (dbPromise) return dbPromise;
  const opening = openDB<PinpointDB>('pinpoint', 7, {
    upgrade(d, old) {
      // ponytail: each version starts over (decided 2026-12-06): older data is dropped, not
      // moved. Write a migration once Pinpoint has other users.
      if (old < 7) for (const name of [...d.objectStoreNames]) d.deleteObjectStore(name);
      createStores(d);
    },
    // Another page (panel or background) needs a newer version: let go, reopen on next use.
    blocking() {
      void dbPromise?.then((d) => d.close());
      dbPromise = undefined;
    },
    // The browser closed it on its own (its storage failed): reopen on next use.
    terminated: forget,
  }).then(async (d) => (await ensureDefaults(d), d));
  dbPromise = opening;
  // A failure isn't kept: the next use tries again, instead of failing until the page reloads.
  opening.catch(forget);
  return opening;

  function forget() {
    if (dbPromise === opening) dbPromise = undefined;
  }
}

function createStores(d: IDBPDatabase<PinpointDB>) {
  d.createObjectStore('boards', { keyPath: 'id' });
  d.createObjectStore('users', { keyPath: 'id' }).createIndex('board_id', 'board_id');
  d.createObjectStore('configurations', { keyPath: 'id' }).createIndex('board_id', 'board_id');
  d.createObjectStore('configuration_settings', { keyPath: 'id' }).createIndex(
    'configuration_id',
    'configuration_id',
  );
  d.createObjectStore('sessions', { keyPath: 'id' });
  const comments = d.createObjectStore('comments', { keyPath: 'id' });
  comments.createIndex('session_id', 'session_id');
  comments.createIndex('story_run_step_id', 'story_run_step_id');
  d.createObjectStore('issues', { keyPath: 'id' });
  const media = d.createObjectStore('media', { keyPath: 'id' });
  media.createIndex('comment_id', 'comment_id');
  media.createIndex('session_id', 'session_id');
  d.createObjectStore('session_logs', { keyPath: 'id' }).createIndex('session_id', 'session_id');
  d.createObjectStore('session_interactions', { keyPath: 'id' }).createIndex(
    'session_id',
    'session_id',
  );
  d.createObjectStore('chat_messages', { keyPath: 'id' }).createIndex('session_id', 'session_id');
  const answers = d.createObjectStore('ai_answers', { keyPath: 'id' });
  answers.createIndex('chat_message_id', 'chat_message_id');
  answers.createIndex('comment_id', 'comment_id');
  d.createObjectStore('avatars', { keyPath: 'id' });
  d.createObjectStore('stories', { keyPath: 'id' }).createIndex('avatar_id', 'avatar_id');
  const runs = d.createObjectStore('story_runs', { keyPath: 'id' });
  runs.createIndex('story_id', 'story_id');
  runs.createIndex('session_id', 'session_id');
  d.createObjectStore('story_run_steps', { keyPath: 'id' }).createIndex(
    'story_run_id',
    'story_run_id',
  );
  d.createObjectStore('story_run_comments', {
    keyPath: ['story_run_id', 'comment_id'],
  }).createIndex('comment_id', 'comment_id');
}

/** Settings and tokens kept before MAS-211 in chrome.storage.local: dropped with the old data. */
const OLD_KEYS = [
  'linear_auth',
  'default_linear_team_id',
  'default_linear_project_id',
  'default_linear_priority',
  'default_linear_label_ids',
  'issue_filters',
  'title_template',
];

/** The board and the reviewer's own configuration always exist. */
async function ensureDefaults(d: IDBPDatabase<PinpointDB>) {
  const tx = d.transaction(['boards', 'configurations'], 'readwrite');
  const boards = tx.objectStore('boards');
  if (!(await boards.get(BOARD_ID))) await boards.put({ id: BOARD_ID, name: 'Linear' });
  const configs = tx.objectStore('configurations');
  if (!(await configs.index('board_id').getAll(BOARD_ID)).some((c) => !c.base_id))
    await configs.put({ id: crypto.randomUUID(), board_id: BOARD_ID });
  await tx.done;
  if (typeof browser !== 'undefined') await browser.storage?.local.remove(OLD_KEYS);
}

// ponytail: change notification is a BroadcastChannel plus local listeners, enough for
// side panels in several windows; no store library.
const listeners = new Set<() => void>();
const channel =
  typeof BroadcastChannel === 'undefined' ? undefined : new BroadcastChannel('pinpoint-db');
channel?.addEventListener('message', () => listeners.forEach((l) => l()));
// Node (tests) would otherwise stay alive on the open channel.
(channel as { unref?: () => void } | undefined)?.unref?.();
/**
 * Also in the session storage, whose change wakes the background (a broadcast doesn't): the
 * right-click menu follows whether a session is in progress.
 */
export const DB_CHANGED = 'pinpoint_db_changed';
function changed() {
  listeners.forEach((l) => l());
  channel?.postMessage('changed');
  // Through globalThis: the tests run without a browser.
  const session = (
    globalThis as { chrome?: { storage?: { session?: { set(v: object): Promise<void> } } } }
  ).chrome?.storage?.session;
  void session?.set({ [DB_CHANGED]: Date.now() }).catch(() => {});
}
export function onChange(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

// Sessions

/** Newest first. */
export async function listSessions(): Promise<SessionView[]> {
  const d = await db();
  const all = await d.getAll('sessions');
  const out = await Promise.all(all.map((s) => withName(d, s)));
  return out.sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export async function getSession(id: string): Promise<SessionView | undefined> {
  const d = await db();
  const s = await d.get('sessions', id);
  return s && withName(d, s);
}

async function withName(d: IDBPDatabase<PinpointDB>, s: Session): Promise<SessionView> {
  const issue = s.parent_issue_id ? await d.get('issues', s.parent_issue_id) : undefined;
  return { ...s, name: issue?.title, parent: issue };
}

/** Starts a session in progress, with its own copy of the reviewer's configuration. */
export async function createSession({
  name,
  parent,
  metadata = {},
}: {
  name?: string;
  /** An issue of the board (UC-93): the session's parent issue, and its name. */
  parent?: Required<Omit<Issue, 'requested_at'>>;
  metadata?: Session['metadata'];
}): Promise<SessionView> {
  const session: Session = {
    id: crypto.randomUUID(),
    configuration_id: await copyConfiguration(await defaultConfigurationId()),
    status: SESSION_STATUS.in_progress,
    metadata,
    created_at: now(),
  };
  const issue: Issue | undefined =
    parent ?? (name ? { id: crypto.randomUUID(), title: name } : undefined);
  if (issue) {
    await (await db()).put('issues', issue);
    session.parent_issue_id = issue.id;
  }
  await activate(session);
  return { ...session, name: issue?.title, parent: issue };
}

/** Saves the session in progress and pauses any other: one review mode at a time. */
async function activate(session: Session) {
  const tx = (await db()).transaction('sessions', 'readwrite');
  const paused: string[] = [];
  for (const other of await tx.store.getAll()) {
    if (other.status === SESSION_STATUS.in_progress && other.id !== session.id) {
      await tx.store.put({ ...other, status: SESSION_STATUS.paused });
      paused.push(other.id);
    }
  }
  await tx.store.put(session);
  await tx.done;
  changed();
  await endPausedIfAllSent(paused);
}

/**
 * UC-157 wherever a session is paused: one with every comment sent ends instead. A follow-up to a
 * status already saved, so it never fails the step: a failed check leaves the session paused.
 */
async function endPausedIfAllSent(ids: string[]) {
  for (const id of ids) await endIfAllSent(id).catch(() => {});
}

/**
 * One database step, so a rename meanwhile isn't overwritten. `from`: only a session in that
 * status changes (Back pauses a session in progress, never an ended one). In progress pauses the
 * one that was. MAS-253: ending isn't final; Continue review brings an ended session back.
 */
export async function setSessionStatus(id: string, status: SessionStatus, from?: SessionStatus) {
  const tx = (await db()).transaction('sessions', 'readwrite');
  const session = await tx.store.get(id);
  if (!session || (from !== undefined && session.status !== from)) return tx.done;
  const paused = status === SESSION_STATUS.paused ? [id] : [];
  if (status === SESSION_STATUS.in_progress)
    for (const other of await tx.store.getAll())
      if (other.status === SESSION_STATUS.in_progress && other.id !== id) {
        await tx.store.put({ ...other, status: SESSION_STATUS.paused });
        paused.push(other.id);
      }
  await tx.store.put({
    ...session,
    status,
    ended_at: status === SESSION_STATUS.ended ? now() : undefined,
  });
  await tx.done;
  changed();
  await endPausedIfAllSent(paused);
}

/** Every comment of the session is in Linear (and there is at least one). */
export async function allSent(id: string) {
  const comments = await listComments(id);
  return comments.length > 0 && comments.every((c) => c.status === 'sent');
}

/** A paused session ends once all its comments are sent: nothing is left to review (UC-157). */
export async function endIfAllSent(id: string) {
  if (await allSent(id)) await setSessionStatus(id, SESSION_STATUS.ended, SESSION_STATUS.paused);
}

/** The name is the parent issue's title: renaming changes it, or records the issue. */
export async function renameSession(id: string, name: string) {
  const tx = (await db()).transaction(['sessions', 'issues'], 'readwrite');
  const session = await tx.objectStore('sessions').get(id);
  if (!session) return;
  const issues = tx.objectStore('issues');
  const issue = session.parent_issue_id ? await issues.get(session.parent_issue_id) : undefined;
  if (issue && name && !issue.external_id) await issues.put({ ...issue, title: name });
  else if (issue && !issue.external_id) {
    // No name and not on the board yet: the session has no parent issue any more.
    await issues.delete(issue.id);
    const next = { ...session };
    delete next.parent_issue_id;
    await tx.objectStore('sessions').put(next);
  } else if (name) {
    // No parent issue yet, or an issue of the board picked before (UC-06): the name makes a new
    // one. The board's issue itself is never renamed.
    const created: Issue = { id: crypto.randomUUID(), title: name };
    await issues.put(created);
    await tx.objectStore('sessions').put({ ...session, parent_issue_id: created.id });
  }
  await tx.done;
  changed();
}

/**
 * UC-06: an issue of the board becomes the session's parent issue, at any time. A name given
 * before, not on the board yet, is dropped for it.
 */
export async function setSessionParent(id: string, parent: Required<Omit<Issue, 'requested_at'>>) {
  const tx = (await db()).transaction(['sessions', 'issues'], 'readwrite');
  const sessions = tx.objectStore('sessions');
  const session = await sessions.get(id);
  if (!session) return;
  const issues = tx.objectStore('issues');
  const old = session.parent_issue_id ? await issues.get(session.parent_issue_id) : undefined;
  if (old && !old.external_id && old.id !== parent.id) await issues.delete(old.id);
  await issues.put(parent);
  await sessions.put({ ...session, parent_issue_id: parent.id });
  await tx.done;
  changed();
}

/** Deletes a session with its comments, issues, media, logs and steps. Never touches the board. */
export async function deleteSession(id: string) {
  const d = await db();
  const tx = d.transaction(
    [
      'sessions',
      'comments',
      'issues',
      'media',
      'session_logs',
      'session_interactions',
      'story_runs',
      'story_run_comments',
      'chat_messages',
      'ai_answers',
    ],
    'readwrite',
  );
  const media = tx.objectStore('media');
  const issues = tx.objectStore('issues');
  for (const c of await tx.objectStore('comments').index('session_id').getAll(id)) {
    if (c.issue_id) await issues.delete(c.issue_id);
    await dropComment(tx, c.id);
  }
  // Its AI drafts went with its comments; the stories stay, their runs end and lose the session.
  const runs = tx.objectStore('story_runs');
  for (const run of await runs.index('session_id').getAll(id)) {
    const next = stopped(run);
    delete next.session_id;
    await runs.put(next);
  }
  const answers = tx.objectStore('ai_answers');
  for (const m of await tx.objectStore('chat_messages').index('session_id').getAllKeys(id)) {
    for (const key of await answers.index('chat_message_id').getAllKeys(m))
      await answers.delete(key);
    await tx.objectStore('chat_messages').delete(m);
  }
  for (const key of await media.index('session_id').getAllKeys(id)) await media.delete(key);
  for (const store of ['session_logs', 'session_interactions'] as const)
    for (const key of await tx.objectStore(store).index('session_id').getAllKeys(id))
      await tx.objectStore(store).delete(key);
  const session = await tx.objectStore('sessions').get(id);
  // A board issue picked for several sessions is shared: it stays while another one uses it,
  // or while it is a comment's own issue (a sent comment picked as a parent).
  const parentId = session?.parent_issue_id;
  if (parentId) {
    const shared =
      (await tx.objectStore('sessions').getAll()).some(
        (o) => o.id !== id && o.parent_issue_id === parentId,
      ) || (await tx.objectStore('comments').getAll()).some((c) => c.issue_id === parentId);
    if (!shared) await issues.delete(parentId);
  }
  await tx.objectStore('sessions').delete(id);
  await tx.done;
  if (session) await deleteConfiguration(session.configuration_id);
  changed();
}

// Comments

type AnyTx = IDBPTransaction<PinpointDB, ArrayLike<StoreNames<PinpointDB>>, 'readwrite'>;

/** Deletes a comment, its media, the AI answers asked in it, and the runs' links to it. */
async function dropComment(tx: AnyTx, id: string) {
  for (const store of ['media', 'story_run_comments', 'ai_answers'] as const)
    for (const key of await tx.objectStore(store).index('comment_id').getAllKeys(id))
      await tx.objectStore(store).delete(key);
  await tx.objectStore('comments').delete(id);
}

/**
 * Where a comment is, from its issue: no issue yet (draft), requested but not confirmed by the
 * board (the issue may exist: check before sending again, MAS-65), or sent.
 */
export type CommentStatus = 'draft' | 'unconfirmed' | 'sent';
export function commentStatus(c: Pick<Comment, 'issue_id'>, issue?: Issue): CommentStatus {
  return !c.issue_id ? 'draft' : issue?.external_id ? 'sent' : 'unconfirmed';
}

/** A comment with its issue and its answers (UC-15), as the screens read it. */
/** A comment with its author: the agent that wrote it, if any (unset: the reviewer). */
export type AuthoredComment = Comment & { agent?: Agent };

export interface CommentView extends Omit<AuthoredComment, 'sequence_number'> {
  /** Every comment the screens list has a number (0 for an answer, and for an AI draft). */
  sequence_number: number;
  issue?: Issue;
  status: CommentStatus;
  /** Oldest first. They go in the comment's issue. */
  answers: AuthoredComment[];
}

/** Its author, read from the AI answer that wrote it. */
async function authored(d: IDBPDatabase<PinpointDB>, c: Comment): Promise<AuthoredComment> {
  const agent = c.ai_answer_id && (await d.get('ai_answers', c.ai_answer_id))?.agent;
  return agent ? { ...c, agent } : c;
}

const byTime = (a: Comment, b: Comment) => a.created_at.localeCompare(b.created_at);

async function view(d: IDBPDatabase<PinpointDB>, c: Comment, all: Comment[]) {
  const issue = c.issue_id ? await d.get('issues', c.issue_id) : undefined;
  const answers = await Promise.all(
    all
      .filter((a) => a.parent_comment_id === c.id)
      .sort(byTime)
      .map((a) => authored(d, a)),
  );
  const status = commentStatus(c, issue);
  return {
    ...(await authored(d, c)),
    sequence_number: c.sequence_number ?? 0,
    issue,
    status,
    answers,
  } satisfies CommentView;
}

/**
 * The comments of a session, in the order they were made, with their issue and answers. AI
 * drafts are left out: nothing that lists, sends, exports or counts comments sees them.
 */
export async function listComments(sessionId: string): Promise<CommentView[]> {
  const d = await db();
  const all = await d.getAllFromIndex('comments', 'session_id', sessionId);
  const out: CommentView[] = [];
  for (const c of all
    .filter((c) => !c.parent_comment_id && !isAiDraft(c))
    .sort((a, b) => (a.sequence_number ?? 0) - (b.sequence_number ?? 0)))
    out.push(await view(d, c, all));
  return out;
}

export type NewComment = Omit<Comment, 'id' | 'sequence_number' | 'created_at' | 'issue_id'>;

/** Saves a comment and its element screenshot in one transaction: both or neither. */
export async function addComment(
  data: NewComment,
  screenshot?: Blob,
  pageShot?: Blob,
  /** UC-49: images the reviewer pasted or dropped, in their order. */
  images: Blob[] = [],
  /** MAS-239: the recorded box. */
  video?: Blob,
) {
  const tx = (await db()).transaction(['sessions', 'comments', 'media'], 'readwrite');
  const session = await tx.objectStore('sessions').get(data.session_id);
  if (!session) throw new Error(i18n.t('errors.sessionGone'));
  // An ended session takes answers still (a last review), not new comments (MAS-255).
  if (session.status === SESSION_STATUS.ended && !data.parent_comment_id)
    throw new Error(i18n.t('errors.sessionEnded'));
  const existing = await tx.objectStore('comments').index('session_id').getAll(data.session_id);
  if (data.parent_comment_id) {
    const parent = existing.find((c) => c.id === data.parent_comment_id);
    // Deleted, or sent meanwhile (another panel): the answer would be lost or never sent.
    if (!parent || parent.issue_id) throw new Error(i18n.t('errors.noMoreAnswers'));
  }
  const comment: Comment = {
    ...data,
    id: crypto.randomUUID(),
    // An answer has no number of its own (0) until it is made its own issue; an AI draft has
    // none until it is validated.
    sequence_number: data.parent_comment_id
      ? 0
      : isAiDraft(data)
        ? undefined
        : Math.max(0, ...existing.map((c) => c.sequence_number ?? 0)) + 1,
    created_at: now(),
  };
  await tx.objectStore('comments').add(comment);
  if (screenshot)
    await tx.objectStore('media').add({
      id: crypto.randomUUID(),
      comment_id: comment.id,
      file: screenshot,
      type: MEDIA_TYPE.element_screenshot,
    });
  // UC-107: the visible part of the page, besides the element.
  if (pageShot)
    await tx.objectStore('media').add({
      id: crypto.randomUUID(),
      comment_id: comment.id,
      file: pageShot,
      type: MEDIA_TYPE.page_screenshot,
    });
  if (video)
    await tx.objectStore('media').add({
      id: crypto.randomUUID(),
      comment_id: comment.id,
      file: video,
      type: MEDIA_TYPE.video,
    });
  for (const [i, file] of images.entries())
    await tx.objectStore('media').add({
      // Ids in their order: the index lists them by id, so "Reference image 1" stays first.
      id: `${comment.id}-image-${String(i).padStart(3, '0')}`,
      comment_id: comment.id,
      file,
      type: MEDIA_TYPE.image,
    });
  await tx.done;
  changed();
  return comment;
}

/**
 * UC-49, UC-105 while editing: the comment's images become these, in this order. Done in one
 * transaction, so a failure leaves the old ones.
 */
export async function setCommentImages(commentId: string, images: Blob[]) {
  const tx = (await db()).transaction(['comments', 'media'], 'readwrite');
  await editable(tx.objectStore('comments'), commentId);
  const media = tx.objectStore('media');
  for (const m of await media.index('comment_id').getAll(commentId))
    if (m.type === MEDIA_TYPE.image) await media.delete(m.id);
  for (const [i, file] of images.entries())
    await media.add({
      id: `${commentId}-image-${String(i).padStart(3, '0')}`,
      comment_id: commentId,
      file,
      type: MEDIA_TYPE.image,
    });
  await tx.done;
  changed();
}

/**
 * An edit saved: the text, and the images when given (UC-105), in one database step, so a send
 * claiming the comment meanwhile takes all of it or none of it.
 */
export async function editComment(id: string, text: string, images?: Blob[]) {
  const tx = (await db()).transaction(['comments', 'media'], 'readwrite');
  const comment = await editable(tx.objectStore('comments'), id);
  await tx.objectStore('comments').put({ ...comment, content: { ...comment.content, text } });
  if (images) {
    const media = tx.objectStore('media');
    for (const m of await media.index('comment_id').getAll(id))
      if (m.type === MEDIA_TYPE.image) await media.delete(m.id);
    for (const [i, file] of images.entries())
      await media.add({
        id: `${id}-image-${String(i).padStart(3, '0')}`,
        comment_id: id,
        file,
        type: MEDIA_TYPE.image,
      });
  }
  await tx.done;
  changed();
}

/**
 * A rectangle resized: the element and its new screenshot (cut beforehand) in one database step,
 * so the thumbnail always shows the comment's rectangle. The screenshot is uploaded again at the
 * next send.
 */
export async function resizeComment(id: string, element: Comment['element'], shot?: Blob) {
  const tx = (await db()).transaction(['comments', 'media'], 'readwrite');
  const comment = await editable(tx.objectStore('comments'), id);
  await tx.objectStore('comments').put({ ...comment, element });
  const media = tx.objectStore('media');
  const old = (await media.index('comment_id').getAll(id)).find(
    (m) => m.type === MEDIA_TYPE.element_screenshot,
  );
  if (shot && old) await media.put({ ...old, file: shot, url: undefined });
  await tx.done;
  changed();
}

/** A comment's pasted images, in the order they were added. */
export async function listCommentImages(commentId: string) {
  const all = await (await db()).getAllFromIndex('media', 'comment_id', commentId);
  return all.filter((m) => m.type === MEDIA_TYPE.image);
}

/** One comment with its issue, for its card on the page. */
export async function getComment(id: string): Promise<CommentView | undefined> {
  const d = await db();
  const c = await d.get('comments', id);
  if (!c) return undefined;
  return view(d, c, await d.getAllFromIndex('comments', 'session_id', c.session_id));
}

/**
 * Makes an answer its own issue (UC-76): it leaves its comment, takes the next number, and keeps
 * a copy of the comment's element, page and screenshot.
 */
export async function splitAnswer(id: string) {
  const tx = (await db()).transaction(['comments', 'media'], 'readwrite');
  const comments = tx.objectStore('comments');
  const media = tx.objectStore('media');
  const answer = await comments.get(id);
  const parent = answer?.parent_comment_id && (await comments.get(answer.parent_comment_id));
  if (!answer || !parent) throw new Error(i18n.t('errors.answerGone'));
  // UC-76: not for an AI answer. Out of its comment, it would be a numbered AI draft.
  if (answer.ai_answer_id) throw new Error(i18n.t('errors.aiAnswerStays'));
  await editable(comments, id);
  const all = await comments.index('session_id').getAll(answer.session_id);
  const { element, page_url, page_title, metadata } = parent;
  const next: Comment = {
    ...answer,
    element,
    page_url,
    page_title,
    metadata,
    sequence_number: Math.max(0, ...all.map((c) => c.sequence_number ?? 0)) + 1,
  };
  delete next.parent_comment_id;
  await comments.put(next);
  for (const m of await media.index('comment_id').getAll(parent.id))
    if (m.type === MEDIA_TYPE.element_screenshot || m.type === MEDIA_TYPE.page_screenshot)
      await media.add({ ...m, id: crypto.randomUUID(), comment_id: id, url: undefined });
  await tx.done;
  changed();
  return next;
}

/**
 * The reviewer reordered comments in the side panel's list: each takes its new number (its #, on
 * its pin and its issue). Sent comments are never renumbered.
 */
export async function renumberComments(numbers: { id: string; n: number }[]) {
  const tx = (await db()).transaction('comments', 'readwrite');
  for (const { id, n } of numbers) {
    const c = await tx.store.get(id);
    if (c && !c.issue_id && c.sequence_number !== n)
      await tx.store.put({ ...c, sequence_number: n });
  }
  await tx.done;
  changed();
}

/**
 * Deletes a comment with its answers (UC-33), their media and local issue records. Never touches
 * the board.
 */
export async function deleteComment(id: string) {
  const tx = (await db()).transaction(
    ['comments', 'media', 'issues', 'story_run_comments', 'ai_answers'],
    'readwrite',
  );
  const comments = tx.objectStore('comments');
  const comment = await comments.get(id);
  if (!comment) return void (await tx.done);
  await editable(comments, id);
  const answers = (await comments.index('session_id').getAll(comment.session_id)).filter(
    (c) => c.parent_comment_id === id,
  );
  for (const c of [comment, ...answers]) {
    if (c.issue_id) await tx.objectStore('issues').delete(c.issue_id);
    await dropComment(tx, c.id);
  }
  await tx.done;
  changed();
}

/** The media of a comment, of one type. */
/** All the media of a comment or an answer (screenshots, images, video), as the screens order them. */
export async function listCommentMedia(commentId: string) {
  return (await db()).getAllFromIndex('media', 'comment_id', commentId);
}

export async function getMedia(commentId: string, type: MediaType) {
  const all = await (await db()).getAllFromIndex('media', 'comment_id', commentId);
  return all.find((m) => m.type === type);
}

/** UC-108: a step of the trail goes to the session in progress; none in progress, it's dropped. */
export interface PageState {
  url: string;
  width: number;
  height: number;
  scale: number;
}

/**
 * MAS-227: what addInteraction needs of a session's trail (its size, its last time, its last
 * page), kept between steps so a step costs the same at the end of a long session as at its
 * start. Checked against the trail's size each time: a trail sent or deleted meanwhile, here or
 * from another page, is read again.
 */
const trailTail = new Map<string, { count: number; last: string; url?: string }>();

/**
 * UC-108: a step goes to the session in progress (none: it's dropped). The trail starts where the
 * reviewer is: a viewport step first, and a navigate step whenever the page differs from the
 * last one. One transaction per call, so steps keep the order they came in.
 */
export async function addInteraction(page: PageState, step?: unknown) {
  const tx = (await db()).transaction(['sessions', 'session_interactions'], 'readwrite');
  const s = (await tx.objectStore('sessions').getAll()).find(
    (x) => x.status === SESSION_STATUS.in_progress,
  );
  if (!s) return tx.done;
  const store = tx.objectStore('session_interactions');
  const count = await store.index('session_id').count(s.id);
  const kept = trailTail.get(s.id);
  const tail =
    kept?.count === count
      ? { ...kept }
      : await store
          .index('session_id')
          .getAll(s.id)
          .then((all) => {
            const steps = all.sort(byCreated);
            const type = (i?: (typeof steps)[number]) => i?.step as { type: string; url?: string };
            return {
              count,
              last: steps.at(-1)?.created_at ?? '',
              url: type(steps.findLast((i) => type(i).type === 'navigate'))?.url,
            };
          });
  const add = async (x: { type: string; url?: string; [k: string]: unknown }) => {
    // Strictly later than the last one: two steps in one millisecond keep their order.
    const t = now();
    tail.last = t > tail.last ? t : new Date(Date.parse(tail.last) + 1).toISOString();
    if (x.type === 'navigate') tail.url = x.url;
    tail.count++;
    await store.add({ id: crypto.randomUUID(), session_id: s.id, step: x, created_at: tail.last });
  };
  if (!count)
    await add({
      type: 'setViewport',
      width: page.width,
      height: page.height,
      deviceScaleFactor: page.scale,
      isMobile: false,
      hasTouch: false,
      isLandscape: false,
    });
  if (tail.url !== page.url) await add({ type: 'navigate', url: page.url });
  if (step) await add(step as { type: string });
  await tx.done;
  trailTail.set(s.id, tail); // only once written: a failed step leaves it to be read again
}

const byCreated = (a: { created_at: string }, b: { created_at: string }) =>
  a.created_at.localeCompare(b.created_at);

export async function listInteractions(sessionId: string) {
  const all = await (await db()).getAllFromIndex('session_interactions', 'session_id', sessionId);
  return all.sort(byCreated);
}

export async function deleteInteractions(sessionId: string) {
  const tx = (await db()).transaction('session_interactions', 'readwrite');
  for (const key of await tx.store.index('session_id').getAllKeys(sessionId))
    await tx.store.delete(key);
  await tx.done;
}

type Interaction = Awaited<ReturnType<typeof listInteractions>>[number];

/**
 * Forgets the steps sent. Steps recorded meanwhile stay, and get the last sent viewport and page
 * back in front of them: a trail always starts where the reviewer was, or it can't be replayed.
 */
export async function forgetSentInteractions(sessionId: string, sent: Interaction[]) {
  const tx = (await db()).transaction('session_interactions', 'readwrite');
  for (const i of sent) await tx.store.delete(i.id);
  const first = (await tx.store.index('session_id').getAll(sessionId)).sort(byCreated)[0];
  const type = (i?: Interaction) => (i?.step as { type?: string } | undefined)?.type;
  if (first && type(first) !== 'setViewport') {
    const start = [sent.findLast((i) => type(i) === 'setViewport')];
    if (type(first) !== 'navigate') start.push(sent.findLast((i) => type(i) === 'navigate'));
    // Just before the first step left, in order.
    const at = Date.parse(first.created_at) - start.length;
    for (const [n, i] of start.entries())
      if (i) await tx.store.put({ ...i, created_at: new Date(at + n).toISOString() });
  }
  await tx.done;
}

/** Console entries kept per session; past it, only errors, up to twice as many in all. */
export const MAX_LOGS = 2000;
const MAX_LOG_TEXT = 2000;

/**
 * UC-50: a console entry of a reviewed page goes to the session in progress; none in progress
 * (paused, or no session), it's dropped. Past MAX_LOGS only errors are kept, and past twice that
 * nothing: a page that throws in a loop can't fill the browser, nor make the file too big to send.
 */
export async function addSessionLog(entry: LogEntry) {
  const session_id = await inProgressId();
  if (session_id) await addSessionLogs([{ ...entry, session_id }]);
}

type LogEntry = Pick<SessionLog, 'level' | 'message' | 'page_url' | 'logged_at'>;

/** The session in progress now, if any. */
export async function inProgressId() {
  const all = await (await db()).getAll('sessions');
  return all.find((x) => x.status === SESSION_STATUS.in_progress)?.id;
}

/**
 * MAS-227: several entries in one transaction: a page that logs a lot costs one write a batch.
 * Each entry names its session, the one in progress when it was printed: a session ended or
 * paused meanwhile still gets its last lines; a session deleted meanwhile gets nothing.
 */
export async function addSessionLogs(entries: (LogEntry & { session_id: string })[]) {
  const tx = (await db()).transaction(['sessions', 'session_logs'], 'readwrite');
  const store = tx.objectStore('session_logs');
  const counts = new Map<string, number>();
  for (const entry of entries) {
    let count = counts.get(entry.session_id);
    if (count === undefined) {
      const exists = await tx.objectStore('sessions').getKey(entry.session_id);
      count = exists ? await store.index('session_id').count(entry.session_id) : Infinity;
    }
    if (count >= 2 * MAX_LOGS || (count >= MAX_LOGS && entry.level !== LOG_LEVEL.error)) {
      counts.set(entry.session_id, count);
      continue;
    }
    counts.set(entry.session_id, count + 1);
    await store.add({
      ...entry,
      message: entry.message.slice(0, MAX_LOG_TEXT),
      id: crypto.randomUUID(),
    });
  }
  return tx.done;
}

/** In the order they were printed. */
export async function listSessionLogs(sessionId: string) {
  const all = await (await db()).getAllFromIndex('session_logs', 'session_id', sessionId);
  return all.sort((a, b) => a.logged_at.localeCompare(b.logged_at));
}

/** Only these: entries added meanwhile stay. */
export async function deleteLogs(ids: string[]) {
  const tx = (await db()).transaction('session_logs', 'readwrite');
  for (const id of ids) await tx.store.delete(id);
  await tx.done;
}

export async function deleteSessionLogs(sessionId: string) {
  const tx = (await db()).transaction('session_logs', 'readwrite');
  for (const key of await tx.store.index('session_id').getAllKeys(sessionId))
    await tx.store.delete(key);
  await tx.done;
}

/** UC-51: a recording of the session's tab, kept here until the session is sent. */
export async function addSessionVideo(sessionId: string, file: Blob) {
  const d = await db();
  // A recording that ends after its session was deleted has nowhere to go: dropped. An ended
  // session keeps it: its comments may not be sent yet (MAS-253).
  const session = await d.get('sessions', sessionId);
  if (!session) return;
  await d.put('media', {
    id: crypto.randomUUID(),
    session_id: sessionId,
    file,
    type: MEDIA_TYPE.video,
  });
  changed();
}

/**
 * MAS-257: every comment is in Linear, yet the session's trail, console log or recording is still
 * here. Each is deleted once attached to the parent issue, so what is left wasn't attached yet.
 */
export async function trailWaiting(sessionId: string) {
  if (!(await allSent(sessionId))) return false;
  const d = await db();
  const [steps, logs, videos] = await Promise.all([
    d.countFromIndex('session_interactions', 'session_id', sessionId),
    d.countFromIndex('session_logs', 'session_id', sessionId),
    listSessionVideos(sessionId),
  ]);
  return steps + logs + videos.length > 0;
}

export async function listSessionVideos(sessionId: string) {
  const all = await (await db()).getAllFromIndex('media', 'session_id', sessionId);
  return all.filter((m) => m.type === MEDIA_TYPE.video);
}

export async function deleteMedia(id: string) {
  await (await db()).delete('media', id);
  changed();
}

export async function deleteSessionVideos(sessionId: string) {
  const tx = (await db()).transaction('media', 'readwrite');
  for (const m of await tx.store.index('session_id').getAll(sessionId))
    if (m.type === MEDIA_TYPE.video) await tx.store.delete(m.id);
  await tx.done;
  changed();
}

/** UC-64: once its issue is in Linear, the comment's media live there; nothing stays here. */
export async function deleteCommentMedia(commentId: string) {
  const tx = (await db()).transaction('media', 'readwrite');
  for (const key of await tx.store.index('comment_id').getAllKeys(commentId))
    await tx.store.delete(key);
  await tx.done;
  changed();
}

export async function saveMedia(media: Media) {
  await (await db()).put('media', media);
}

/** Per session: how many comments it holds and how many reached the board. */
export async function commentCounts() {
  const d = await db();
  // `firstPage`: the title of the page commented first, to suggest a name (MAS-228).
  const counts = new Map<
    string,
    { total: number; sent: number; firstPage?: string; firstSeq?: number }
  >();
  for (const c of await d.getAll('comments')) {
    if (c.parent_comment_id || isAiDraft(c)) continue; // an answer is part of its comment
    const n = counts.get(c.session_id) ?? { total: 0, sent: 0 };
    n.total++;
    const seq = c.sequence_number ?? 0;
    if (n.firstSeq === undefined || seq < n.firstSeq) {
      n.firstSeq = seq;
      n.firstPage = c.page_title?.trim() || undefined;
    }
    if (c.issue_id && (await d.get('issues', c.issue_id))?.external_id) n.sent++;
    counts.set(c.session_id, n);
  }
  return counts;
}

// Issues

// Read when thrown, not when loaded: the recorder's document loads this file without i18n.
const sending = () => i18n.t('errors.commentSending');

/** Throws unless the comment, or the comment an answer belongs to, is still a draft. */
async function editable(comments: { get(id: string): Promise<Comment | undefined> }, id: string) {
  const c = await comments.get(id);
  if (!c) throw new Error(i18n.t('errors.commentGone'));
  const parent = c.parent_comment_id ? await comments.get(c.parent_comment_id) : undefined;
  if (c.issue_id || parent?.issue_id) throw new Error(sending());
  return c;
}

/**
 * Sending claims a draft, in one database step: its issue is recorded (so it is no longer a
 * draft, and every change to it or its answers is refused from then on), and everything sent is
 * read at that moment: the comment, its answers, their media. The upload, the issue and the
 * cleanup all use this one snapshot. A comment already claimed is refused: never sent twice. A
 * closed panel or a crash leaves it "not confirmed", never lost.
 * The issue id is the comment's, always: after a drop, the board refuses a twin ("already exists").
 */
export async function claimComment(commentId: string, title: (c: CommentView) => string) {
  const tx = (await db()).transaction(['comments', 'issues', 'media'], 'readwrite');
  const comments = tx.objectStore('comments');
  const comment = await comments.get(commentId);
  if (!comment) throw new Error(i18n.t('errors.commentGone'));
  if (comment.issue_id) throw new Error(sending());
  if (isAiDraft(comment)) throw new Error(i18n.t('errors.notValidated'));
  const answers = (await comments.index('session_id').getAll(comment.session_id))
    .filter((a) => a.parent_comment_id === comment.id)
    .sort(byTime);
  const draft: CommentView = {
    ...comment,
    sequence_number: comment.sequence_number ?? 0,
    status: 'draft',
    answers,
  };
  const issue: Issue = { id: comment.id, title: title(draft) };
  await tx.objectStore('issues').put(issue);
  await comments.put({ ...comment, issue_id: issue.id });
  const media: Media[] = [];
  for (const c of [comment, ...answers])
    media.push(
      ...(await tx.objectStore('media').index('comment_id').getAll(c.id)).sort((a, b) =>
        a.id.localeCompare(b.id),
      ),
    );
  await tx.done;
  changed();
  return {
    issue,
    comment: { ...draft, issue_id: issue.id, issue, status: 'unconfirmed' } as CommentView,
    media,
  };
}

/**
 * The media are uploaded: the board is asked for the issue now. False when the claim is no
 * longer this send's (released meanwhile): then the board is not asked.
 */
export async function requestedIssue(id: string) {
  const tx = (await db()).transaction(['comments', 'issues'], 'readwrite');
  const issue = await tx.objectStore('issues').get(id);
  const comment = await tx.objectStore('comments').get(id);
  const ours = !!issue && !issue.requested_at && comment?.issue_id === id;
  if (ours) await tx.objectStore('issues').put({ ...issue, requested_at: now() });
  await tx.done;
  if (ours) changed();
  return ours;
}

/**
 * Sends cut off while their media uploaded (the panel closed, the browser quit): the board was
 * never asked, so those comments are drafts again. Called when no send is running.
 */
export async function releaseUploads() {
  const tx = (await db()).transaction(['comments', 'issues'], 'readwrite');
  const comments = tx.objectStore('comments');
  let released = false;
  for (const issue of await tx.objectStore('issues').getAll()) {
    if (issue.requested_at || issue.external_id) continue;
    const comment = await comments.get(issue.id);
    if (comment?.issue_id !== issue.id) continue; // a session's parent issue, not a claim
    await tx.objectStore('issues').delete(issue.id);
    const draft = { ...comment };
    delete draft.issue_id;
    await comments.put(draft);
    released = true;
  }
  await tx.done;
  if (released) changed();
}

export async function getIssue(id: string) {
  return (await db()).get('issues', id);
}

/** The board confirmed the issue. */
export async function confirmIssue(id: string, external_id: string, url: string) {
  const tx = (await db()).transaction('issues', 'readwrite');
  const issue = await tx.store.get(id);
  if (issue) await tx.store.put({ ...issue, external_id, url });
  await tx.done;
  changed();
}

/** The board has no such issue: the comment is a draft again, safe to send. */
export async function dropIssue(commentId: string) {
  const tx = (await db()).transaction(['comments', 'issues'], 'readwrite');
  const comment = await tx.objectStore('comments').get(commentId);
  if (comment?.issue_id) {
    await tx.objectStore('issues').delete(comment.issue_id);
    const draft = { ...comment };
    delete draft.issue_id;
    await tx.objectStore('comments').put(draft);
  }
  await tx.done;
  changed();
}

// Board

export async function getBoard() {
  return (await db()).get('boards', BOARD_ID);
}

/** Connection fields of the board; undefined clears one. */
export async function saveBoard(patch: Partial<Omit<Board, 'id' | 'name'>>) {
  const d = await db();
  const tx = d.transaction('boards', 'readwrite');
  const board = (await tx.store.get(BOARD_ID)) ?? { id: BOARD_ID, name: 'Linear' };
  await tx.store.put({ ...board, ...patch });
  await tx.done;
  changed();
}

// Users

/** The person connected to the board, if any. */
export async function getUser() {
  return (await (await db()).getAllFromIndex('users', 'board_id', BOARD_ID))[0];
}

/** Saves the connected person, in place of any other on this board (one account at a time). */
export async function saveUser(user: Pick<User, 'id' | 'name' | 'avatar_url'>) {
  const tx = (await db()).transaction(['users', 'boards'], 'readwrite');
  // Disconnected while their name was on its way: the person went with the connection.
  if (!(await tx.objectStore('boards').get(BOARD_ID))?.connected_at) return tx.done;
  const store = tx.objectStore('users');
  const others = await store.index('board_id').getAll(BOARD_ID);
  const kept = others.find((u) => u.id === user.id);
  for (const u of others) if (u.id !== user.id) await store.delete(u.id);
  await store.put({
    ...user,
    board_id: BOARD_ID,
    is_agent: false,
    created_at: kept?.created_at ?? now(),
  });
  await tx.done;
  changed();
}

/** On Disconnect: the person goes with the connection. */
export async function deleteUsers() {
  const tx = (await db()).transaction('users', 'readwrite');
  for (const key of await tx.store.index('board_id').getAllKeys(BOARD_ID))
    await tx.store.delete(key);
  await tx.done;
  changed();
}

// Configurations

/** The reviewer's own configuration: the one without a base. */
export async function defaultConfigurationId() {
  const d = await db();
  const all = await d.getAllFromIndex('configurations', 'board_id', BOARD_ID);
  return all.find((c) => !c.base_id)!.id; // made by ensureDefaults()
}

export async function listConfigurationSettings(configurationId: string) {
  return (await db()).getAllFromIndex(
    'configuration_settings',
    'configuration_id',
    configurationId,
  );
}

export type SettingInput = Omit<ConfigurationSetting, 'id' | 'configuration_id'> & { id?: string };

/**
 * Replaces the settings of a configuration with what `update` returns from the stored ones, in
 * one transaction: two quick changes can't undo each other.
 */
export async function updateConfigurationSettings(
  configurationId: string,
  update: (rows: ConfigurationSetting[]) => SettingInput[],
) {
  const tx = (await db()).transaction('configuration_settings', 'readwrite');
  const rows = await tx.store.index('configuration_id').getAll(configurationId);
  const next = update(rows);
  const kept = new Set(next.map((r) => r.id).filter(Boolean));
  for (const r of rows) if (!kept.has(r.id)) await tx.store.delete(r.id);
  for (const r of next)
    await tx.store.put({
      ...r,
      id: r.id ?? crypto.randomUUID(),
      configuration_id: configurationId,
    });
  await tx.done;
  changed();
}

export async function copyConfiguration(baseId: string) {
  const d = await db();
  const tx = d.transaction(['configurations', 'configuration_settings'], 'readwrite');
  const copy = { id: crypto.randomUUID(), board_id: BOARD_ID, base_id: baseId };
  await tx.objectStore('configurations').put(copy);
  const settings = tx.objectStore('configuration_settings');
  for (const r of await settings.index('configuration_id').getAll(baseId))
    await settings.put({ ...r, id: crypto.randomUUID(), configuration_id: copy.id });
  await tx.done;
  return copy.id;
}

async function deleteConfiguration(id: string) {
  const tx = (await db()).transaction(['configurations', 'configuration_settings'], 'readwrite');
  const settings = tx.objectStore('configuration_settings');
  for (const key of await settings.index('configuration_id').getAllKeys(id))
    await settings.delete(key);
  await tx.objectStore('configurations').delete(id);
  await tx.done;
}

// Avatars and stories

/** A run whose story or session is deleted can't go on: playing or paused, it is stopped. */
function stopped(run: StoryRun): StoryRun {
  const open =
    run.status === STORY_RUN_STATUS.in_progress || run.status === STORY_RUN_STATUS.paused;
  return { ...run, status: open ? STORY_RUN_STATUS.stopped : run.status };
}

const STORY_STORES = [
  'avatars',
  'stories',
  'story_runs',
  'story_run_steps',
  'comments',
  'media',
  'story_run_comments',
  'ai_answers',
] as const;

/**
 * Deletes a story: it is only marked deleted, and its AI drafts go with it. The comments the
 * reviewer validated stay.
 */
export async function deleteStory(id: string) {
  const tx = (await db()).transaction(STORY_STORES, 'readwrite');
  await dropStory(tx, id);
  await tx.done;
  changed();
}

/** Deletes an avatar the same way: marked deleted, with its stories and their AI drafts. */
export async function deleteAvatar(id: string) {
  const tx = (await db()).transaction(STORY_STORES, 'readwrite');
  const avatar = await tx.objectStore('avatars').get(id);
  if (avatar && !avatar.deleted_at)
    await tx.objectStore('avatars').put({ ...avatar, deleted_at: now() });
  for (const story of await tx.objectStore('stories').index('avatar_id').getAllKeys(id))
    await dropStory(tx, story);
  await tx.done;
  changed();
}

async function dropStory(tx: AnyTx, id: string) {
  const story = await tx.objectStore('stories').get(id);
  if (!story) return;
  if (!story.deleted_at) await tx.objectStore('stories').put({ ...story, deleted_at: now() });
  const steps = tx.objectStore('story_run_steps').index('story_run_id');
  const comments = tx.objectStore('comments');
  for (const run of await tx.objectStore('story_runs').index('story_id').getAll(id)) {
    await tx.objectStore('story_runs').put(stopped(run));
    for (const step of await steps.getAllKeys(run.id))
      for (const c of await comments.index('story_run_step_id').getAll(step)) {
        if (!isAiDraft(c)) continue;
        // With the answers written under it, as deleteComment does.
        for (const a of await comments.index('session_id').getAll(c.session_id))
          if (a.parent_comment_id === c.id) await dropComment(tx, a.id);
        await dropComment(tx, c.id);
      }
  }
}

// Chat (UC-178, UC-195, UC-196)

/** An AI answer with the comments it wrote, validated or not, oldest first. */
export interface AiAnswerView extends AiAnswer {
  comments: CommentView[];
}
/** A chat message with its answers, oldest first. */
export interface ChatMessageView extends ChatMessage {
  answers: AiAnswerView[];
}

/** The chat of a session, in time order: each message with its answers and their comments. */
export async function listChat(sessionId: string): Promise<ChatMessageView[]> {
  const d = await db();
  const messages = (await d.getAllFromIndex('chat_messages', 'session_id', sessionId)).sort(
    byCreated,
  );
  const all = await d.getAllFromIndex('comments', 'session_id', sessionId);
  const comments = all.filter((c) => c.ai_answer_id && !c.parent_comment_id).sort(byTime);
  const out: ChatMessageView[] = [];
  for (const m of messages) {
    const answers = (await d.getAllFromIndex('ai_answers', 'chat_message_id', m.id)).sort(
      byCreated,
    );
    const views: AiAnswerView[] = [];
    for (const a of answers) {
      const mine = comments.filter((c) => c.ai_answer_id === a.id);
      views.push({ ...a, comments: await Promise.all(mine.map((c) => view(d, c, all))) });
    }
    out.push({ ...m, answers: views });
  }
  return out;
}

/**
 * The AI drafts of a session, oldest first: the Comments tab's Drafts group. Apart from
 * listComments, which sending, the export and the counts read.
 */
export async function listDrafts(sessionId: string): Promise<CommentView[]> {
  const d = await db();
  const all = await d.getAllFromIndex('comments', 'session_id', sessionId);
  return Promise.all(all.filter(isAiDraft).sort(byTime).map((c) => view(d, c, all)));
}

/** UC-244: an AI draft becomes a comment like the reviewer's: validated, with the next number. */
export async function validateComment(id: string) {
  const tx = (await db()).transaction('comments', 'readwrite');
  const c = await tx.store.get(id);
  if (!c) throw new Error(i18n.t('errors.commentGone'));
  if (!isAiDraft(c)) throw new Error(i18n.t('errors.notADraft'));
  const all = await tx.store.index('session_id').getAll(c.session_id);
  const next: Comment = {
    ...c,
    validated_at: now(),
    sequence_number: Math.max(0, ...all.map((o) => o.sequence_number ?? 0)) + 1,
  };
  await tx.store.put(next);
  await tx.done;
  changed();
  return next;
}

export async function addChatMessage(data: Omit<ChatMessage, 'id' | 'created_at'>) {
  const message: ChatMessage = { ...data, id: crypto.randomUUID(), created_at: now() };
  await (await db()).add('chat_messages', message);
  changed();
  return message;
}

/** An answer on its way (pending): the chat shows it at once. */
export async function addAiAnswer(
  data: Pick<AiAnswer, 'chat_message_id' | 'comment_id' | 'agent' | 'offered_agents'>,
) {
  const answer: AiAnswer = {
    ...data,
    id: crypto.randomUUID(),
    status: AI_ANSWER_STATUS.pending,
    created_at: now(),
  };
  await (await db()).add('ai_answers', answer);
  changed();
  return answer;
}

/** The answer came, or failed: its status, and the main AI's text or offered agents. */
export async function setAiAnswer(
  id: string,
  patch: Partial<Pick<AiAnswer, 'status' | 'text' | 'offered_agents' | 'seen_at'>>,
) {
  const tx = (await db()).transaction('ai_answers', 'readwrite');
  const a = await tx.store.get(id);
  if (a) await tx.store.put({ ...a, ...patch });
  await tx.done;
  if (a) changed();
}

/** What the session already says about a page, drafts included: an agent never says it twice. */
export async function listTexts(sessionId: string, pageUrl: string) {
  const all = await (await db()).getAllFromIndex('comments', 'session_id', sessionId);
  return all
    .filter((c) => c.page_url === pageUrl && !c.parent_comment_id && c.content.text)
    .sort(byTime)
    .slice(-200)
    .map((c) => c.content.text.slice(0, 1000));
}

/** The background just started: a check it was running before is lost, and can be run again. */
export async function failPendingAnswers() {
  const tx = (await db()).transaction('ai_answers', 'readwrite');
  let lost = 0;
  for (const a of await tx.store.getAll())
    if (a.status === AI_ANSWER_STATUS.pending) {
      await tx.store.put({ ...a, status: AI_ANSWER_STATUS.failed });
      lost++;
    }
  await tx.done;
  if (lost) changed();
}
