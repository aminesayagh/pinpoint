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

const WORD = String.raw`[\p{L}\p{N}._-]`;

/** Members whose username, name, or a word of their name starts with the letters typed. */
export function matching(members: Member[], query: string, limit = 6) {
  const q = query.toLowerCase();
  const starts = (s: string) => s.toLowerCase().startsWith(q);
  return members
    .filter((m) => starts(m.displayName) || m.name.split(/\s+/).some(starts))
    .slice(0, limit);
}

/**
 * How the comment field (react-mentions-ts) reads and writes mentions: the text keeps "@username"
 * as typed, nothing more, and only a team member's username counts as a mention (shown in blue).
 */
export function memberSerializer(members: Member[]) {
  const names = new Map(members.map((m) => [m.displayName.toLowerCase(), m.displayName]));
  const mention = new RegExp(String.raw`(^|\s)@(${WORD}+)`, 'gu');
  return {
    id: 'member',
    insert: ({ id }: { id: string | number }) => `@${id}`,
    findAll(value: string) {
      const found: { markup: string; index: number; id: string; display: string }[] = [];
      for (const m of value.matchAll(mention)) {
        // Sentence punctuation after the name isn't part of it.
        const name = m[2]!.replace(/[._-]+$/, '');
        if (!names.has(name.toLowerCase())) continue;
        const index = m.index + m[1]!.length;
        found.push({ markup: `@${name}`, index, id: name, display: `@${name}` });
      }
      return found;
    },
  };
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
