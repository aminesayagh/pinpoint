import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ago } from '../src/lib/time.ts';

test('relative times', () => {
  const now = Date.parse('2026-12-06T12:00:00Z');
  assert.equal(ago('2026-12-03T11:00:00Z', now), '3 days ago');
  assert.equal(ago('2026-12-06T11:31:00Z', now), '29 minutes ago');
  assert.equal(ago('2026-12-06T11:59:30Z', now), 'just now');
});
