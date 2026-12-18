// MAS-225: a reload with the same data hands back the same objects.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keep } from '../src/lib/keep.ts';

test('the same data keeps its objects; a change renews only its path', () => {
  const prev = {
    a: [
      { id: 1, t: 'x' },
      { id: 2, t: 'y' },
    ],
    b: { c: 1 },
  };
  assert.equal(keep(prev, structuredClone(prev)), prev);

  const next = structuredClone(prev);
  next.a[1]!.t = 'z';
  const out = keep(prev, next);
  assert.notEqual(out, prev);
  assert.equal(out.a[0], prev.a[0], 'the unchanged row keeps its object');
  assert.notEqual(out.a[1], prev.a[1]);
  assert.equal(out.b, prev.b);
  assert.deepEqual(out, next);

  assert.deepEqual(keep([1, 2], [1]), [1], 'a shorter list is new');
  assert.deepEqual(keep({ a: 1 }, { a: 1, b: undefined }), { a: 1, b: undefined });
  const blob = new Blob(['a']);
  assert.equal(keep({ f: new Blob(['a']) }, { f: blob }).f, blob, 'a file: new each time');
});
