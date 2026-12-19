import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SESSION_STATUS, type SessionView } from '../src/lib/db.ts';
import { badgeText, reviewState, type Counts } from '../src/lib/reviewState.ts';

const session = (id: string, status: number, ended_at?: string) =>
  ({ id, status, created_at: '2026-12-13T10:00:00Z', ended_at }) as unknown as SessionView;

test('the session in progress wins, with its comment count', () => {
  const s = reviewState(
    [session('b', SESSION_STATUS.ended), session('a', SESSION_STATUS.in_progress)],
    new Map([['a', { total: 3, sent: 0 }]]) as Counts,
  );
  assert.equal(s.kind, 'active');
  assert.equal(badgeText(s), '3');
});

test('a session in progress with no comment shows 0', () => {
  assert.equal(badgeText(reviewState([session('a', SESSION_STATUS.in_progress)], new Map())), '0');
});

test('paused or ended sessions show no badge: the popup offers Start', () => {
  const counts = new Map([
    ['a', { total: 3, sent: 0 }],
    ['b', { total: 2, sent: 0 }],
  ]) as Counts;
  const s = reviewState(
    [
      session('b', SESSION_STATUS.paused),
      session('a', SESSION_STATUS.ended, '2026-12-13T11:00:00Z'),
    ],
    counts,
  );
  assert.deepEqual([s.kind, badgeText(s)], ['none', '']);
});

test('all sent, or nothing: no badge', () => {
  const sent = new Map([['b', { total: 2, sent: 2 }]]) as Counts;
  assert.equal(reviewState([session('b', SESSION_STATUS.ended)], sent).kind, 'none');
  assert.equal(badgeText(reviewState([], new Map())), '');
});
