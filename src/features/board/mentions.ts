// Mentions of team members in a comment (MAS-201, UC-80). The comment keeps "@username" as the
// reviewer typed it; at sending, each one that names a member of the team becomes the member's
// profile link, which Linear shows as a real mention. Nothing more is stored.

export interface Member {
  id: string;
  /** Full name, as "Sara Benali". */
  name: string;
  /** Linear's username, unique in the workspace: what "@" inserts. */
  displayName: string;
  /** Their picture, when they have one. */
  avatarUrl?: string;
  /** Profile link: a plain link to it in Markdown becomes a mention in Linear. */
  url: string;
}

/** The AI, tagged like a person: she writes to "AI", and Pinpoint finds who answers. */
export const AI: Member = { id: 'ai', name: 'AI', displayName: 'AI', url: '' };
const AI_TAG = String.raw`(^|\s)@AI(?![\p{L}\p{N}_-])[^\S\n]?`;
export const asksAi = (text: string) => new RegExp(AI_TAG, 'iu').test(text);
/** The text without "@AI": what she wrote herself. */
export const withoutAi = (text: string) => text.replace(new RegExp(AI_TAG, 'giu'), '$1');

const WORD = String.raw`[\p{L}\p{N}._-]`;

/** The mention being typed at the caret: where its "@" is, and the letters after it. */
export function mentionAt(text: string, caret: number) {
  const m = new RegExp(String.raw`(?:^|\s)@(${WORD}*)$`, 'u').exec(text.slice(0, caret));
  return m ? { start: caret - m[1]!.length - 1, query: m[1]! } : undefined;
}

/** Members whose username, name, or a word of their name starts with the letters typed. */
export function matching(members: Member[], query: string, limit = 6) {
  const q = query.toLowerCase();
  const starts = (s: string) => s.toLowerCase().startsWith(q);
  return members
    .filter((m) => starts(m.displayName) || m.name.split(/\s+/).some(starts))
    .slice(0, limit);
}

/** Replaces the "@letters" typed with the member's "@username ", and gives the caret after it. */
export function insertMention(text: string, at: { start: number }, caret: number, m: Member) {
  const before = `${text.slice(0, at.start)}@${m.displayName} `;
  // The rest of a word the caret was in belongs to the name being replaced.
  const after = text
    .slice(caret)
    .replace(new RegExp(`^${WORD}*`, 'u'), '')
    .replace(/^ /, '');
  return { text: before + after, caret: before.length };
}

/** At sending: "@username" of a member becomes its profile link. Others stay as written. */
export function withMentions(text: string, members: Member[]) {
  if (!members.length) return text;
  const urls = new Map(members.map((m) => [m.displayName.toLowerCase(), m.url]));
  // Only before a space, the end or sentence punctuation: Linear would read on into "'s" or "/".
  const mention = new RegExp(String.raw`(^|\s)@(${WORD}+)(?=$|[\s,;:!?)])`, 'gu');
  return text.replace(mention, (all, pre, word) => {
    // Sentence punctuation after the name isn't part of it.
    const name = (word as string).replace(/[._-]+$/, '');
    const url = urls.get(name.toLowerCase());
    return url ? `${pre}${url}${(word as string).slice(name.length)}` : all;
  });
}
