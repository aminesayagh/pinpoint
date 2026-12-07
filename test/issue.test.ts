import assert from 'node:assert/strict';
import { test } from 'node:test';
import { generatedTitle, linkify, titleOf, toSend } from '../src/features/feedback/issue.ts';

test('generated title follows the template, shortened', () => {
  assert.equal(
    generatedTitle('  Price is wrong\nOn mobile', 'Checkout'),
    'Checkout · Price is wrong',
  );
  assert.equal(generatedTitle('Logo is blurry'), 'Logo is blurry');
  assert.equal(
    generatedTitle('Price is wrong', 'Checkout', '[first line] ([page title])'),
    'Price is wrong (Checkout)',
  );
  assert.equal(
    generatedTitle('Price is wrong', 'Checkout', 'Review: [first line]'),
    'Review: Price is wrong',
  );
  assert.equal(generatedTitle('x'.repeat(100)).length, 80);
  assert.equal(generatedTitle('   '), 'Untitled comment');
  const c = { content: { text: 'Fallback' }, metadata: { viewport_width: 1, viewport_height: 1 } };
  assert.equal(titleOf(c), 'Fallback');
  assert.equal(titleOf({ ...c, issue: { title: 'Sent title' } }), 'Sent title');
});

test('only drafts are sent', () => {
  const ids = toSend([
    { id: 'draft', status: 'draft' as const },
    { id: 'sent', status: 'sent' as const },
    { id: 'unsure', status: 'unconfirmed' as const },
  ]).map((c) => c.id);
  assert.deepEqual(ids, ['draft']);
});

test('links written without https become links in the issue', () => {
  assert.equal(
    linkify('See acme.test/help or www.acme.test, not file.ts'),
    'See [acme.test/help](https://acme.test/help) or [www.acme.test](https://www.acme.test), not file.ts',
  );
  assert.equal(linkify('https://acme.test/a stays'), 'https://acme.test/a stays');
  assert.equal(linkify('mail sara@acme.test/x'), 'mail sara@acme.test/x');
});

test('links: punctuation after them, a parenthesis before them, and code', () => {
  assert.equal(
    linkify('See acme.test/help. (acme.test/faq)'),
    'See [acme.test/help](https://acme.test/help). ([acme.test/faq](https://acme.test/faq))',
  );
  assert.equal(linkify('Run `open acme.test/help` now'), 'Run `open acme.test/help` now');
  assert.equal(linkify('```\nacme.test/help\n```'), '```\nacme.test/help\n```');
});

test('links already written in Markdown, and other code fences, are left alone', () => {
  for (const t of [
    'See [docs](acme.test/help)',
    'See [acme.test/help](https://acme.test/help)',
    '~~~\nacme.test/help\n~~~',
    '```\nacme.test/help',
  ])
    assert.equal(linkify(t), t);
});
