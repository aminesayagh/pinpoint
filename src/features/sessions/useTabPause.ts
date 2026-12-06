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
    const onActivated = ({ tabId, windowId }: { tabId: number; windowId: number }) => {
      const w = watch.current;
      if (windowId !== win || !w) return;
      const change = tabChange(w, tabId, current.current);
      if (change === 'pause') {
        w.held = true;
        void setSessionStatus(w.session, SESSION_STATUS.paused);
      }
      if (change === 'resume') {
        w.held = false;
        void getSession(w.session).then((s) => {
          if (s?.status === SESSION_STATUS.paused)
            void setSessionStatus(w.session, SESSION_STATUS.in_progress);
        });
      }
    };
    const onRemoved = (tabId: number) => {
      if (watch.current?.tab === tabId) watch.current = undefined; // stays paused
    };
    browser.tabs.onActivated.addListener(onActivated);
    browser.tabs.onRemoved.addListener(onRemoved);
    return () => {
      browser.tabs.onActivated.removeListener(onActivated);
      browser.tabs.onRemoved.removeListener(onRemoved);
    };
  }, []);
}
