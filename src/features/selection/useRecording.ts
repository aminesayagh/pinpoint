// The side panel's side of recording the session's tab (MAS-76, UC-51): it asks Chrome for the
// tab's stream id (a click on Record is the user gesture Chrome requires), opens the recorder
// (entrypoints/offscreen) and keeps it in step with the session: paused with it, and paused while
// the tab shows a site the reviewer hasn't allowed.
import { useEffect, useState } from 'react';
import type { RecorderState, ToRecorder } from '@/lib/messages';
import { hasSiteAccess } from '@/lib/sites';

const toRecorder = (m: ToRecorder) =>
  browser.runtime.sendMessage(m).catch(() => undefined) as Promise<unknown>;

/** The recording in progress, if any: no recorder open, no recording. */
export const recordingState = async () =>
  ((await toRecorder({ type: 'pinpoint:rec-state' })) as RecorderState | undefined) ?? undefined;

/** Stops the recording of this session, if one runs, and waits until its video is saved. */
export async function stopRecording(sessionId: string) {
  if ((await recordingState())?.sessionId === sessionId)
    await toRecorder({ type: 'pinpoint:rec-stop' });
}

async function startRecording(sessionId: string) {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) throw new Error('Open the page to record first.');
  // First, while the click still counts as the reviewer's gesture. The id lasts a few seconds.
  const streamId = await browser.tabCapture.getMediaStreamId({ targetTabId: tab.id });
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

const minutes = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

export function useRecording(sessionId: string, paused: boolean) {
  const [rec, setRec] = useState<RecorderState>();
  const [savedMs, setSavedMs] = useState<number>();
  const [now, setNow] = useState(() => Date.now());
  const [error, setError] = useState<string>();
  const mine = rec?.sessionId === sessionId ? rec : undefined;

  // The panel may have been closed while recording: find the recording again.
  useEffect(() => {
    void recordingState().then(setRec);
  }, []);
  useEffect(() => {
    if (!mine || mine.paused) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [mine]);

  // Paused with the session, and on a site that isn't allowed; resumed when both are fine again.
  useEffect(() => {
    if (!mine) return;
    const sync = async () => {
      const tab = await browser.tabs.get(mine.tabId).catch(() => undefined);
      const hold = paused || !tab?.url || !(await hasSiteAccess(tab.url));
      if (hold === mine.paused) return;
      const next = await toRecorder({ type: hold ? 'pinpoint:rec-pause' : 'pinpoint:rec-resume' });
      setRec(next as RecorderState | undefined);
    };
    void sync();
    const onUpdated = (id: number, change: { url?: string }) =>
      id === mine.tabId && change.url && void sync();
    browser.tabs.onUpdated.addListener(onUpdated);
    return () => browser.tabs.onUpdated.removeListener(onUpdated);
  }, [mine, paused]);

  const elapsed = mine ? mine.elapsed + (mine.paused ? 0 : now - mine.at) : 0;
  return {
    recording: !!mine,
    paused: !!mine?.paused,
    label: mine && `Recording · ${minutes(elapsed)}`,
    saved:
      savedMs !== undefined && `Recording saved · ${Math.max(1, Math.round(savedMs / 60000))} min`,
    error,
    // Someone else's recording (another session) blocks a new one: one tab at a time.
    busy: !!rec && !mine,
    start: () => {
      setError(undefined);
      setSavedMs(undefined);
      startRecording(sessionId).then(setRec, (e: Error) =>
        setError(`Could not record: ${e.message}`),
      );
    },
    stop: () => {
      const ms = elapsed;
      void stopRecording(sessionId).then(() => (setRec(undefined), setSavedMs(ms)));
    },
  };
}
