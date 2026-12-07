// Recording the session's tab (MAS-76, UC-51), shared by the side panel and the background: the
// recorder itself is the offscreen document (entrypoints/offscreen), the only one that holds the
// tab's stream.
import type { RecorderState, ToRecorder } from './messages';

/**
 * Recording is hidden until it works reliably (MAS-229): no record button, no right-click item.
 * ponytail: a constant, not a setting; set it to true to bring the feature back.
 */
export const RECORDING_ENABLED = false;

export const toRecorder = (m: ToRecorder) =>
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

/**
 * Records `tabId` for the session. Chrome lets an extension record a tab only once the reviewer
 * invoked it there: its toolbar icon, its shortcut or its right-click menu. A button in the side
 * panel doesn't count, so the right-click menu's "Record this tab" always works.
 */
export async function startRecording(sessionId: string, tabId: number) {
  // First, while the click still counts as the reviewer's gesture. The id lasts a few seconds.
  const streamId = await browser.tabCapture
    .getMediaStreamId({ targetTabId: tabId })
    .catch((e: Error) => {
      throw /invoked/i.test(e.message)
        ? new Error('right-click the page › Record this tab with Pinpoint.')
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
    tabId,
  })) as RecorderState | { error: string } | undefined;
  if (!r || 'error' in r) throw new Error(r?.error ?? 'The recorder did not answer.');
  return r;
}
