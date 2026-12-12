// The extension's own small states in chrome.storage, as typed WXT storage items: one place for
// each key, its type and its area. The database (lib/db.ts) holds the review itself. The key names
// are the ones used before, so what is stored keeps working.
import { useEffect, useState } from 'react';
import { storage, type WxtStorageItem } from 'wxt/utils/storage';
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
/** MAS-239: the box recording in progress, kept by the toolkit's capture (useCapture). */
export const recBox = storage.defineItem<RecBoxState>('session:pinpoint_rec_box');
/** A capture asked from outside the toolkit (shortcuts, right-click menu, side panel): its tab's toolkit takes it. */
export const contextComment = storage.defineItem<ContextCommentRequest>(
  'session:pinpoint_context_comment',
);
/**
 * By tab id: the comments whose element the page no longer has (UC-26), as the toolkit found them
 * drawing its pins. The side panel shows the same comments without drawing them (usePins).
 */
export const pinsGone = storage.defineItem<Record<string, string[]>>('session:pinpoint_pins_gone', {
  fallback: {},
});
/** A comment to show once its page opened, asked from the toolkit's list: that page's toolkit takes it. */
export const revealComment = storage.defineItem<RevealCommentRequest>(
  'session:pinpoint_reveal_comment',
);
/** A session to show, asked from the toolkit's Done: the panel takes it. */
export const openSession = storage.defineItem<OpenSessionRequest>('session:pinpoint_open_session');
/**
 * By window id: a comment being written or a box recorded on a page of that window (the toolkit's
 * capture, useCapture). The session can't end or be left meanwhile, or it would be lost (Done in
 * the toolkit, Review done and Back in the panel). Never left behind: the background clears it
 * when the page goes (see `CAPTURE_PORT`) or its window closes. Only the background writes it, one
 * write after another (`setBusy`): two writers would overwrite each other.
 */
export const captureBusy = storage.defineItem<Record<string, boolean>>(
  'session:pinpoint_capture_busy',
  { fallback: {} },
);
export const BUSY_MESSAGE = 'Finish the comment or recording on the page first.';
/** The same, when it is in another browser window: this one shows no comment box. */
export const BUSY_ELSEWHERE = 'Finish the comment or recording in your other window first.';

/** A busy capture's connection to the background, named with its window: `capture:12`. */
export const CAPTURE_PORT = 'capture:';

/** Whether a comment is being written, or a box recorded, in any window. */
export const anyBusy = (all: Record<string, boolean> | undefined) =>
  Object.values(all ?? {}).some(Boolean);

/** The write itself: in the background only, through its queue (see `captureBusy`). */
export async function setCaptureBusy(windowId: number, busy: boolean) {
  const all = await captureBusy.getValue();
  if (!!all[windowId] !== busy) await captureBusy.setValue({ ...all, [windowId]: busy });
}

/**
 * In the side panel. `here`: its own window's mark, for leaving the session (Back). `anywhere`:
 * any window's, for ending it (Review done), since the session in progress is shared by all.
 */
export function useCaptureBusy() {
  const all = useStored(captureBusy);
  const [windowId, setWindowId] = useState<number>();
  useEffect(() => void browser.windows.getCurrent().then((w) => setWindowId(w.id)), []);
  return { here: windowId !== undefined && !!all?.[windowId], anywhere: anyBusy(all) };
}
/** Sites the reviewer allowed, as match patterns (`http://localhost/*`). See lib/sites.ts. */
export const allowedSites = storage.defineItem<string[]>('local:allowed_sites', { fallback: [] });
/** The toolkit's place on the page: from the window's bottom center to the bar's. */
export const toolkitPlace = storage.defineItem<{ dx: number; dy: number }>(
  'local:pinpoint_toolkit_place',
);
/** The toolkit's own choices. */
export const toolkitUi = storage.defineItem<{ pinned?: boolean }>('local:pinpoint_toolkit_ui', {
  fallback: {},
});

/** A storage item's value in a component, kept up to date. Undefined until read. */
export function useStored<T>(item: WxtStorageItem<T, Record<string, unknown>>) {
  const [value, setValue] = useState<T>();
  useEffect(() => {
    let live = true;
    void item.getValue().then((v) => live && setValue(v));
    const unwatch = item.watch((v) => setValue(v));
    return () => {
      live = false;
      unwatch();
    };
  }, [item]);
  return value;
}
