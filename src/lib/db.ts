// Local review storage (MAS-72). Lives in extension origin: only the side panel opens it;
// the content script talks to the side panel through messages.
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';

export type SessionStatus = 'active' | 'paused' | 'completed';
export type SubmissionStatus = 'draft' | 'submitting' | 'submitted' | 'failed' | 'unknown';

export interface ReviewSession {
  id: string;
  name?: string;
  status: SessionStatus;
  /** Its own copy of the reviewer's configuration, made at the start (UC-124). */
  configuration_id: string;
  created_at: string;
  updated_at: string;
  completed_at?: string;
}

export interface FeedbackItem {
  id: string; // UUID v4, reused as the Linear issue id so a retry can never create a twin
  session_id: string;
  sequence_number: number;
  title?: string;
  description: string;
  page_url: string;
  page_title?: string;
  viewport_width: number;
  viewport_height: number;
  element_selector?: string;
  element_tag?: string;
  element_text?: string;
  element_html?: string;
  element_x?: number;
  element_y?: number;
  element_width?: number;
  element_height?: number;
  browser_name?: string;
  operating_system?: string;
  /** Left out of the next send; stays in the session for later. */
  excluded?: boolean;
  submission_status: SubmissionStatus;
  linear_issue_id?: string;
  linear_issue_identifier?: string;
  linear_issue_url?: string;
  last_submission_error?: string;
  created_at: string;
  updated_at: string;
  submitted_at?: string;
}

