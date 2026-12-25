import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ago, shortDate } from '../src/lib/time.ts';

// Local times: the steps after a day follow the calendar, wherever the test runs.
const at = (s: string) => new Date(s).toISOString();

test('relative times', () => {
  const now = Date.parse('2026-12-06T12:00');
  assert.equal(ago(at('2026-12-06T11:59:01'), now), 'just now');
  assert.equal(ago(at('2026-12-06T11:59:00'), now), '1 min ago');
  assert.equal(ago(at('2026-12-06T11:31'), now), '29 min ago');
  assert.equal(ago(at('2026-12-06T11:00:01'), now), '59 min ago');
  assert.equal(ago(at('2026-12-06T11:00'), now), '1 h ago');
  assert.equal(ago(at('2026-12-05T12:00:01'), now), '23 h ago');
  // From 24 hours, by calendar day.
  assert.equal(ago(at('2026-12-05T12:00'), now), 'yesterday');
  assert.equal(ago(at('2026-12-05T00:00'), now), 'yesterday');
  assert.equal(ago(at('2026-12-04T23:59'), now), '2 days ago');
  assert.equal(ago(at('2026-11-30T00:00'), now), '6 days ago');
  assert.equal(ago(at('2026-11-29T23:59'), now), 'Nov 29');
  assert.equal(ago(at('2026-09-12T10:00'), now), 'Sep 12');
  assert.equal(ago(at('2025-09-12T10:00'), now), 'Sep 12, 2025');
});

test('a comment from 23:00 read at 01:00 is 2 h old, not yesterday', () => {
  assert.equal(ago(at('2026-12-05T23:00'), Date.parse('2026-12-06T01:00')), '2 h ago');
});

test('dates in French', () => {
  const now = Date.parse('2026-12-06T12:00');
  assert.equal(ago(at('2026-09-12T10:00'), now, 'fr'), '12 sept.');
  assert.equal(ago(at('2025-09-12T10:00'), now, 'fr'), '12 sept. 2025');
  assert.equal(shortDate(new Date('2026-12-31T00:00'), new Date(now)), 'Dec 31');
  assert.equal(shortDate(new Date('2027-12-31T00:00'), new Date(now)), 'Dec 31, 2027');
});
