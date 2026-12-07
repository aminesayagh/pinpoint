import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readConsoleEntry } from '../src/lib/messages.ts';

test('a console entry from the page is checked; anything odd is dropped', () => {
  const ok = { level: 'error', message: 'boom', page_url: 'https://shop.test/a' };
  assert.deepEqual(readConsoleEntry(JSON.stringify(ok)), ok);
  for (const bad of [
    { ...ok, level: 'fatal' },
    { ...ok, message: 5 },
    { ...ok, page_url: 'javascript:alert(1)' },
    { level: 'log' },
  ])
    assert.equal(readConsoleEntry(JSON.stringify(bad)), undefined, JSON.stringify(bad));
  assert.equal(readConsoleEntry({ level: 'log' }), undefined, 'only text crosses');
  assert.equal(readConsoleEntry('not json'), undefined);
  const long = readConsoleEntry(JSON.stringify({ ...ok, message: 'x'.repeat(5000) }));
  assert.equal(long?.message.length, 2000, 'cut to what is kept');
});
