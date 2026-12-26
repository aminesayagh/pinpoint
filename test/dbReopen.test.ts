import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { forceCloseDatabase } from 'fake-indexeddb';
import { deleteDB, openDB, unwrap } from 'idb';
import { createSession, db, listSessions } from '../src/lib/db.ts';

// A failure was kept until Chrome stopped the background: every later use of the data failed too.
test('a failed opening of the database is not kept: the next use opens it again', async () => {
  (await openDB('pinpoint', 99)).close(); // a newer version there: opening ours fails
  await assert.rejects(listSessions(), { name: 'VersionError' });
  await deleteDB('pinpoint');
  await createSession({});
  assert.equal((await listSessions()).length, 1);
});

test('a connection the browser closed is opened again', async () => {
  forceCloseDatabase(unwrap(await db()) as never); // its own type is wrong
  await new Promise((r) => setTimeout(r, 20)); // the closing is told a moment later
  assert.equal((await listSessions()).length, 1);
});
