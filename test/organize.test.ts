import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Comment } from '../src/lib/db.ts';
import {
  groupComments,
  layoutOf,
  pageKey,
  screenOf,
  shortPage,
  sizeLabel,
} from '../src/features/feedback/organize.ts';

let seq = 0;
const item = (url: string, w: number, x?: number, y?: number) =>
  ({
    sequence_number: ++seq,
    page_url: url,
    // MAS-262: the size chosen makes the screen size; a phone-wide window alone doesn't.
    metadata: { viewport_width: w, viewport_height: 800, screen: w < 768 ? 'phone' : undefined },
    element: x === undefined ? undefined : { page_x: x, page_y: y },
  }) as Comment;

test('groups by page or screen size, sorted by position or order', () => {
  const a = item('https://s.test/shop?view=grid#top', 1280, 500, 300);
  const b = item('https://s.test/shop?view=grid', 1280, 20, 310); // same row as a, left of it
  const c = item('https://s.test/shop?view=grid', 1280, 0, 40);
  const d = item('https://s.test/shop?view=grid', 390, 0, 10); // same page, phone size
  const e = item('https://s.test/shop?view=list', 1280, 0, 0); // other query: other page
  const f = item('https://s.test/shop?view=grid', 1280); // no position: last
  const all = [f, e, d, c, b, a];
  const view = (g: ReturnType<typeof groupComments<Comment>>) =>
    g.map((x) => [x.label, x.items.map((i) => i.sequence_number)]);
  const n = (...xs: Comment[]) => xs.map((x) => x.sequence_number);
  assert.deepEqual(view(groupComments(all)), [
    ['/shop?view=grid', n(c, b, a, f, d)], // desktop first (commented first), then the phone
    ['/shop?view=list', n(e)],
  ]);
  assert.deepEqual(view(groupComments(all, 'page', 'order')), [
    ['/shop?view=grid', n(a, b, c, d, f)],
    ['/shop?view=list', n(e)],
  ]);
  assert.deepEqual(view(groupComments(all, 'size')), [
    ['Desktop', n(c, b, a, f, e)],
    ['Mobile', n(d)],
  ]);
  assert.equal(groupComments(all).flatMap((g) => g.items).length, 6, 'grouping never merges');
});

test('page keys and size labels', () => {
  assert.equal(pageKey('http://localhost:5173/a?b=1#c'), 'http://localhost:5173/a?b=1');
  assert.equal(pageKey('not a url'), 'not a url');
  assert.equal(shortPage('https://s.test/a/b?c=1'), '/a/b?c=1');
  assert.deepEqual([390, 800, 1440].map(sizeLabel), ['Mobile', 'Tablet', 'Desktop']);
});

test('a page group shows the page title, or its address when it has none', () => {
  const titled = { ...item('https://s.test/checkout', 1280), page_title: 'Checkout' } as Comment;
  const untitled = item('https://s.test/cart?step=2', 1280);
  assert.deepEqual(
    groupComments([titled, untitled]).map((g) => g.label),
    ['Checkout', '/cart?step=2'],
  );
});

test('screenOf: the emulated size wins over the width (a site without a viewport tag)', () => {
  const m = (viewport_width: number, screen?: 'tablet' | 'phone') => ({
    viewport_width,
    viewport_height: 800,
    screen,
  });
  assert.equal(screenOf(m(980, 'phone')), 'Mobile');
  assert.equal(screenOf(m(980, 'tablet')), 'Tablet');
  assert.equal(screenOf(m(980)), 'Desktop', 'no size chosen: Laptop, whatever the width (MAS-262)');
  assert.equal(screenOf(m(1440)), 'Desktop');
});

test('layoutOf: what the Linear issue and the export say keeps the window width when no size was chosen', () => {
  const m = (viewport_width: number, screen?: 'tablet' | 'phone') => ({
    viewport_width,
    viewport_height: 800,
    screen,
  });
  assert.equal(layoutOf(m(390)), 'Mobile');
  assert.equal(layoutOf(m(1440, 'tablet')), 'Tablet');
  assert.equal(layoutOf(m(1440)), 'Desktop');
});
