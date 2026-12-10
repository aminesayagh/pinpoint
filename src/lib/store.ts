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

/** By tab id: the screen size and scheme the toolkit emulates (MAS-237), kept by the background. */
export const views = storage.defineItem<Record<string, View>>('session:pinpoint_views', {
  fallback: {},
});
/** By tab id: why Chrome took a tab's view away and Pinpoint couldn't put it back. */
export const viewsLost = storage.defineItem<Record<string, string>>('session:pinpoint_view_lost', {
  fallback: {},
});
/** MAS-239: the box recording in progress, kept by the side panel for the toolkit. */
export const recBox = storage.defineItem<RecBoxState>('session:pinpoint_rec_box');
/** A capture asked from outside the panel (the toolkit, the right-click menu): the panel takes it. */
export const contextComment = storage.defineItem<ContextCommentRequest>(
  'session:pinpoint_context_comment',
);
/** A comment to show, asked from the toolkit's list: the panel takes it. */
export const revealComment = storage.defineItem<RevealCommentRequest>(
  'session:pinpoint_reveal_comment',
);
/** A session to show, asked from the toolkit's Done: the panel takes it. */
export const openSession = storage.defineItem<OpenSessionRequest>('session:pinpoint_open_session');
/**
 * By window id: a comment being written or a box recorded on the page, from that window's side
 * panel. The session can't end or be left meanwhile, or it would be lost (Done in the toolkit,
 * Review done and Back in the panel). Never left behind: a panel that opens clears its window's
 * mark, and the background clears it when the panel closes (see `PANEL_PORT`). Only the background
 * writes it, one write after another (`setBusy`): two writers would overwrite each other.
 */
export const captureBusy = storage.defineItem<Record<string, boolean>>(
  'session:pinpoint_capture_busy',
  { fallback: {} },
);
export const BUSY_MESSAGE = 'Finish the comment or recording on the page first.';
/** The same, when it is in another browser window: this one shows no comment box. */
export const BUSY_ELSEWHERE = 'Finish the comment or recording in your other window first.';

/** The side panel's connection to the background, named with its window: `panel:12`. */
export const PANEL_PORT = 'panel:';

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
