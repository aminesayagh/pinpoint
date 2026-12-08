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
 * A comment being written or a box being recorded on the page: the session can't end meanwhile,
 * or it would be lost (Done in the toolkit, Review done in the panel).
 */
export const captureBusy = storage.defineItem<boolean>('session:pinpoint_capture_busy', {
  fallback: false,
});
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
