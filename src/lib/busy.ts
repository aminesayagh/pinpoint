// The rules of the "something unsaved" mark (captureBusy, in store.ts), apart so tests can load them.
/** What holds something unsaved: the page's capture, a comment's card, or the side panel. */
export type BusySource = 'capture' | 'card' | 'panel';
/** A source's mark: per tab for a page's frames, per window for the side panel (no tab). */
export const busyKey = (source: BusySource, tabId: number | undefined, windowId: number) =>
  tabId === undefined ? `panel:${windowId}` : `${tabId}:${source}`;
/** Whether a mark belongs to that tab (it closed or reloaded). */
export const ofTab = (key: string, tabId: number) => key.startsWith(`${tabId}:`);
/**
 * Done ends the session only once the open comment box said it holds nothing (MAS-263): its
 * answer `false`. Something held, or no answer (no box, or one that broke), keeps the session.
 */
export const mayEnd = (held: unknown) => held === false;
