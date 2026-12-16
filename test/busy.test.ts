import { test } from 'node:test';
import assert from 'node:assert/strict';
import { busyKey, mayEnd, ofTab } from '../src/lib/busy.ts';

test('MAS-263: Done ends the session only when the open box says it holds nothing', () => {
  assert.equal(mayEnd(false), true);
  assert.equal(mayEnd(true), false);
  assert.equal(mayEnd(undefined), false); // no answer: the box is gone or broken
});

test('MAS-263: each source has its own mark, and a tab closing clears only its own', () => {
  const capture = busyKey('capture', 12, 3);
  const card = busyKey('card', 12, 3);
  const panel = busyKey('panel', undefined, 3);
  assert.equal(new Set([capture, card, panel]).size, 3);
  assert.ok(ofTab(capture, 12) && ofTab(card, 12));
  assert.ok(!ofTab(panel, 12));
  assert.ok(!ofTab(busyKey('capture', 123, 3), 12)); // tab 123 isn't tab 12
});
