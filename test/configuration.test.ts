import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openDB } from 'idb';

// Data from before MAS-211: settings in chrome.storage, a team and project on the session.
const store: Record<string, unknown> = {
  linear_auth: { access_token: 'a', refresh_token: 'r', expires_at: 0 },
  default_linear_team_id: 'T1',
  default_linear_priority: 3,
  default_linear_label_ids: ['L1'],
  title_template: '[first line]',
  allowed_sites: ['http://localhost/*'],
};
(globalThis as Record<string, unknown>).browser = {
  storage: {
    local: {
      get: async (keys: string[]) =>
        Object.fromEntries(keys.filter((k) => k in store).map((k) => [k, store[k]])),
      remove: async (keys: string[]) => keys.forEach((k) => delete store[k]),
    },
  },
};
const v1 = await openDB('pinpoint', 1, {
  upgrade(d) {
    d.createObjectStore('review_sessions', { keyPath: 'id' });
    d.createObjectStore('feedback_items', { keyPath: 'id' }).createIndex(
      'session_id',
      'session_id',
    );
    d.createObjectStore('screenshots', { keyPath: 'id' }).createIndex(
      'feedback_item_id',
      'feedback_item_id',
      { unique: true },
    );
  },
});
await v1.put('review_sessions', {
  id: 's1',
  status: 'paused',
  linear_team_id: 'T0',
  linear_project_id: 'P0',
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
});
v1.close();

const db = await import('../src/lib/db.ts');
const config = async (id?: string) =>
  db.readConfiguration(
    await db.listConfigurationSettings(id ?? (await db.defaultConfigurationId())),
  );

test('old settings and sessions move to the configuration tables', async () => {
  assert.equal((await db.getBoard())?.refresh_token, 'r');
  assert.deepEqual(await config(), {
    teamId: 'T1',
    projectId: undefined,
    priority: 3,
    labelIds: ['L1'],
    titleTemplate: '[first line]',
  });
  const s = (await db.getSession('s1'))!;
  assert.equal((await config(s.configuration_id)).teamId, 'T0');
  assert.equal((await config(s.configuration_id)).projectId, 'P0');
  assert.equal('linear_team_id' in s, false);
  // Old keys are gone; the browser preferences stay.
  assert.deepEqual(Object.keys(store), ['allowed_sites']);
});

test('a session gets its own copy; changing it leaves the reviewer’s configuration as it is', async () => {
  const s = await db.createSession({ name: 'Copy' });
  assert.equal((await config(s.configuration_id)).teamId, 'T1');
  await db.updateConfigurationSettings(s.configuration_id, (rows) => [
    ...rows.filter((r) => r.field !== 'team'),
    { type: db.SETTING.issue_value, field: 'team', value: 'T2' },
  ]);
  assert.equal((await config(s.configuration_id)).teamId, 'T2');
  assert.equal((await config()).teamId, 'T1');
  await db.deleteSession(s.id);
  assert.deepEqual(await db.listConfigurationSettings(s.configuration_id), []);
});
