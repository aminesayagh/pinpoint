/**
 * MAS-225: `next`, with every part equal to `prev` replaced by `prev`'s own copy: a reload that
 * brings the same data hands back the same objects, so React redraws nothing; one comment
 * changed, only its row gets a new object. Plain objects and arrays are compared by content; any
 * other value (a Blob, a Date) only by identity, so it always counts as new.
 */
export function keep<T>(prev: unknown, next: T): T {
  if (Object.is(prev, next)) return next;
  const plain = (v: unknown): v is Record<string, unknown> =>
    !!v &&
    typeof v === 'object' &&
    (Array.isArray(v) || Object.getPrototypeOf(v) === Object.prototype);
  if (!plain(prev) || !plain(next) || Array.isArray(prev) !== Array.isArray(next)) return next;
  const keys = Object.keys(next);
  let same = keys.length === Object.keys(prev).length;
  const out = (Array.isArray(next) ? [] : {}) as Record<string, unknown>;
  for (const k of keys) {
    out[k] = keep(prev[k], next[k]);
    if (out[k] !== prev[k] || !(k in prev)) same = false;
  }
  return (same ? prev : out) as T;
}
