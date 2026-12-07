// The recorder (MAS-76, UC-51): an offscreen document, the only place an extension can run a
// MediaRecorder on a tab's stream. The side panel gives it a stream id for the session's tab; it
// records the video (no sound, so the tab keeps playing its own) and, on stop, saves it with the
// session in the local database. One recording at a time; it closes itself once saved.
import { addSessionVideo } from '@/lib/db';
import type { RecorderState, ToRecorder } from '@/lib/messages';

let recorder: MediaRecorder | undefined;
let state: RecorderState | undefined;
let saved: Promise<void> | undefined;

function elapsed() {
  if (!state) return 0;
  return state.paused ? state.elapsed : state.elapsed + Date.now() - state.at;
}

async function start(m: Extract<ToRecorder, { type: 'pinpoint:rec-start' }>) {
  if (recorder) return state;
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
      const file = new Blob(chunks, { type: 'video/webm' });
      void addSessionVideo(m.sessionId, file)
        .finally(done)
        .then(() => window.close());
    };
  });
  // The tab was closed, or the reviewer pressed Chrome's own "Stop sharing".
  stream.getVideoTracks()[0]?.addEventListener('ended', () => r.state !== 'inactive' && r.stop());
  r.start(1000);
  recorder = r;
  state = { sessionId: m.sessionId, tabId: m.tabId, paused: false, elapsed: 0, at: Date.now() };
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
      if (recorder?.state === 'recording' && state) {
        recorder.pause();
        state = { ...state, paused: true, elapsed: elapsed(), at: Date.now() };
      }
      reply(now());
      return;
    case 'pinpoint:rec-resume':
      if (recorder?.state === 'paused' && state) {
        recorder.resume();
        state = { ...state, paused: false, at: Date.now() };
      }
      reply(now());
      return;
    case 'pinpoint:rec-stop':
      if (recorder && recorder.state !== 'inactive') recorder.stop();
      void (saved ?? Promise.resolve()).then(() => reply(undefined));
      return true;
    case 'pinpoint:rec-state':
      reply(recorder?.state === 'inactive' ? undefined : now());
      return;
  }
});
