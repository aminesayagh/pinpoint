// The extension's own small states in chrome.storage, as typed WXT storage items: one place for
// each key, its type and its area. The database (lib/db.ts) holds the review itself. The key names
// are the ones used before, so what is stored keeps working.
import { i18n } from '#i18n';
import { useEffect, useState } from 'react';
import { storage, type WxtStorageItem } from 'wxt/utils/storage';
import type { Member } from '@/features/linear/mentions';
import type {
  ContextCommentRequest,
  OpenSessionRequest,
  RecBoxState,
  RevealCommentRequest,
  View,
} from './messages';

/** By tab id: the screen size the toolkit emulates (MAS-237), kept by the background. */
export const views = storage.defineItem<Record<string, View>>('session:pinpoint_views', {
  fallback: {},
});
/** By tab id: why Chrome took a tab's view away and Pinpoint couldn't put it back. */
export const viewsLost = storage.defineItem<Record<string, string>>('session:pinpoint_view_lost', {
  fallback: {},
});
/**
 * One storage key per tab (or window): two tabs never write the same key, so neither overwrites
 * the other's recording, request or pins. The same id gives the same item (stable for useStored).
 */
function perId<T>(name: string) {
  const items = new Map<number, WxtStorageItem<T | null, Record<string, unknown>>>();
  return (id: number) => {
    let item = items.get(id);
    if (!item) items.set(id, (item = storage.defineItem<T>(`session:${name}:${id}`)));
    return item;
  };
}
/** By tab, MAS-239: the box recording in progress, kept by the toolkit's capture (useCapture). */
export const recBox = perId<RecBoxState>('pinpoint_rec_box');
/** By tab: a capture asked from outside the toolkit (shortcuts, right-click menu, side panel). */
export const contextComment = perId<ContextCommentRequest>('pinpoint_context_comment');
/**
 * By tab: the comments whose element the page no longer has (UC-26), as the toolkit found them
 * drawing its pins. The side panel shows the same comments without drawing them (usePins).
 */
export const pinsGone = perId<string[]>('pinpoint_pins_gone');
/** By tab: a comment to show once its page opened, asked from the toolkit's list. */
export const revealComment = perId<RevealCommentRequest>('pinpoint_reveal_comment');
/** By window: a session to show, asked from the toolkit's Done or the popup: its panel takes it. */
export const openSession = perId<OpenSessionRequest>('pinpoint_open_session');

/**
 * A one-off request, taken by the one context it is meant for: removed at once, too old (15 s)
 * dropped.
 * ponytail: read then remove, no compare-and-swap; a second request for the same tab in that
 * instant is lost (the reviewer asks again).
 */
export async function takeRequest<T extends { at: number }>(
  item: WxtStorageItem<T | null, Record<string, unknown>>,
) {
  const request = await item.getValue();
  if (!request) return;
  await item.removeValue();
  return Date.now() - request.at > 15_000 ? undefined : request;
}
/**
 * By source (`busyKey`), its window id: a comment being written or a box recorded on a tab (the
 * toolkit's capture), or a comment edited with unsaved changes (its card on a tab, or the side
 * panel; MAS-263). One key each, so one finishing mustn't clear another's mark. The session can't end or be left meanwhile, or it would be lost
 * (Done in the toolkit, Review done and Back in the panel). Never left behind: the background
 * clears it when the page goes (see `CAPTURE_PORT`), or its tab or window closes. Only the
 * background writes it, one write after another (`setBusy`): two writers would overwrite each
 * other.
 */
export const captureBusy = storage.defineItem<Record<string, number>>(
  'session:pinpoint_capture_busy_tabs',
  { fallback: {} },
);
export const BUSY_MESSAGE = i18n.t('busy.here');
/** The same, when it is in another browser window: this one shows no comment box. */
export const BUSY_ELSEWHERE = i18n.t('busy.elsewhere');

/**
 * A busy source's connection to the background, named `capture:<source>:<window id>`: when it
 * goes, so does its mark.
 */
export const CAPTURE_PORT = 'capture:';

/**
 * A send's connection to the background, open while it runs: once none is left, a send cut off
 * mid-upload (its panel closed) is released (releaseUploads).
 */
