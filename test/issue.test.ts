import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { FeedbackItem } from '../src/lib/db.ts';
import { generatedTitle, titleOf, toSend } from '../src/features/feedback/issue.ts';

test('generated title follows the template, shortened', () => {
  const c = { description: '  Price is wrong\nOn mobile', page_title: 'Checkout' };
  assert.equal(generatedTitle(c), 'Checkout · Price is wrong');
  assert.equal(generatedTitle({ description: 'Logo is blurry' }), 'Logo is blurry');
  assert.equal(generatedTitle(c, '[first line] ([page title])'), 'Price is wrong (Checkout)');
  assert.equal(generatedTitle(c, 'Review: [first line]'), 'Review: Price is wrong');
  assert.equal(generatedTitle({ description: 'x'.repeat(100) }).length, 80);
  assert.equal(generatedTitle({ description: '   ' }), 'Untitled comment');
  assert.equal(titleOf({ title: ' ', description: 'Fallback' }), 'Fallback');
  assert.equal(titleOf({ title: 'Mine', description: 'Fallback' }), 'Mine');
});

test('only included drafts and failed items are sent', () => {
  const item = (id: string, s: FeedbackItem['submission_status'], excluded?: boolean) =>
    ({ id, submission_status: s, excluded }) as FeedbackItem;
  const ids = toSend([
    item('draft', 'draft'),
    item('later', 'draft', true),
    item('failed', 'failed'),
    item('sent', 'submitted'),
    item('unsure', 'unknown'),
    item('busy', 'submitting'),
  ]).map((i) => i.id);
  assert.deepEqual(ids, ['draft', 'failed']);
});
