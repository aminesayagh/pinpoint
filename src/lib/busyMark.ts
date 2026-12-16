// The "something unsaved" mark (captureBusy), held while `busy` (MAS-263): the comment box's
// capture, a comment edited in its card, or one edited in the side panel. Ending, leaving and
// sending the session wait while any is held.
import { useEffect, useState } from 'react';
import { toBackground } from './background';
import { stayConnected } from './messages';
import type { BusySource } from './busy';
import { CAPTURE_PORT } from './store';

/**
 * A port to the background clears the mark if this page or panel goes without saying so. The
 * background sleeps after ~30 s idle and drops the port: it is made again while still busy, which
 * wakes it, and the mark is said again.
 */
export function useBusyMark(busy: boolean, source: BusySource) {
  // The side panel has no tab: the background marks its window. A page's frame is marked by its
  // tab, whatever this says (-1: unknown).
  const [windowId, setWindowId] = useState<number>();
  useEffect(() => {
    void browser.windows.getCurrent().then(
      (w) => setWindowId(w.id ?? -1),
      () => setWindowId(-1),
    );
  }, []);
  useEffect(() => {
    if (!busy || windowId === undefined) return;
    const say = (b: boolean) =>
      void toBackground('setBusy', { busy: b, source, windowId }).catch(() => {});
    const close = stayConnected(`${CAPTURE_PORT}${source}:${windowId}`, () => say(true));
    return () => {
      close();
      say(false);
    };
  }, [busy, source, windowId]);
}
