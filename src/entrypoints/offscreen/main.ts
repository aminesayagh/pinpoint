// The recorder (MAS-76, UC-51): an offscreen document, the only place an extension can run a
// MediaRecorder on a tab's stream. The side panel gives it a stream id for the session's tab; it
// records the video (no sound, so the tab keeps playing its own) and, on stop, saves it with the
// session in the local database. One recording at a time; it closes itself once saved. Pausing
// is decided outside: by the panel (the session) and the background (the tab's site).
import { addSessionVideo } from '@/lib/db';
import type { FromRecorder, RecorderState, ToRecorder } from '@/lib/messages';

let recorder: MediaRecorder | undefined;
let state: RecorderState | undefined;
/** The save of the last recording: undefined once done, or its error. */
let saved: Promise<string | undefined> | undefined;

function elapsed() {
  if (!state) return 0;
  return state.paused ? state.elapsed : state.elapsed + Date.now() - state.at;
}

async function start(m: Extract<ToRecorder, { type: 'pinpoint:rec-start' }>) {
  if (recorder) return state; // one at a time: the one running
  const stream = await navigator.mediaDevices.getUserMedia({
    video: {
      // Chrome's tab capture constraints, not in the standard types.
      mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: m.streamId },
    } as MediaTrackConstraints,
  });
  // ponytail: the chunks stay in memory until stop; long sessions grow it. Save per chunk if needed.
  const chunks: Blob[] = [];
  const r = new MediaRecorder(stream, { mimeType: 'video/webm' });
  r.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  saved = new Promise((done) => {
    r.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      recorder = undefined;
      state = undefined;
      addSessionVideo(m.sessionId, new Blob(chunks, { type: 'video/webm' })).then(
        () => done(undefined),
        (e: Error) => done(`The recording couldn't be saved: ${e.message}`),
      );
    };
  });
  void saved.then((error) => {
    // Tells the panel, which may be showing a running recording (the tab was closed, or the
    // reviewer pressed Chrome's own "Stop sharing"), then closes this document.
    const ended: FromRecorder = { type: 'pinpoint:recording-ended', sessionId: m.sessionId, error };
    void browser.runtime
      .sendMessage(ended)
      .catch(() => {})
      // Not if a new recording started meanwhile, in this same document.
      .finally(() => setTimeout(() => !recorder && window.close(), 500));
  });
  stream.getVideoTracks()[0]?.addEventListener('ended', () => r.state !== 'inactive' && r.stop());
  r.start(1000);
  recorder = r;
  state = {
    sessionId: m.sessionId,
    tabId: m.tabId,
    paused: false,
    held: false,
    elapsed: 0,
    at: Date.now(),
  };
  return state;
}

browser.runtime.onMessage.addListener((message: ToRecorder, _sender, reply) => {
  if (!message?.type?.startsWith('pinpoint:rec-')) return;
  const now = () => state && { ...state, elapsed: elapsed(), at: Date.now() };
  switch (message.type) {
    case 'pinpoint:rec-start':
      start(message).then(reply, (e: Error) => reply({ error: e.message }));
      return true;
    case 'pinpoint:rec-pause':
      if (state && message.byReviewer) state = { ...state, held: true };
      if (recorder?.state === 'recording' && state) {
        recorder.pause();
        state = { ...state, paused: true, elapsed: elapsed(), at: Date.now() };
      }
      reply(now());
      return;
    case 'pinpoint:rec-resume':
      if (state && message.byReviewer) state = { ...state, held: false };
      // Only the reviewer resumes their own pause.
      if (recorder?.state === 'paused' && state && !state.held && !message.keepPaused) {
        recorder.resume();
        state = { ...state, paused: false, at: Date.now() };
      }
      reply(now());
      return;
    case 'pinpoint:rec-stop':
      if (recorder && recorder.state !== 'inactive') recorder.stop();
      void (saved ?? Promise.resolve(undefined)).then((error) => reply(error && { error }));
      return true;
    case 'pinpoint:rec-state':
      reply(now());
      return;
  }
});
