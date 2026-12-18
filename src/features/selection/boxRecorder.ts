// Recording a box of the page (MAS-239), in the side panel. Chrome's debugger streams images of
// the tab as it is drawn (Page.startScreencast: no extra click needed, unlike tab capture, which
// a click in the toolkit doesn't allow). Each image is cut to the box on a canvas, and the canvas
// is recorded as a WebM video. Chrome shows its yellow "debugging" bar while it runs. No sound;
// the frame rate follows the page: a new image comes only when something on it changes.
import type { ViewportRect } from './crop';
import { views as viewsItem } from '@/lib/store';

export interface BoxRecording {
  pause(): void;
  resume(): void;
  /** Ends it and gives the video. */
  stop(): Promise<Blob>;
  /** Ends it and throws the video away. */
  discard(): void;
}

const target = (tabId: number) => ({ tabId });

/** Starts recording `box` (in the tab's viewport, CSS px) of `tabId`. */
export async function recordBox(tabId: number, box: ViewportRect): Promise<BoxRecording> {
  // Attached already when the toolkit emulates a size: kept attached after.
  const fresh = await browser.debugger.attach(target(tabId), '1.3').then(
    () => true,
    (e: Error) => {
      if (!/already attached/i.test(e.message)) throw e;
      return false;
    },
  );
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  let drawn = false;
  // The recorder starts on the first image, once the canvas has the box's size: started on the
  // canvas's default 300×150, the video would begin blank, at the wrong size.
  let firstFrame!: () => void;
  const first = new Promise<void>((done) => (firstFrame = done));
  // One image at a time, in order: decoded side by side, an older one could be drawn last.
  let drawing = Promise.resolve();

  const onEvent = (source: { tabId?: number }, method: string, params?: object) => {
    if (source.tabId !== tabId || method !== 'Page.screencastFrame') return;
    const frame = params as { data: string; sessionId: number; metadata: { deviceWidth: number } };
    // Acknowledged at once, or Chrome sends no more images.
    void browser.debugger
      .sendCommand(target(tabId), 'Page.screencastFrameAck', { sessionId: frame.sessionId })
      .catch(() => {});
    // Decoded straight from its bytes (MAS-223), not through a data URL fetched back.
    drawing = drawing
      .then(() => createImageBitmap(new Blob([Uint8Array.fromBase64(frame.data)])))
      .then((image) => {
        // The image is the viewport in device pixels: the box, scaled to it.
        const scale = image.width / frame.metadata.deviceWidth;
        const w = Math.max(1, Math.round(box.width * scale));
        const h = Math.max(1, Math.round(box.height * scale));
        if (!drawn) Object.assign(canvas, { width: w, height: h });
        ctx.drawImage(image, box.x * scale, box.y * scale, w, h, 0, 0, canvas.width, canvas.height);
        image.close();
        drawn = true;
        firstFrame();
      })
      .catch(() => {});
  };
  browser.debugger.onEvent.addListener(onEvent);
  // MAS-223: lighter images, as the computer has to encode, send and decode each one. Every other
  // paint (up to 30 a second, what the video keeps anyway), at most twice the window's CSS size (a
  // sharp screen stays sharp; an emulated phone, drawn at 3×, is shrunk), and at 80% quality.
  const tab = await browser.tabs.get(tabId).catch(() => undefined);
  try {
    await browser.debugger.sendCommand(target(tabId), 'Page.startScreencast', {
      format: 'jpeg',
      quality: 80,
      everyNthFrame: 2,
      ...(tab?.width && tab.height && { maxWidth: tab.width * 2, maxHeight: tab.height * 2 }),
    });
  } catch (e) {
    browser.debugger.onEvent.removeListener(onEvent);
    if (fresh) await browser.debugger.detach(target(tabId)).catch(() => {});
    throw e;
  }

  // Chrome sends an image as the screencast starts; a still page may take a moment.
  await Promise.race([first, new Promise((done) => setTimeout(done, 2000))]);
  const chunks: Blob[] = [];
  const recorder = new MediaRecorder(canvas.captureStream(30), { mimeType: 'video/webm' });
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  recorder.start(1000);

  async function end() {
    browser.debugger.onEvent.removeListener(onEvent);
    await endScreencast(tabId, fresh);
  }
  return {
    pause: () => recorder.state === 'recording' && recorder.pause(),
    resume: () => recorder.state === 'paused' && recorder.resume(),
    stop: () =>
      new Promise<Blob>((done) => {
        const video = () => done(new Blob(chunks, { type: 'video/webm' }));
        void end();
        // Stopped already (an error of the encoder): the video recorded so far.
        if (recorder.state === 'inactive') return video();
        recorder.onstop = video;
        recorder.stop();
      }),
    discard: () => {
      if (recorder.state !== 'inactive') recorder.stop();
      void end();
    },
  };
}

/**
 * Ends the screencast on `tabId` and lets go of the tab, unless the toolkit still emulates a size
 * on it. `fresh`: attached for this recording.
 */
export async function endScreencast(tabId: number, fresh = true) {
  await browser.debugger.sendCommand(target(tabId), 'Page.stopScreencast').catch(() => {});
  const views = await viewsItem.getValue();
  if (fresh && !views?.[tabId]) await browser.debugger.detach(target(tabId)).catch(() => {});
}
