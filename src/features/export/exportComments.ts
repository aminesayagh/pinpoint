// MAS-301: the checked comments as a file, a second way out of a session besides Linear: a zip
// holding a CSV (one row per comment, its answers under its text) and the comments' media.
// Relative .ts imports: the unit tests run this file in Node, which has no @/ alias.
import type { Zippable } from 'fflate';
import {
  MEDIA_TYPE,
  type Comment,
  type CommentView,
  type Media,
  type SessionView,
} from '../../lib/db.ts';
import { titleOf } from '../feedback/issue.ts';
import { layoutOf } from '../feedback/organize.ts';

/** The session's destination, by name. Unknown (not connected to the board): left empty. */
export interface DestinationNames {
  team?: string;
  project?: string;
  priority?: string;
  labels: string[];
}

const COLUMNS = [
  '#',
  'Title',
  'Text',
  'Page title',
  'Page URL',
  'Screen',
  'Viewport',
  'Browser',
  'Operating system',
  'Element',
  'Written at',
  'Team',
  'Project',
  'Priority',
  'Labels',
  'Media',
];

/**
 * A CSV as spreadsheets read it (RFC 4180): every field quoted, quotes doubled, lines ended by
 * CRLF. The byte order mark tells Excel it is UTF-8, or accents come out garbled.
 */
export const toCsv = (rows: string[][]) =>
  '\uFEFF' +
  rows.map((r) => r.map((f) => `"${f.replaceAll('"', '""')}"`).join(',')).join('\r\n') +
  '\r\n';

const KIND: Record<Media['type'], string> = {
  [MEDIA_TYPE.element_screenshot]: 'screenshot',
  [MEDIA_TYPE.page_screenshot]: 'page',
  [MEDIA_TYPE.image]: 'image',
  [MEDIA_TYPE.video]: 'video',
};
const extension = (file: Blob) => {
  const sub = file.type.split('/')[1]?.split(';')[0];
  return sub === 'jpeg' ? 'jpg' : sub || 'bin';
};

/**
 * The zip, from the comments checked and how to read their media. `media/7-screenshot.png`: the
 * comment numbered 7; `media/7-answer2-image1.png`: the first image of its second answer.
 */
export async function exportComments(
  session: Pick<SessionView, 'metadata'>,
  comments: CommentView[],
  names: DestinationNames,
  loadMedia: (commentId: string) => Promise<Media[]>,
  titleTemplate?: string,
) {
  const files: Zippable = {};
  const rows = [COLUMNS];
  for (const c of [...comments].sort((a, b) => a.sequence_number - b.sequence_number)) {
    const named: string[] = [];
    const add = async (of: Comment, prefix: string) => {
      const count: Record<string, number> = {};
      for (const m of await loadMedia(of.id)) {
        const kind = KIND[m.type];
        count[kind] = (count[kind] ?? 0) + 1;
        const many = m.type === MEDIA_TYPE.image ? String(count[kind]) : '';
        const name = `media/${prefix}-${kind}${many}.${extension(m.file)}`;
        // Images and videos are compressed already: stored as they are, which is faster.
        files[name] = [new Uint8Array(await m.file.arrayBuffer()), { level: 0 }];
        named.push(name);
      }
    };
    await add(c, String(c.sequence_number));
    for (const [i, a] of c.answers.entries()) await add(a, `${c.sequence_number}-answer${i + 1}`);
    rows.push([
      String(c.sequence_number),
      titleOf(c, titleTemplate),
      [c.content.text, ...c.answers.map((a) => `Answer: ${a.content.text}`)].join('\n\n'),
      c.page_title ?? '',
      c.page_url ?? '',
      layoutOf(c.metadata),
      `${c.metadata.viewport_width} × ${c.metadata.viewport_height}`,
      session.metadata.browser ?? '',
      session.metadata.operating_system ?? '',
      c.element?.selector ?? '',
      c.created_at,
      names.team ?? '',
      names.project ?? '',
      names.priority ?? '',
      names.labels.join(', '),
      named.join('\n'),
    ]);
  }
  // The zip library loads with the first export (MAS-223), not with the side panel.
  const { strToU8, zipSync } = await import('fflate');
  files['comments.csv'] = strToU8(toCsv(rows));
  return zipSync(files);
}
