// From a comment to an issue on the board: no AI, the reviewer's own words.
import type { Comment, CommentView } from '@/lib/db';

/** The reviewer's title template (UC-90): its words are kept, the tags are filled in. */
export const DEFAULT_TITLE_TEMPLATE = '[page title] · [first line]';

/** The title built from the template, shortened. */
export function generatedTitle(
  text: string,
  pageTitle?: string,
  template = DEFAULT_TITLE_TEMPLATE,
) {
  const line = text.trim().split('\n')[0]!.trim() || 'Untitled comment';
  const title = template
    .split('[first line]')
    .join(line)
    .split('[page title]')
    .join(pageTitle?.trim() ?? '')
    // No page title: drop the separator left at either end ("· Price is wrong").
    .replace(/^[\s·:|-]+|[\s·:|-]+$/g, '');
  const t = title || line;
  return t.length > 80 ? `${t.slice(0, 79).trimEnd()}…` : t;
}

/**
 * UC-79: a link written without "https://" ("acme.test/help", "www.acme.test") becomes a Markdown
 * link, so Linear shows it as one; full URLs are already links there. A bare "file.ts" stays text:
 * only a path or "www." makes it a link.
 */
/** Changes only the prose of a Markdown text: code (fenced or inline) and links stay as written. */
export const inProse = (text: string, change: (prose: string) => string) =>
  text
    // Fenced code (``` or ~~~, closed or not), inline code and existing Markdown links.
    .split(/(```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)|`[^`\n]*`|\[[^\]\n]*\]\([^)\n]*\))/)
    .map((part, i) => (i % 2 ? part : change(part)))
    .join('');

export const linkify = (text: string) =>
  // Code is left as written: a link there would show its brackets.
  inProse(text, (part) =>
    part.replace(
      /(?<![\w@/:.\][-])((?:www\.)?(?:[a-z0-9-]+\.)+[a-z]{2,})(\/[^\s)\]]*)?/gi,
      (m, host: string, path = '') => {
        // Sentence punctuation after a link isn't part of it.
        const end = /[.,;:!?]+$/.exec(path)?.[0] ?? '';
        const link = host + path.slice(0, path.length - end.length);
        return link !== host || /^www\./i.test(host) ? `[${link}](https://${link})${end}` : m;
      },
    ),
  );

/** A comment's issue title: the one sent, or the one the template gives now. */
export const titleOf = (
  c: Pick<Comment, 'content' | 'page_title'> & { issue?: { title: string } },
  template?: string,
) => c.issue?.title ?? generatedTitle(c.content.text, c.page_title, template);

/** Sent already, or waiting for a check: no longer a draft the reviewer edits. */
export const isLocked = (c: Pick<CommentView, 'status'>) => c.status !== 'draft';

/** What the next send would create. */
export const toSend = <T extends Pick<CommentView, 'status'>>(comments: T[]) =>
  comments.filter((c) => c.status === 'draft');
