import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  isViewerLine,
  MAX_IMAGES_BYTES,
  readViewerOpen,
  VIEWER_LINE,
} from '../src/lib/messages.ts';
import { seriesOf, viewerPlace } from '../src/lib/series.ts';

test('the series: the screenshot, the images, then the video last, as the strip', () => {
  const kinds = (s: ReturnType<typeof seriesOf<string>>) => s.map((i) => `${i.kind}:${i.file}`);
  assert.deepEqual(kinds(seriesOf({ shot: 's', images: ['a', 'b'] })), [
    'image:s',
    'image:a',
    'image:b',
  ]);
  // A recorded comment: its screenshot is the video's picture, not an image of its own.
  const rec = seriesOf({ shot: 's', images: ['a', 'b'], video: 'v' });
  assert.deepEqual(kinds(rec), ['image:a', 'image:b', 'video:v']);
  assert.deepEqual(rec.at(-1), { kind: 'video', file: 'v', poster: 's' });
  // Only a video: a series of one (no arrows, no count).
  assert.equal(seriesOf({ images: [], video: 'v' }).length, 1);
  assert.deepEqual(seriesOf({ images: [] }), []);
});

test('over the page when Pinpoint is on it and the images fit, or else in the panel', () => {
  assert.equal(viewerPlace(true, 0, MAX_IMAGES_BYTES), 'page');
  assert.equal(viewerPlace(true, MAX_IMAGES_BYTES, MAX_IMAGES_BYTES), 'page');
  assert.equal(viewerPlace(true, MAX_IMAGES_BYTES + 1, MAX_IMAGES_BYTES), 'panel');
  // Chrome's own pages, the Web Store, a page gone: no page script answered.
  assert.equal(viewerPlace(false, 0, MAX_IMAGES_BYTES), 'panel');
});

test("the viewer's line comes only from Pinpoint", () => {
  assert.equal(isViewerLine({ name: VIEWER_LINE, sender: { id: 'pp' } }, 'pp'), true);
  assert.equal(isViewerLine({ name: VIEWER_LINE, sender: { id: 'other' } }, 'pp'), false);
  assert.equal(isViewerLine({ name: VIEWER_LINE }, 'pp'), false);
  assert.equal(isViewerLine({ name: 'something', sender: { id: 'pp' } }, 'pp'), false);
});

test('the viewer frame shows only a well-formed opening', () => {
  assert.deepEqual(readViewerOpen({ commentId: 'c1', screenshot: true, index: 2 }), {
    commentId: 'c1',
    screenshot: true,
    images: undefined,
    index: 2,
  });
  assert.equal(
    readViewerOpen({ images: ['data:image/png;base64,AA'], index: 0 })?.images?.length,
    1,
  );
  for (const bad of [
    undefined,
    'show',
    { index: -1 },
    { index: 1.5 },
    { commentId: 3, index: 0 },
    // Only images, as data: no address of the page or the web to load.
    { images: ['https://evil.example/x.png'], index: 0 },
    { images: 'data:image/png;base64,AA', index: 0 },
  ])
    assert.equal(readViewerOpen(bad), undefined, JSON.stringify(bad));
});