export const SENDING_PORT = 'sending';

/** Whether something is unsaved anywhere: a comment written, a box recorded, an edit. */
export const anyBusy = (all: Record<string, number> | undefined) =>
  Object.keys(all ?? {}).length > 0;
/** Whether one is, in a tab of this window. */
export const busyIn = (all: Record<string, number> | undefined, windowId: number) =>
  Object.values(all ?? {}).includes(windowId);

/**
 * The one rule for every change of the session in progress (start, open another, Back, end): not
 * while a comment is being written or a box recorded in any tab, which would lose it. Its message
 * (`windowId`: the asking window, to say where), or undefined when nothing is open.
 */
export async function busyReason(windowId?: number) {
  const all = await captureBusy.getValue();
  if (!anyBusy(all)) return;
  return windowId !== undefined && busyIn(all, windowId) ? BUSY_MESSAGE : BUSY_ELSEWHERE;
}

/**
 * The write itself: in the background only, through its queue (see `captureBusy`). Keeps the marks
 * for which `keep` is true; `add` marks a source (`busyKey`) with its window.
 */
export async function setCaptureBusy(
  keep: (key: string, windowId: number) => boolean,
  add?: { key: string; windowId: number },
) {
  const all = await captureBusy.getValue();
  const next = Object.fromEntries(Object.entries(all).filter(([t, w]) => keep(t, w)));
  if (add) next[add.key] = add.windowId;
  if (JSON.stringify(next) !== JSON.stringify(all)) await captureBusy.setValue(next);
}

/**
 * In the side panel. `here`: its own window's mark, for leaving the session (Back). `anywhere`:
 * any window's, for ending it (Review done), since the session in progress is shared by all.
 */
export function useCaptureBusy() {
  const all = useStored(captureBusy);
  const [windowId, setWindowId] = useState<number>();
  useEffect(() => void browser.windows.getCurrent().then((w) => setWindowId(w.id)), []);
  return { here: windowId !== undefined && busyIn(all, windowId), anywhere: anyBusy(all) };
}
/** Sites the reviewer allowed, as match patterns (`http://localhost/*`). See lib/sites.ts. */
export const allowedSites = storage.defineItem<string[]>('local:allowed_sites', { fallback: [] });
/**
 * Sites the reviewer took off the list in Settings: opening the popup doesn't allow them again
 * (`allowIfGranted`), only their own click does.
 */
export const removedSites = storage.defineItem<string[]>('local:removed_sites', { fallback: [] });
/**
 * Start session pressed in the popup (MAS-289): the background starts it once the site is allowed.
 * Chrome's prompt may close the popup before it could.
 */
export const pendingStart = storage.defineItem<{ at: number; tabId: number; url: string }>(
  'session:pinpoint_pending_start',
);
/** The toolkit's place on the page: from the window's bottom center to the bar's. */
export const toolkitPlace = storage.defineItem<{ dx: number; dy: number }>(
  'local:pinpoint_toolkit_place',
);
/** The toolkit's own choices. */
export const toolkitUi = storage.defineItem<{ pinned?: boolean }>('local:pinpoint_toolkit_ui', {
  fallback: {},
});

/** A storage item's value in a component, kept up to date. Undefined until read. */
export function useStored<T>(item?: WxtStorageItem<T, Record<string, unknown>>) {
  // Kept with the item it was read from: another tab's item shows nothing until read.
  const [state, setState] = useState<{ item: typeof item; value?: T }>();
  useEffect(() => {
    if (!item) return;
    let live = true;
    void item.getValue().then((value) => live && setState({ item, value }));
    const unwatch = item.watch((value) => setState({ item, value }));
    return () => {
      live = false;
      unwatch();
    };
  }, [item]);
  return state?.item === item ? state?.value : undefined;
}

/**
 * The Linear team members offered by "@", per team, kept for the browser session (in memory): the
 * comment box shows them at once instead of asking Linear each time it opens (MAS-226).
 */
export const teamMembers = storage.defineItem<Record<string, { at: number; members: Member[] }>>(
  'session:pinpoint_team_members',
  { fallback: {} },
);
