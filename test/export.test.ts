import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { exportComments, toCsv } from '../src/features/export/exportComments.ts';
import { MEDIA_TYPE, type CommentView, type Media } from '../src/lib/db.ts';

const comment = (n: number, text: string, extra: Partial<CommentView> = {}): CommentView => ({
  id: `c${n}`,
  session_id: 's',
  sequence_number: n,
  content: { text },
  page_url: 'https://acme.test/cart',
  page_title: 'Cart',
  element: { selector: '#buy' } as CommentView['element'],
  metadata: { viewport_width: 390, viewport_height: 844, screen: 'phone' },
  created_at: '2026-12-15T10:00:00Z',
  status: 'draft',
  answers: [],
  ...extra,
});

test('a CSV quotes every field and doubles its quotes, for spreadsheets', () => {
  assert.equal(toCsv([['a "b"', 'x,y\nz']]), '\uFEFF"a ""b""","x,y\nz"\r\n');
});

test('the export: one row per comment in order, answers under the text, media named in a folder', async () => {
  const answer = { ...comment(0, 'Also on mobile'), id: 'a1', parent_comment_id: 'c2' };
  const comments = [
    comment(2, 'Price is wrong\nshows 0', { answers: [answer] }),
    comment(1, 'Logo blurry'),
  ];
  const media: Record<string, Media[]> = {
    c2: [
      {
        id: 'm1',
        comment_id: 'c2',
        type: MEDIA_TYPE.element_screenshot,
        file: new Blob(['png'], { type: 'image/png' }),
      },
      {
        id: 'm2',
        comment_id: 'c2',
        type: MEDIA_TYPE.image,
        file: new Blob(['jpg'], { type: 'image/jpeg' }),
      },
    ],
    a1: [
      {
        id: 'm3',
        comment_id: 'a1',
        type: MEDIA_TYPE.image,
        file: new Blob(['img'], { type: 'image/png' }),
      },
    ],
  };
  const zip = await exportComments(
    { metadata: { browser: 'Chrome 140', operating_system: 'Windows' } },
    comments,
    [
      { column: 'Team', value: 'Web' },
      { column: 'Priority', value: 'High' },
      { column: 'Labels', value: 'Bug, UI' },
      { column: 'Level', value: 'Senior' }, // a label group of the board, as its own column
    ],
    async (id) => media[id] ?? [],
  );
  const files = unzipSync(zip);
  assert.deepEqual(Object.keys(files).sort(), [
    'comments.csv',
    'media/2-answer1-image1.png',
    'media/2-image1.jpg',
    'media/2-screenshot.png',
  ]);
  assert.equal(strFromU8(files['media/2-image1.jpg']!), 'jpg');
  const csv = strFromU8(files['comments.csv']!);
  const lines = csv.split('\r\n');
  // UTF-8's byte order mark first, for Excel (the decoder drops it from the text).
  assert.deepEqual([...files['comments.csv']!.slice(0, 3)], [0xef, 0xbb, 0xbf]);
  assert.match(lines[0]!, /^"#","Title","Text"/);
  // MAS-243: the destination's columns are the fields set on the session, read from the board.
  assert.match(lines[0]!, /"Written at","Team","Priority","Labels","Level","Media"$/);
  assert.match(lines[1]!, /^"1","Cart · Logo blurry","Logo blurry"/, 'numbered order');
  assert.ok(csv.includes('"Price is wrong\nshows 0\n\nAnswer: Also on mobile"'));
  assert.ok(csv.includes('"Mobile","390 × 844","Chrome 140","Windows","#buy"'));
  assert.ok(
    csv.includes(
      '"Web","High","Bug, UI","Senior","media/2-screenshot.png\nmedia/2-image1.jpg\nmedia/2-answer1-image1.png"',
    ),
  );
});
