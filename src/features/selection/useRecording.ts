// The side panel's side of recording the session's tab (MAS-76, UC-51): it asks Chrome for the
// tab's stream id (a click on Record is the user gesture Chrome requires), opens the recorder
// (entrypoints/offscreen) and keeps it in step with the session: paused while it isn't the one
// shown, and while the tab shows a site the reviewer hasn't allowed. One button starts it, pauses
// it and resumes it (MAS-229); sending the session stops it.
import { useEffect, useState } from 'react';
import type { FromRecorder, RecorderState, ToRecorder } from '@/lib/messages';
import { hasSiteAccess } from '@/lib/sites';

const toRecorder = (m: ToRecorder) =>
  browser.runtime.sendMessage(m).catch(() => undefined) as Promise<unknown>;

/** The recording in progress, if any: no recorder open, no recording. */
export const recordingState = async () =>
  ((await toRecorder({ type: 'pinpoint:rec-state' })) as RecorderState | undefined) ?? undefined;

/** Stops the recording of this session, if one runs, and waits until its video is saved. */
export async function stopRecording(sessionId: string) {
  if ((await recordingState())?.sessionId !== sessionId) return;
  const r = (await toRecorder({ type: 'pinpoint:rec-stop' })) as { error: string } | undefined;
  if (r?.error) throw new Error(r.error);
}

/**
 * The session is no longer shown (back to the list): its recording waits, as on a site that isn't
 * allowed. Opening the session again resumes it, unless the reviewer paused it.
 */
export async function holdRecording(sessionId: string) {
  if ((await recordingState())?.sessionId === sessionId)
    await toRecorder({ type: 'pinpoint:rec-pause' });
}

async function startRecording(sessionId: string) {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) throw new Error('Open the page to record first.');
  // First, while the click still counts as the reviewer's gesture. The id lasts a few seconds.
  const streamId = await browser.tabCapture
    .getMediaStreamId({ targetTabId: tab.id })
    .catch((e: Error) => {
      // Chrome may want the extension opened on this very tab first (untested from the panel).
      throw /invoked/i.test(e.message)
        ? new Error('click the Pinpoint icon in the toolbar on this tab, then Record again.')
        : e;
    });
  // One tab at a time: another session's recording stops and keeps its video for that session.
  const other = await recordingState();
  if (other && other.sessionId !== sessionId) await stopRecording(other.sessionId);
  const contexts = await browser.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
  if (!contexts.length)
    await browser.offscreen.createDocument({
      url: '/offscreen.html',
      reasons: ['USER_MEDIA'],
      justification: 'Records the reviewed tab while the reviewer asks for it.',
    });
  const r = (await toRecorder({
    type: 'pinpoint:rec-start',
    streamId,
    sessionId,
    tabId: tab.id,
  })) as RecorderState | { error: string } | undefined;
  if (!r || 'error' in r) throw new Error(r?.error ?? 'The recorder did not answer.');
  return r;
}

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
    const onEnded = (m: FromRecorder) => {
      if (m?.type !== 'pinpoint:recording-ended') return;
      setRec(undefined);
      if (m.sessionId === sessionId && m.error) setError(m.error);
    };
    browser.runtime.onMessage.addListener(onEnded);
    return () => browser.runtime.onMessage.removeListener(onEnded);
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
      const next = await toRecorder({ type: hold ? 'pinpoint:rec-pause' : 'pinpoint:rec-resume' });
      setRec(next as RecorderState | undefined);
    };
    void sync();
    const onUpdated = (id: number, change: { url?: string }) =>
      id === mine.tabId && change.url && void sync();
    browser.tabs.onUpdated.addListener(onUpdated);
    return () => browser.tabs.onUpdated.removeListener(onUpdated);
  }, [mine, paused]);

  // `now` ticks once a second: right after a start or a resume it can still be older than `at`.
  const elapsed = mine ? mine.elapsed + (mine.paused ? 0 : Math.max(0, now - mine.at)) : 0;
  const byReviewer = (type: 'pinpoint:rec-pause' | 'pinpoint:rec-resume') =>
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
      startRecording(sessionId).then(setRec, (e: Error) =>
        setError(`Could not record: ${e.message}`),
      );
    },
    pause: () => byReviewer('pinpoint:rec-pause'),
    // On a site that isn't allowed, it lets go of the pause without recording that site.
    resume: () =>
      void (mine ? mustHold(mine.tabId, paused) : Promise.resolve(false)).then((keepPaused) =>
        toRecorder({ type: 'pinpoint:rec-resume', byReviewer: true, keepPaused }).then((r) =>
          setRec(r as RecorderState | undefined),
        ),
      ),
  };
}
