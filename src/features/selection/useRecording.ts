// The side panel's side of recording the session's tab (MAS-76, UC-51): it asks Chrome for the
// tab's stream id (a click on Record is the user gesture Chrome requires), opens the recorder
// (entrypoints/offscreen) and keeps it in step with the session: paused while it isn't the one
// shown, and while the tab shows a site the reviewer hasn't allowed. One button starts it, pauses
// it and resumes it (MAS-229); sending the session stops it.
import { i18n } from '#i18n';
import { useEffect, useState } from 'react';
import { listen, type FromRecorder, type RecorderState } from '@/lib/messages';
import { recordingState, startRecording, toRecorder } from '@/lib/recorder';
import { hasSiteAccess } from '@/lib/sites';
import { allowedSites } from '@/lib/store';
import { MSG } from '@/lib/messageNames';

export { holdRecording, recordingState, stopRecording } from '@/lib/recorder';

/** A recording waits while its session isn't shown, or its tab shows a site that isn't allowed. */
async function mustHold(tabId: number, sessionPaused: boolean) {
  const tab = await browser.tabs.get(tabId).catch(() => undefined);
  return sessionPaused || !tab?.url || !(await hasSiteAccess(tab.url));
}

const minutes = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

export function useRecording(sessionId: string, paused: boolean) {
  const [rec, setRec] = useState<RecorderState>();
  const [now, setNow] = useState(() => Date.now());
  const [error, setError] = useState<string>();
  const mine = rec?.sessionId === sessionId ? rec : undefined;

  // The panel may have been closed while recording: find the recording again.
  useEffect(() => {
    void recordingState().then(setRec);
  }, []);
  // It may end by itself: the tab closed, or Chrome's own "Stop sharing".
  useEffect(() => {
    return listen<FromRecorder>((m) => {
      // Started from the right-click menu: show it here too.
      if (m?.type === MSG.recordingStarted) return void recordingState().then(setRec);
      if (m?.type !== MSG.recordingEnded) return;
      setRec(undefined);
      if (m.sessionId === sessionId && m.error)
        setError(m.unsaved ? i18n.t('capture.recordingNotSaved', [m.error]) : m.error);
    });
  }, [sessionId]);
  useEffect(() => {
    if (!mine || mine.paused) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [mine]);

  // Paused with the session, and on a site that isn't allowed; resumed when both are fine again.
  useEffect(() => {
    if (!mine) return;
    const sync = async () => {
      const hold = await mustHold(mine.tabId, paused);
      if (mine.held || hold === mine.paused) return; // the reviewer's own pause stays
      const next = await toRecorder({ type: hold ? MSG.recPause : MSG.recResume });
      setRec(next as RecorderState | undefined);
    };
    void sync();
    const onUpdated = (id: number, change: { url?: string }) =>
      id === mine.tabId && change.url && void sync();
    browser.tabs.onUpdated.addListener(onUpdated);
    // MAS-300: a site removed or allowed again in Settings, or Chrome's grant taken back.
    const onAccess = () => void sync();
    const unwatch = allowedSites.watch(onAccess);
    browser.permissions.onRemoved.addListener(onAccess);
    return () => {
      browser.tabs.onUpdated.removeListener(onUpdated);
      unwatch();
      browser.permissions.onRemoved.removeListener(onAccess);
    };
  }, [mine, paused]);

  // `now` ticks once a second: right after a start or a resume it can still be older than `at`.
  const elapsed = mine ? mine.elapsed + (mine.paused ? 0 : Math.max(0, now - mine.at)) : 0;
  const byReviewer = (type: typeof MSG.recPause | typeof MSG.recResume) =>
    void toRecorder({ type, byReviewer: true }).then((r) => setRec(r as RecorderState | undefined));
  return {
    recording: !!mine,
    paused: !!mine?.paused,
    /** Paused from the button: the button resumes it. */
    held: !!mine?.held,
    time: minutes(elapsed),
    error,
    // A recording of another session is stopped, and its video kept, when this one starts.
    busy: false,
    start: () => {
      setError(undefined);
      void browser.tabs
        .query({ active: true, currentWindow: true })
        .then(([tab]) => {
          if (!tab?.id) throw new Error(i18n.t('recording.openPage'));
          return startRecording(sessionId, tab.id);
        })
        .then(setRec, (e: Error) => setError(i18n.t('capture.recordFailed', [e.message])));
    },
    pause: () => byReviewer(MSG.recPause),
    // On a site that isn't allowed, it lets go of the pause without recording that site.
    resume: () =>
      void (mine ? mustHold(mine.tabId, paused) : Promise.resolve(false)).then((keepPaused) =>
        toRecorder({ type: MSG.recResume, byReviewer: true, keepPaused }).then((r) =>
          setRec(r as RecorderState | undefined),
        ),
      ),
  };
}

/**
 * The session recording as the toolkit shows it (MAS-289): its time, and the reviewer's pause and
 * resume. Starting stays in the side panel and the right-click menu: Chrome lets a recording start
 * only from them. Read from the recorder each second, which also ticks the time; it may be paused
 * from the panel or the background.
 * ponytail: polling, as the recorder tells nobody of its changes; a broadcast if it ever matters.
 */
export function useSessionRecording(sessionId: string | undefined, enabled: boolean) {
  const [rec, setRec] = useState<RecorderState>();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled || !sessionId) return;
    const read = () =>
      void recordingState().then((r) => {
        setRec(r?.sessionId === sessionId ? r : undefined);
        setNow(Date.now());
      });
    read();
    const t = setInterval(read, 1000);
    return () => {
      clearInterval(t);
      setRec(undefined);
    };
  }, [sessionId, enabled]);
  if (!rec) return undefined;
  const set = (r: unknown) => setRec(r as RecorderState | undefined);
  return {
    paused: rec.paused,
    held: rec.held,
    time: minutes(rec.elapsed + (rec.paused ? 0 : Math.max(0, now - rec.at))),
    pause: () => void toRecorder({ type: MSG.recPause, byReviewer: true }).then(set),
    // On a site that isn't allowed, it lets go of the pause without recording that site.
    resume: () =>
      void mustHold(rec.tabId, false).then((keepPaused) =>
        toRecorder({ type: MSG.recResume, byReviewer: true, keepPaused }).then(set),
      ),
  };
}