export interface Screenshot {
  id: string;
  feedback_item_id: string;
  image_blob: Blob;
  mime_type: string;
  width: number;
  height: number;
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

/** Pinpoint has one board for now. */
export const BOARD_ID = 'linear';

interface PinpointDB extends DBSchema {
  boards: { key: string; value: Board };
  configurations: { key: string; value: Configuration; indexes: { board_id: string } };
  configuration_settings: {
    key: string;
    value: ConfigurationSetting;
    indexes: { configuration_id: string };
  };
  review_sessions: { key: string; value: ReviewSession };
  feedback_items: { key: string; value: FeedbackItem; indexes: { session_id: string } };
  screenshots: { key: string; value: Screenshot; indexes: { feedback_item_id: string } };
}

export type NewFeedback = Omit<
  FeedbackItem,
  'id' | 'sequence_number' | 'submission_status' | 'created_at' | 'updated_at'
>;
export type NewScreenshot = Pick<Screenshot, 'image_blob' | 'mime_type' | 'width' | 'height'>;

const now = () => new Date().toISOString();

let dbPromise: Promise<IDBPDatabase<PinpointDB>> | undefined;
function db() {
  dbPromise ??= openDB<PinpointDB>('pinpoint', 2, {
    upgrade(d, old) {
      if (old < 1) createV1(d);
      if (old < 2) {
        d.createObjectStore('boards', { keyPath: 'id' });
        d.createObjectStore('configurations', { keyPath: 'id' }).createIndex(
          'board_id',
          'board_id',
        );
        d.createObjectStore('configuration_settings', { keyPath: 'id' }).createIndex(
          'configuration_id',
          'configuration_id',
        );
      }
    },
  }).then(async (d) => (await migrate(d), d));
  return dbPromise;
}

function createV1(d: IDBPDatabase<PinpointDB>) {
  d.createObjectStore('review_sessions', { keyPath: 'id' });
  d.createObjectStore('feedback_items', { keyPath: 'id' }).createIndex('session_id', 'session_id');
  d.createObjectStore('screenshots', { keyPath: 'id' }).createIndex(
    'feedback_item_id',
    'feedback_item_id',
    { unique: true }, // at most one screenshot per feedback item
  );
}

/** Settings and tokens kept before MAS-211, in chrome.storage.local. */
interface OldSettings {
  linear_auth?: { access_token: string; refresh_token: string; expires_at: number };
  default_linear_team_id?: string;
  default_linear_project_id?: string;
  default_linear_priority?: number;
  default_linear_label_ids?: string[];
  issue_filters?: { field: string; value: string }[];
  title_template?: string;
}
const OLD_KEYS = [
  'linear_auth',
  'default_linear_team_id',
  'default_linear_project_id',
  'default_linear_priority',
  'default_linear_label_ids',
  'issue_filters',
  'title_template',
];

/**
 * Brings data from before MAS-211 to the configuration tables: the board and its default
 * configuration, the old settings keys, and the team and project each session held.
 */
async function migrate(d: IDBPDatabase<PinpointDB>) {
  const storage = typeof browser === 'undefined' ? undefined : browser.storage?.local;
  const old = ((await storage?.get(OLD_KEYS as (keyof OldSettings)[])) ?? {}) as OldSettings;
  const tx = d.transaction(
    ['boards', 'configurations', 'configuration_settings', 'review_sessions'],
    'readwrite',
  );
  const boards = tx.objectStore('boards');
  if (!(await boards.get(BOARD_ID))) await boards.put({ id: BOARD_ID, name: 'Linear' });
  if (old.linear_auth)
    await boards.put({
      id: BOARD_ID,
      name: 'Linear',
      connected_at: now(),
      access_token: old.linear_auth.access_token,
      refresh_token: old.linear_auth.refresh_token,
      token_expires_at: new Date(old.linear_auth.expires_at).toISOString(),
    });
  const configs = tx.objectStore('configurations');
  const settings = tx.objectStore('configuration_settings');
  let base = (await configs.index('board_id').getAll(BOARD_ID)).find((c) => !c.base_id);
  if (!base) {
    base = { id: crypto.randomUUID(), board_id: BOARD_ID };
    await configs.put(base);
  }
  const add = (
    configuration_id: string,
    type: SettingType,
    field: string | undefined,
    value: string | number,
  ) => settings.put({ id: crypto.randomUUID(), configuration_id, type, field, value });
  const v = SETTING.issue_value;
  if (old.default_linear_team_id) await add(base.id, v, 'team', old.default_linear_team_id);
  if (old.default_linear_project_id)
    await add(base.id, v, 'project', old.default_linear_project_id);
  if (old.default_linear_priority) await add(base.id, v, 'priority', old.default_linear_priority);
  for (const l of old.default_linear_label_ids ?? []) await add(base.id, v, 'label', l);
  for (const f of old.issue_filters ?? [])
    await add(
      base.id,
      SETTING.issue_filter,
      f.field,
      f.field === 'priority' ? Number(f.value) : f.value,
    );
  if (old.title_template) await add(base.id, SETTING.title_template, undefined, old.title_template);

  const sessions = tx.objectStore('review_sessions');
  for (const s of await sessions.getAll()) {
    if (s.configuration_id) continue;
    const legacy = s as ReviewSession & { linear_team_id?: string; linear_project_id?: string };
    const config = { id: crypto.randomUUID(), board_id: BOARD_ID, base_id: base.id };
    await configs.put(config);
    if (legacy.linear_team_id) await add(config.id, v, 'team', legacy.linear_team_id);
    if (legacy.linear_project_id) await add(config.id, v, 'project', legacy.linear_project_id);
    const rest = { ...legacy, configuration_id: config.id };
    delete rest.linear_team_id;
    delete rest.linear_project_id;
    await sessions.put(rest);
  }
  await tx.done;
  if (Object.keys(old).length) await storage?.remove(OLD_KEYS);
}

// ponytail: change notification is a BroadcastChannel plus local listeners, enough for
// side panels in several windows; no store library.
const listeners = new Set<() => void>();
const channel =
  typeof BroadcastChannel === 'undefined' ? undefined : new BroadcastChannel('pinpoint-db');
channel?.addEventListener('message', () => listeners.forEach((l) => l()));
// Node (tests) would otherwise stay alive on the open channel.
(channel as { unref?: () => void } | undefined)?.unref?.();
function changed() {
  listeners.forEach((l) => l());
  channel?.postMessage('changed');
}
export function onChange(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

// Sessions

export async function listSessions() {
  const all = await (await db()).getAll('review_sessions');
  return all.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
}

export async function getSession(id: string) {
  return (await db()).get('review_sessions', id);
}

/** Starts a session with its own copy of the reviewer's configuration. */
export async function createSession(s: Pick<ReviewSession, 'name'>) {
  const t = now();
  const configuration_id = await copyConfiguration(await defaultConfigurationId());
  const session: ReviewSession = {
    ...s,
    configuration_id,
    id: crypto.randomUUID(),
    status: 'active',
    created_at: t,
    updated_at: t,
  };
  await activate(session);
  return session;
}

/** Saves the session as active and pauses any other active one: one review mode at a time. */
async function activate(session: ReviewSession) {
  const tx = (await db()).transaction('review_sessions', 'readwrite');
  for (const other of await tx.store.getAll()) {
    if (other.status === 'active' && other.id !== session.id) {
      await tx.store.put({ ...other, status: 'paused', updated_at: now() });
    }
  }
  await tx.store.put(session);
  await tx.done;
  changed();
}

export async function setSessionStatus(id: string, status: SessionStatus) {
  const session = await getSession(id);
  if (!session) return;
  const next: ReviewSession = {
    ...session,
    status,
    updated_at: now(),
    completed_at: status === 'completed' ? now() : undefined,
  };
  if (status === 'active') return activate(next);
  await (await db()).put('review_sessions', next);
  changed();
}

export async function renameSession(id: string, name: string) {
  const session = await getSession(id);
  if (!session) return;
  await (
    await db()
  ).put('review_sessions', { ...session, name: name || undefined, updated_at: now() });
  changed();
}

/** Deletes a session with its feedback and screenshots. Never touches Linear. */
export async function deleteSession(id: string) {
  const tx = (await db()).transaction(
    ['review_sessions', 'feedback_items', 'screenshots'],
    'readwrite',
  );
  const shots = tx.objectStore('screenshots').index('feedback_item_id');
  for (const item of await tx.objectStore('feedback_items').index('session_id').getAll(id)) {
    const shotKey = await shots.getKey(item.id);
    if (shotKey) await tx.objectStore('screenshots').delete(shotKey);
    await tx.objectStore('feedback_items').delete(item.id);
  }
  const session = await tx.objectStore('review_sessions').get(id);
  await tx.objectStore('review_sessions').delete(id);
  await tx.done;
  if (session) await deleteConfiguration(session.configuration_id);
  changed();
}

// Feedback

/** Feedback of a session in chronological order. */
export async function listFeedback(sessionId: string) {
  const items = await (await db()).getAllFromIndex('feedback_items', 'session_id', sessionId);
  return items.sort((a, b) => a.sequence_number - b.sequence_number);
}

/** Saves a feedback item and its screenshot in one transaction: both or neither. */
export async function addFeedback(data: NewFeedback, screenshot?: NewScreenshot) {
  const tx = (await db()).transaction(
    ['review_sessions', 'feedback_items', 'screenshots'],
    'readwrite',
  );
  const existing = await tx
    .objectStore('feedback_items')
    .index('session_id')
    .getAll(data.session_id);
  const t = now();
  const item: FeedbackItem = {
    ...data,
    id: crypto.randomUUID(),
    sequence_number: Math.max(0, ...existing.map((i) => i.sequence_number)) + 1,
    submission_status: 'draft',
    created_at: t,
    updated_at: t,
  };
  await tx.objectStore('feedback_items').add(item);
  if (screenshot) {
    await tx
      .objectStore('screenshots')
      .add({ ...screenshot, id: crypto.randomUUID(), feedback_item_id: item.id, created_at: t });
  }
  const session = await tx.objectStore('review_sessions').get(data.session_id);
  if (session) await tx.objectStore('review_sessions').put({ ...session, updated_at: t });
  await tx.done;
  changed();
  return item;
}

export async function updateFeedback(id: string, patch: Partial<FeedbackItem>) {
  const tx = (await db()).transaction('feedback_items', 'readwrite');
  const item = await tx.store.get(id);
  if (!item) throw new Error(`Feedback ${id} no longer exists`);
  const next = { ...item, ...patch, id, updated_at: now() };
  await tx.store.put(next);
  await tx.done;
  changed();
  return next;
}

export async function deleteFeedback(id: string) {
  const tx = (await db()).transaction(['feedback_items', 'screenshots'], 'readwrite');
  const shotKey = await tx.objectStore('screenshots').index('feedback_item_id').getKey(id);
  if (shotKey) await tx.objectStore('screenshots').delete(shotKey);
  await tx.objectStore('feedback_items').delete(id);
  await tx.done;
  changed();
}

export async function getScreenshot(feedbackItemId: string) {
  return (await db()).getFromIndex('screenshots', 'feedback_item_id', feedbackItemId);
}

/** Per session: how many comments it holds and how many reached Linear. */
export async function feedbackCounts() {
  const counts = new Map<string, { total: number; submitted: number }>();
  for (const item of await (await db()).getAll('feedback_items')) {
    const c = counts.get(item.session_id) ?? { total: 0, submitted: 0 };
    c.total++;
    if (item.submission_status === 'submitted') c.submitted++;
    counts.set(item.session_id, c);
  }
  return counts;
}

/**
 * Items left in "submitting" were interrupted (panel closed, browser crashed) after the create
 * request may have been sent. They become "unknown" so nobody retries them blindly (MAS-65).
 */
export async function markInterruptedSubmissions() {
  const tx = (await db()).transaction('feedback_items', 'readwrite');
  let count = 0;
  for (const item of await tx.store.getAll()) {
    if (item.submission_status === 'submitting') {
      count++;
      await tx.store.put({
        ...item,
        submission_status: 'unknown',
        last_submission_error:
          'Submission was interrupted. The panel closed while sending. Check Linear before sending again.',
        updated_at: now(),
      });
    }
  }
  await tx.done;
  if (count) changed();
  return count;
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

// Configurations

/** The reviewer's own configuration: the one without a base. */
export async function defaultConfigurationId() {
  const d = await db();
  const all = await d.getAllFromIndex('configurations', 'board_id', BOARD_ID);
  return all.find((c) => !c.base_id)!.id; // made by migrate()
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

async function copyConfiguration(baseId: string) {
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

/** A configuration's settings, read as what the code uses. */
export function readConfiguration(rows: ConfigurationSetting[] = []) {
  const values = rows.filter((r) => r.type === SETTING.issue_value);
  const one = (f: string) => values.find((r) => r.field === f)?.value;
  return {
    teamId: one('team') as string | undefined,
    projectId: one('project') as string | undefined,
    priority: one('priority') as number | undefined,
    labelIds: values.filter((r) => r.field === 'label').map((r) => r.value as string),
    titleTemplate: rows.find((r) => r.type === SETTING.title_template)?.value as string | undefined,
  };
}
