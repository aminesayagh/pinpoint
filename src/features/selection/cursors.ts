// The cursor over the reviewed page while a comment tool is on (design: Comment cursors). Real
// browser cursors, so they follow the mouse without delay: a blue icon whose tip is the exact
// place (the pin, the element), or a cross to draw a box, with a camera when it is recorded.
import type { CaptureMode } from '@/lib/messages';

// A picture has no access to the page's variables: --pp-color-action and --pp-color-text, written
// out. The story checks the blue is still the design's.
const BLUE = 'oklch(0.5756 0.2319 264.65)';
const INK = 'oklch(0.2103 0.0059 285.89)';

// The icons' shapes: Lucide's map-pin, then the design's own message and video.
const PIN =
  'M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0z';
const MESSAGE =
  'M6.407 10.618L7.115 10.618C9.039 10.618 10.713 9.233 11.165 7.268C11.389 6.292 11.389 5.274 11.165 4.298L11.106 4.041C10.67 2.146 9.251.675 7.443.242L7.189.181C6.181-.06 5.134-.06 4.126.181L3.978.217C2.105.665.635 2.189.184 4.151C-.063 5.224-.061 6.352.186 7.425C.644 9.418 1.991 11.076 3.798 11.848L3.877 11.882C4.659 12.217 5.555 11.814 5.876 10.993C5.964 10.768 6.175 10.618 6.407 10.618Z';
const CAMERA =
  'M.255 7.295L.296 7.477C.545 8.583 1.403 9.454 2.511 9.725C4.021 10.094 5.617 10.09 7.127 9.721C8.221 9.453 9.091 8.604 9.366 7.519L9.383 7.453C9.791 5.843 9.791 4.157 9.383 2.547L9.366 2.481C9.091 1.396 8.221.547 7.127.279C5.617-.09 4.021-.094 2.511.275C1.403.546.545 1.417.296 2.523L.255 2.705C-.085 4.217-.085 5.783.255 7.295Z';
const LENS =
  'M9.442 7.206L9.574 7.249C9.608 7.26 9.641 7.274 9.673 7.29L10.796 7.848C11.655 8.274 12.667 7.654 12.667 6.699L12.667 3.54C12.667 2.532 11.55 1.917 10.689 2.451L9.698 3.066C9.649 3.096 9.604 3.132 9.564 3.172L9.527 3.209C9.768 4.532 9.74 5.891 9.442 7.206Z';
const CROSS = 'M12 2v20M2 12h20';

const g = (move: string, inside: string) => `<g transform="${move}">${inside}</g>`;
const path = (d: string, fill: string, stroke = 'none', width = 0) =>
  `<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;
/** The white edge under a shape: the blue is seen on any page. */
const edge = (d: string, width: number) => path(d, 'white', 'white', width);

const cross = path(CROSS, 'none', 'white', 4) + path(CROSS, 'none', INK, 1.5);
const camera = g(
  'translate(18 18.5) scale(1.6)',
  edge(CAMERA, 1.8) +
    g('translate(1.3 0)', edge(LENS, 1.8)) +
    path(CAMERA, BLUE) +
    g('translate(1.3 0)', path(LENS, BLUE, BLUE, 0.5)),
);

/** Each picture: its shapes, its size, the point in it that aims, the plain cursor without it. */
const ART = {
  pin: {
    body: g(
      'translate(-2.6 -0.6) scale(1.3)',
      edge(PIN, 2.4) + path(PIN, BLUE) + '<circle cx="12" cy="10" r="3" fill="white"/>',
    ),
    size: [26, 31],
    aim: [13, 29],
    plain: 'crosshair',
  },
  element: {
    body: g(
      'translate(2 2) scale(2.2)',
      edge(MESSAGE, 1.5) +
        path(MESSAGE, BLUE) +
        path('M3.464 4.039H7.485M3.464 6.343H6.023', 'none', 'white', 1),
    ),
    size: [29, 31],
    aim: [12, 29],
    plain: 'pointer',
  },
  area: { body: cross, size: [24, 24], aim: [12, 12], plain: 'crosshair' },
  record: { body: cross + camera, size: [42, 37], aim: [12, 12], plain: 'crosshair' },
};

export function cursorArt(tool: CaptureMode | 'pin') {
  const { body, size, aim, plain } = ART[tool];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size[0]}" height="${size[1]}">${body}</svg>`;
  return { src: `data:image/svg+xml,${encodeURIComponent(svg)}`, x: aim[0]!, y: aim[1]!, plain };
}

/** The CSS `cursor` for a tool; a site whose rules refuse the picture gets the plain one. */
export function cursorOf(tool: CaptureMode | 'pin') {
  const { src, x, y, plain } = cursorArt(tool);
  return `url("${src}") ${x} ${y}, ${plain}`;
}
