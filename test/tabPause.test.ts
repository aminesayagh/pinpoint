import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tabChange } from '../src/features/sessions/tabPause.ts';

test('leaving the tab pauses the session; coming back resumes it', () => {
  const w = { session: 's', tab: 1, held: false };
  assert.equal(tabChange(w, 2, 's'), 'pause');
  assert.equal(tabChange({ ...w, held: true }, 1, undefined), 'resume');
  assert.equal(tabChange({ ...w, held: true }, 3, undefined), undefined, 'still away');
});

test('a pause the reviewer chose, or another session, is left alone', () => {
  const w = { session: 's', tab: 1, held: false };
  assert.equal(tabChange(w, 1, undefined), undefined, 'paused by the reviewer, back on its tab');
  assert.equal(tabChange(w, 2, undefined), undefined, 'already paused');
  assert.equal(tabChange(w, 2, 'other'), undefined);
  assert.equal(tabChange(undefined, 2, 's'), undefined);
});
