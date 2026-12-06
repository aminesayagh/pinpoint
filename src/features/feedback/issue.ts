// From a comment to a Linear issue: no AI, the reviewer's own words.
import type { FeedbackItem } from '@/lib/db';

/** The reviewer's title template (UC-90): its words are kept, the tags are filled in. */
export const DEFAULT_TITLE_TEMPLATE = '[page title] · [first line]';
type Titled = Pick<FeedbackItem, 'description' | 'page_title'>;

/** The title built from the template, shortened. The reviewer can replace it per comment. */
export function generatedTitle(i: Titled, template = DEFAULT_TITLE_TEMPLATE) {
  const line = i.description.trim().split('\n')[0]!.trim() || 'Untitled comment';
  const title = template
    .split('[first line]')
    .join(line)
    .split('[page title]')
    .join(i.page_title?.trim() ?? '')
    // No page title: drop the separator left at either end ("· Price is wrong").
    .replace(/^[\s·:|-]+|[\s·:|-]+$/g, '');
  const t = title || line;
  return t.length > 80 ? `${t.slice(0, 79).trimEnd()}…` : t;
}

export const titleOf = (i: Titled & Pick<FeedbackItem, 'title'>, template?: string) =>
  i.title?.trim() || generatedTitle(i, template);

/** Sent already, or waiting for a check: no longer a draft the reviewer edits. */
export const isLocked = (i: Pick<FeedbackItem, 'submission_status'>) =>
  i.submission_status === 'submitted' ||
  i.submission_status === 'submitting' ||
  i.submission_status === 'unknown';

/** What the next send would create. */
export const toSend = (items: FeedbackItem[]) => items.filter((i) => !isLocked(i) && !i.excluded);
