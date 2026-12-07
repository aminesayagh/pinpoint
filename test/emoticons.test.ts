import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emoticonAt } from '../src/features/feedback/emoticons.ts';

test('a typed emoticon becomes its emoji; one ending with a letter waits for a space', () => {
  assert.deepEqual(emoticonAt('nice :)', 7), { text: 'nice 🙂', caret: 7 });
  assert.equal(emoticonAt('nice :D', 7), undefined, 'could be the start of a word');
  assert.deepEqual(emoticonAt('nice :D ', 8), { text: 'nice 😄 ', caret: 8 });
  assert.equal(emoticonAt('see http:/', 10), undefined, 'only on its own');
  assert.equal(emoticonAt('a:)', 3), undefined);
  assert.deepEqual(emoticonAt(':) here', 2), { text: '🙂 here', caret: 2 });
});

test('"<3" waits for a space: "<3s" stays as typed', () => {
  assert.equal(emoticonAt('loads in <3', 11), undefined);
  assert.equal(emoticonAt('love it <3 ', 11)?.text, 'love it ❤️ ');
});
