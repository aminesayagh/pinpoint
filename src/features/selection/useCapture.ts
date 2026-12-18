// Making a comment (UC-11, UC-14, MAS-289): select on the page, take the screenshot, open the
// comment box, save. Runs in the toolkit's frame on the reviewed tab, so it needs no side panel:
// the frame has the extension's APIs and lives as long as the page. Everything here is about
// its own tab only: the messages of other tabs' pages reach this frame too, and are ignored.
import { i18n } from '#i18n';
import { useCallback, useEffect, useRef, useState } from 'react';
import { addComment as saveNewComment } from '@/lib/db';
import { fromDataUrl } from '@/features/feedback/PastedImages';
import {
  listen,
  stayConnected,
  toExtension,
  toTab,
  type CaptureMode,
  type FromPage,
  type PageContext,
  type RecBoxState,
  type ToPage,
  type View,
  SCREENS,
} from '@/lib/messages';
import { CAPTURE_PORT, contextComment, recBox, takeRequest, views } from '@/lib/store';
import { toBackground } from '@/lib/background';
import { endScreencast, recordBox, type BoxRecording } from './boxRecorder';
import { cropBitmap, type ViewportRect } from './crop';
import { MSG } from '@/lib/messageNames';

type RecCmd = 'pause' | 'resume' | 'save' | 'discard';
type Step = 'idle' | 'selecting' | 'recording' | 'commenting';
type Tab = { id: number; windowId: number };
type Shot = Awaited<ReturnType<typeof cropShot>>;
/** The tab's screenshot, decoded once (MAS-223), and the part of it that shows the page. */
type Source = { bitmap: ImageBitmap; width: number; height: number; page: Promise<Blob> };

/**
 * Decodes the tab's screenshot (a PNG data URL) once. A tab shown at another screen size
 * (MAS-237): Chrome draws the page at the window's top left, at that size; only that part is the
 * page. It is cut and encoded for keeping while the reviewer writes, not before the box opens.
 */
async function readShot(
  dataUrl: string,
  emulated?: { width: number; height: number; tab: number },
) {
  const file = new Blob([Uint8Array.fromBase64(dataUrl.slice(dataUrl.indexOf(',') + 1))], {
    type: 'image/png',
  });
  const bitmap = await createImageBitmap(file);
  if (!emulated)
    return { bitmap, width: bitmap.width, height: bitmap.height, page: Promise.resolve(file) };
  const pixels = bitmap.width / (emulated.tab || bitmap.width); // device pixels per CSS pixel
  const width = Math.min(bitmap.width, Math.round(emulated.width * pixels));
  const height = Math.min(bitmap.height, Math.round(emulated.height * pixels));
  const canvas = new OffscreenCanvas(width, height);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, width, height, 0, 0, width, height);
  return { bitmap, width, height, page: canvas.convertToBlob({ type: 'image/png' }) };
}

/** The selected element, cut out of the tab's screenshot; with the page's, kept for recropping. */
async function cropShot(shot: Promise<Source>, rect: ViewportRect, viewportWidth: number) {
  const s = await shot;
  return {
    ...(await cropBitmap(s.bitmap, s.width, s.height, rect, viewportWidth)),
    page: await s.page,
  };
}

/**
 * While a comment holds something or a box is recorded, the tab is marked busy (captureBusy):
 * ending the session would lose it. A port to the background clears the mark if this page goes
 * (closed, reloaded) without saying so. The background sleeps after ~30 s idle and drops the port:
 * it is made again while still busy, which wakes it.
 */
function useBusyMark(tab: Tab | undefined, busy: boolean) {
  useEffect(() => {
    if (!tab || !busy) return;
    // Marked again at each reconnect: the background clears the mark when the old port goes.
    const close = stayConnected(
      CAPTURE_PORT,
      () => void toBackground('setBusy', true).catch(() => {}),
    );
    return () => {
      close();
      void toBackground('setBusy', false).catch(() => {});
    };
  }, [tab, busy]);
}

