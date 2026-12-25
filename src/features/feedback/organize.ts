// How the comment list is organized (MAS-63). Pure functions, so they are unit tested.
import { i18n } from '#i18n';
import type { Comment } from '@/lib/db';

/**
 * Comments on the same page belong together. The query string is kept (it often changes what is
 * shown: ?view=calendar), the #fragment is dropped (same page, other scroll position). A
 * client-side route change updates the URL, so each route is its own page.
 */
export function pageKey(url: string) {
  try {
    const u = new URL(url);
    return `${u.origin}${u.pathname}${u.search}`;
  } catch {
    return url;
  }
}

/** The page as a reader names it: path and query, without the origin. */
export function shortPage(page: string) {
  try {
    const u = new URL(page);
    return `${u.pathname}${u.search}`;
  } catch {
    return page;
  }
}

/** A screen size by the toolkit's name for it, in the reviewer's language: the keys stay English. */
const sizeName = (key: string) =>
  key === 'Mobile'
    ? i18n.t('toolkit.phone')
    : key === 'Tablet'
      ? i18n.t('toolkit.tablet')
      : i18n.t('toolkit.laptop');

export function sizeLabel(width: number) {
  return width < 768 ? 'Mobile' : width < 1024 ? 'Tablet' : 'Desktop';
}

const ROW = 16; // px: comments this close vertically are on the same row, read left to right

/** Top to bottom, then left to right within a row. Items without a position go last, by number. */
export function byPosition<T extends Pick<Comment, 'element' | 'sequence_number'>>(items: T[]) {
  const y = (i: T) => i.element!.page_y;
  const placed = items.filter((i) => i.element).sort((a, b) => y(a) - y(b));
  const rows: T[][] = [];
  for (const item of placed) {
    const row = rows.at(-1);
    if (row && y(item) - y(row[0]!) <= ROW) row.push(item);
    else rows.push([item]);
  }
  const unplaced = items
    .filter((i) => !i.element)
    .sort((a, b) => (a.sequence_number ?? 0) - (b.sequence_number ?? 0));
  return [
    ...rows.flatMap((r) => r.sort((a, b) => a.element!.page_x - b.element!.page_x)),
    ...unplaced,
  ];
}

/** UC-109: the order issues are sent in: by page, then window width, then creation time. */
export function sendOrder(a: Comment, b: Comment) {
  return (
    pageOf(a).localeCompare(pageOf(b)) ||
    a.metadata.viewport_width - b.metadata.viewport_width ||
    a.created_at.localeCompare(b.created_at)
  );
}

export type GroupBy = 'page' | 'size';
export type SortBy = 'position' | 'order';

export interface Group<T> {
  key: string;
  /** The page's title ("Checkout"), or "Laptop". */
  label: string;
  items: T[];
}

const firstCommented = <T extends Comment>(items: T[], key: (c: T) => string) => {
  const groups = new Map<string, T[]>();
  for (const c of [...items].sort((a, b) => (a.sequence_number ?? 0) - (b.sequence_number ?? 0)))
    groups.set(key(c), [...(groups.get(key(c)) ?? []), c]);
  return groups;
};

export const pageOf = (c: Comment) => pageKey(c.page_url ?? '');
/** A page as the reviewer knows it: its title, or its short address when it has none. */
export const pageTitle = (c: Comment) => c.page_title?.trim() || shortPage(pageOf(c));
/** The screen size a comment was made at: the emulated one, or else the window's width. */
/**
 * MAS-262: the size chosen in the toolkit when the comment was made; none chosen is Laptop
 * ('Desktop'), whatever the window's width was. Pins, the reveal, the grouping and the toolkit's
 * counts all go by it.
 */
export const screenOf = (m: Comment['metadata']) =>
  m.screen === 'phone' ? 'Mobile' : m.screen === 'tablet' ? 'Tablet' : 'Desktop';

/**
 * The screen the page was laid out for when captured: the size chosen, else the window's width.
 * For what a developer reads (the Linear issue, the export), next to the window's pixels.
 */
export const layoutOf = (m: Comment['metadata']) =>
  m.screen ? screenOf(m) : sizeLabel(m.viewport_width);
const sizeOf = (c: Comment) => screenOf(c.metadata);

/**
 * UC-26 to UC-30: by page (the default) or screen size, in the order they were first commented;
 * inside a group by position (the default: page by page, top to bottom) or in the order made.
 */
export function groupComments<T extends Comment>(
  items: T[],
  group: GroupBy = 'page',
  sort: SortBy = 'position',
): Group<T>[] {
  // Positions only compare on one page at one screen size: a phone layout is taller.
  const order = (list: T[]) =>
    sort === 'order'
      ? list
      : [...firstCommented(list, (c) => `${pageOf(c)} ${sizeOf(c)}`).values()].flatMap(byPosition);
  return [...firstCommented(items, group === 'page' ? pageOf : sizeOf)].map(([key, list]) => ({
    key,
    label: group === 'page' ? pageTitle(list[0]!) : sizeName(key), // a group has a comment at least
    items: order(list),
  }));
}
