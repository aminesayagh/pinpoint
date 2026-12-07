import { useEffect, useRef } from 'react';
import { getSession, listSessions, SESSION_STATUS, setSessionStatus } from '@/lib/db';
import { useLive } from '@/lib/useLive';
import { tabChange, type Watch } from './tabPause';

const shownTab = () =>
  browser.tabs.query({ active: true, currentWindow: true }).then(([t]) => t?.id);

/** Pauses the session in progress while its tab isn't shown, in this panel's window (UC-71). */
export function useTabPause() {
  const sessions = useLive(listSessions).value;
  const inProgress = sessions?.find((s) => s.status === SESSION_STATUS.in_progress)?.id;
  const watch = useRef<Watch>(undefined);
  const current = useRef(inProgress);
  useEffect(() => {
    current.current = inProgress;
  });

  // Each time a session goes in progress (started, resumed, reopened), its tab is the shown one.
  useEffect(() => {
    if (!inProgress) return;
    void shownTab().then((tab) => {
      if (tab !== undefined && current.current === inProgress)
        watch.current = { session: inProgress, tab, held: false };
    });
  }, [inProgress]);

  useEffect(() => {
    // ponytail: tabs only; switching to another browser window doesn't pause.
    let win: number | undefined;
    void browser.windows.getCurrent().then((w) => (win = w.id));
    // One change at a time, each read from the database: a quick back-and-forth, or a pause the
    // reviewer chose a moment ago, is never decided from a stale state. A failed write leaves
    // `held` as it was, so the next tab change tries again.
    let queue = Promise.resolve();
    const step = (fn: () => Promise<void>) => (queue = queue.then(fn).catch(() => {}));
    const onActivated = ({ tabId, windowId }: { tabId: number; windowId: number }) =>
      step(async () => {
        const w = watch.current;
        if (windowId !== win || !w) return;
        const all = await listSessions();
        const active = all.find((s) => s.status === SESSION_STATUS.in_progress)?.id;
        const change = tabChange(w, tabId, active);
        if (change === 'pause') {
          await setSessionStatus(w.session, SESSION_STATUS.paused);
          w.held = true;
        }
        if (change === 'resume') {
          w.held = false;
          // Not if the reviewer ended it, or another session started meanwhile.
          const paused = all.find((s) => s.id === w.session)?.status === SESSION_STATUS.paused;
          if (paused && !active) await setSessionStatus(w.session, SESSION_STATUS.in_progress);
        }
      });
    // Its tab closed: the session pauses, and stays paused.
    const onRemoved = (tabId: number) =>
      step(async () => {
        const w = watch.current;
        if (w?.tab !== tabId) return;
        watch.current = undefined;
        if ((await getSession(w.session))?.status === SESSION_STATUS.in_progress)
          await setSessionStatus(w.session, SESSION_STATUS.paused);
      });
    browser.tabs.onActivated.addListener(onActivated);
    browser.tabs.onRemoved.addListener(onRemoved);
    return () => {
      browser.tabs.onActivated.removeListener(onActivated);
      browser.tabs.onRemoved.removeListener(onRemoved);
    };
  }, []);
}
