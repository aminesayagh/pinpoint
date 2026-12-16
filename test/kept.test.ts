import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createKept, type Kept } from '../src/features/linear/kept.ts';

function setup() {
  let stored: Kept = { values: {} };
  let connection: string | undefined = 'c1';
  let asked = 0;
  const { kept, forget } = createKept(
    { get: async () => stored, set: async (k) => void (stored = k) },
    async () => connection,
  );
  const teams = () => kept('teams', async () => (asked++, ['Design']));
  return { teams, forget, asked: () => asked, connect: (c?: string) => (connection = c) };
}

test('a Linear list is asked once, then read from what is kept', async () => {
  const s = setup();
  assert.deepEqual(await s.teams(), ['Design']);
  assert.deepEqual(await s.teams(), ['Design']);
  assert.equal(s.asked(), 1);
});

test('two readers at once ask Linear once', async () => {
  const s = setup();
  await Promise.all([s.teams(), s.teams()]);
  assert.equal(s.asked(), 1);
});

test('Refresh from Linear forgets it: asked again', async () => {
  const s = setup();
  await s.teams();
  await s.forget();
  await s.teams();
  assert.equal(s.asked(), 2);
});

test('disconnecting or connecting again counts what was kept for nothing', async () => {
  const s = setup();
  await s.teams();
  s.connect('c2');
  await s.teams();
  assert.equal(s.asked(), 2);
});