export function useCapture(tab: Tab | undefined, sessionId: string | undefined) {
  const [step, setStep] = useState<Step>('idle');
  const stepRef = useRef<Step>('idle');
  const go = (s: Step) => {
    stepRef.current = s;
    setStep(s);
  };
  const [error, setError] = useState<string>();
  // The comment being written: where it was taken, and whether it holds text or a recording.
  const context = useRef<PageContext>(undefined);
  const [written, setWritten] = useState(false);
  const [recorded, setRecorded] = useState(false); // a video waits in the box
  const mode = useRef<CaptureMode>('area');
  // The same, for the toolkit to show its tool chosen until the capture ends.
  const [tool, setTool] = useState<CaptureMode>('area');
  // The cropped screenshot is made after the box is shown; saving waits for it.
  const shotPromise = useRef<Promise<Shot | undefined>>(Promise.resolve(undefined));
  // The raw screenshot, to cut again if the reviewer resizes the rectangle while writing.
  const rawShot = useRef<Promise<Source>>(undefined);
  const screen = useRef<View['screen']>(undefined);
  // MAS-239: the box recording in progress, and the video it gave, saved with the comment.
  const rec = useRef<{
    recording: BoxRecording;
    rect: ViewportRect;
    context: PageContext;
    shot?: Promise<Source>;
    state: RecBoxState;
  }>(undefined);
  const video = useRef<Blob>(undefined);
  // The toolkit's Pause, Resume and Save: from this frame, which doesn't hear its own messages.
  const recCmd = useRef<(cmd: RecCmd) => void>(() => {});
  const tabRef = useRef(tab);
  const sessionRef = useRef(sessionId);
  useEffect(() => {
    tabRef.current = tab;
    sessionRef.current = sessionId;
  }, [tab, sessionId]);

  // An empty box loses nothing: it doesn't count, unless it holds a recording.
  const busy = step === 'recording' || (step === 'commenting' && (written || recorded));
  useBusyMark(tab, busy);

  // Answers undefined when there is no tab, or Pinpoint isn't on its page.
  const toPage = useCallback(
    (m: ToPage) => (tabRef.current ? toTab(tabRef.current.id, m) : Promise.resolve(undefined)),
    [],
  );

  const start = useCallback(
    async (m: CaptureMode = 'area') => {
      if (!tabRef.current || stepRef.current !== 'idle') return;
      setError(undefined);
      try {
        await toPage({ type: MSG.selectStart, mode: m });
        mode.current = m;
        setTool(m);
        go('selecting');
      } catch (e) {
        setError(i18n.t('capture.startFailed', [(e as Error).message]));
      }
    },
    [toPage],
  );

  // A box recording left by this tab's previous page (the frame went with it, mid-recording): the
  // bar would show it running forever. It ends, thrown away.
  useEffect(() => {
    if (!tab) return;
    void recBox(tab.id)
      .getValue()
      .then((stale) => {
        if (!stale || rec.current) return;
        void recBox(tab.id).removeValue();
        void toTab(tab.id, { type: MSG.recBoxEnd });
        void endScreencast(tab.id);
      });
  }, [tab]);

  // A capture asked from elsewhere (the shortcuts, the right-click menu, the side panel's +) for
  // this tab. Not while one is being selected, recorded or written: dropped, not kept for later.
  useEffect(() => {
    if (!tab || !sessionId) return;
    const item = contextComment(tab.id);
    const take = async () => {
      const request = await takeRequest(item);
      if (request && stepRef.current === 'idle') void start(request.mode);
    };
    void take();
    return item.watch(() => void take());
  }, [tab, sessionId, start]);

  useEffect(() => {
    if (!tab) return;
    const tabId = tab.id; // for the functions below, where `tab` isn't narrowed
    const idle = () => {
      context.current = undefined;
      // Its decoded screenshot is let go (the cropped one is saved, or not needed).
      void rawShot.current?.then(
        (s) => s.bitmap.close(),
        () => {},
      );
      rawShot.current = undefined;
      video.current = undefined; // never another comment's
      setWritten(false);
      setRecorded(false);
      go('idle');
    };

    async function save(text: string, images: Blob[]) {
      const c = context.current;
      const session = sessionRef.current;
      if (!c || !session) throw new Error(i18n.t('capture.changed'));
      const shot = await shotPromise.current;
      const { element, page_url, page_title, viewport_width, viewport_height } = c;
      await saveNewComment(
        {
          session_id: session,
          content: { text },
          element,
          page_url,
          page_title,
          metadata: { viewport_width, viewport_height, screen: screen.current },
        },
        shot?.image_blob,
        shot?.page,
        images,
        video.current,
      );
      setError(undefined);
      idle(); // the new pin on the page shows it's saved
    }

    /** The comment box, then the crop of the screenshot while the reviewer types. */
    async function compose(
      shot: Promise<Source> | undefined,
      rect: ViewportRect,
      ctx: PageContext,
      failed: (e: unknown) => undefined = () => undefined,
    ) {
      // Right away, the comment box: it can no longer end up in the screenshot.
      await toPage({ type: MSG.selectStop, boxNext: true }).catch(() => {});
      // A recorded box keeps the size it was recorded at: no handles.
      const fixed = !!video.current;
      if ((await toPage({ type: MSG.compose, fixed }).catch(() => false)) !== true) {
        setError(i18n.t('capture.boxFailed'));
        return idle();
      }
      context.current = ctx;
      rawShot.current = shot;
      shotPromise.current = shot
        ? cropShot(shot, rect, ctx.viewport_width).catch(failed)
        : Promise.resolve(undefined);
      setRecorded(fixed);
      go('commenting');
      // MAS-263: while the box is open, nothing else can be done: no side panel (its Send, Review
      // done, Back), no toolkit (hidden by the page). Nothing can end the session under it.
      if (tab) void toExtension({ type: MSG.panelClose, windowId: tab.windowId });
    }

    const onMessage = (
      m: FromPage,
      sender: Browser.runtime.MessageSender,
      reply: (answer: unknown) => void,
    ) => {
      // MAS-239: the toolkit's Pause, Resume and Save, and Esc on the page, for this recording.
      if (m.type === MSG.recBoxCmd) return recCommand(m.cmd);
      // Text or images written, or all removed: whether ending would lose something.
      if (m.type === MSG.composeWritten) {
        if (stepRef.current === 'commenting') setWritten(m.written);
        return;
      }
      // Resized while writing: saved with this rectangle, and its screenshot cut again from the
      // one taken at capture (where the element stood then, plus the new offsets).
      if (m.type === MSG.composeArea) {
        const c = context.current;
        const el = c?.element;
        if (stepRef.current !== 'commenting' || !c || !el) return;
        context.current = { ...c, element: { ...el, area: m.area } };
        if (rawShot.current) {
          const rect = {
            x: el.x + m.area.x,
            y: el.y + m.area.y,
            width: m.area.width,
            height: m.area.height,
          };
          shotPromise.current = cropShot(rawShot.current, rect, c.viewport_width).catch(
            () => undefined,
          );
        }
        return;
      }
      if (m.type === MSG.composeCancel) {
        if (stepRef.current !== 'commenting') return;
        setError(undefined);
        return idle();
      }
      // The comment box waits for this answer before closing: true once the comment is stored,
      // else why not. On a failure the capture goes on, so the box can try again with its text.
      if (m.type === MSG.composeSave) {
        if (stepRef.current !== 'commenting') {
          reply('the comment box is no longer part of a capture');
          return;
        }
        void Promise.all((m.images ?? []).map(fromDataUrl))
          .then((images) => save(m.text, images))
          .then(
            () => reply(true),
            (e: Error) => reply(e.message),
          );
        return true; // answers later
      }
      if (m.type === MSG.selectCancelled) {
        if (stepRef.current === 'selecting') go('idle');
        return;
      }
      if (m.type !== MSG.selected || stepRef.current !== 'selecting' || !sender.tab) return;
      const { windowId } = sender.tab;
      // The size the toolkit emulates on the tab, saved with the comment.
      const shown = views.getValue().then(
        (v) => v[tab.id]?.screen,
        () => undefined,
      );
      void shown.then((s) => (screen.current = s));
      void (async () => {
        const failed = (e: unknown) => {
          // A failed screenshot must not cost the comment.
          setError(i18n.t('capture.shotFailed', [(e as Error).message]));
          return undefined;
        };
        // 1. The raw screenshot, while nothing of Pinpoint is on the page. Decoded (and, at an
        // emulated size, cut) while the box opens: nothing waits for it but the saving (MAS-223).
        const dataUrl = await shootReviewedTab(tab.id, windowId).catch(failed);
        let shot: Promise<Source> | undefined;
        if (dataUrl) {
          const size = await shown;
          const emulated = size && {
            ...SCREENS[size],
            tab: (await browser.tabs.get(tab.id).catch(() => undefined))?.width ?? 0,
          };
          shot = readShot(dataUrl, emulated);
          shot.catch(() => {}); // a recording thrown away never reads it
        }
        // MAS-239: the box is recorded first; Save opens the comment box (the screenshot, taken
        // before, is the comment's thumbnail).
        if (mode.current === 'record') {
          await toPage({ type: MSG.selectStop }).catch(() => {});
          try {
            const recording = await recordBox(tab.id, m.rect);
            const state: RecBoxState = { paused: false, elapsed: 0, at: Date.now() };
            rec.current = { recording, rect: m.rect, context: m.context, shot, state };
            await recBox(tab.id).setValue(state);
            void toPage({ type: MSG.recBox, rect: m.rect }).catch(() => {});
            go('recording');
          } catch (e) {
            setError(i18n.t('capture.recordFailed', [(e as Error).message]));
            idle();
          }
          return;
        }
        await compose(shot, m.rect, m.context, failed);
      })();
    };

    /**
     * Chrome only captures the tab shown in the window: if the reviewer switched tabs since the
     * click, that is another page. Checked before and after, as the switch can come during.
     */
    async function shootReviewedTab(tabId: number, windowId: number) {
      const shown = async () =>
        (await browser.tabs.query({ active: true, windowId }))[0]?.id === tabId;
      const wrong = new Error(i18n.t('capture.otherTab'));
      if (!(await shown())) throw wrong;
      const shot = await browser.tabs.captureVisibleTab(windowId, { format: 'png' });
      if (!(await shown())) throw wrong;
      return shot;
    }

    function recCommand(cmd: RecCmd) {
      const r = rec.current;
      if (!r) return;
      if (cmd === 'save' || cmd === 'discard') {
        rec.current = undefined;
        void recBox(tabId).removeValue();
        void toPage({ type: MSG.recBoxEnd }).catch(() => {});
        if (cmd === 'discard') {
          r.recording.discard();
          return idle();
        }
        return void r.recording.stop().then(
          (blob) => {
            video.current = blob;
            return compose(r.shot, r.rect, r.context);
          },
          (e: Error) => {
            setError(i18n.t('capture.recordingNotSaved', [e.message]));
            idle();
          },
        );
      }
      const s = r.state;
      if (cmd === 'pause' && !s.paused) {
        r.recording.pause();
        r.state = { ...s, paused: true, elapsed: s.elapsed + Date.now() - s.at, at: Date.now() };
      } else if (cmd === 'resume' && s.paused) {
        r.recording.resume();
        r.state = { ...s, paused: false, at: Date.now() };
      }
      void recBox(tabId).setValue(r.state);
    }

    recCmd.current = recCommand;
    return listen(onMessage, { tab: tab.id }); // this tab's page only
  }, [tab, toPage]);

  // The session left (ended from the side panel, another one opened): the box on the page would
  // save into a session no longer in progress, and a recording would run for nothing.
  const prevSession = useRef(sessionId);
  useEffect(() => {
    if (prevSession.current === sessionId) return;
    prevSession.current = sessionId;
    if (stepRef.current === 'commenting') void toPage({ type: MSG.composeClose }).catch(() => {});
    if (stepRef.current === 'selecting') void toPage({ type: MSG.selectStop }).catch(() => {});
    if (rec.current) {
      rec.current.recording.discard();
      rec.current = undefined;
      if (tab) void recBox(tab.id).removeValue();
      void toPage({ type: MSG.recBoxEnd }).catch(() => {});
    }
    context.current = undefined;
    video.current = undefined;
    setWritten(false);
    setRecorded(false);
    go('idle');
  }, [sessionId, toPage, tab]);

  return {
    step,
    /** The tool of the capture in progress; meaningless while `step` is idle. */
    tool,
    error,
    clearError: () => setError(undefined),
    start,
    recCommand: (cmd: RecCmd) => recCmd.current(cmd),
  };
}
