// Making a comment (UC-11, UC-14, MAS-289): select on the page, take the screenshot, open the
// comment box, save. Runs in the toolkit's frame on the reviewed tab, so it needs no side panel:
// the frame has the extension's APIs and lives as long as the page. Everything here is about
// its own tab only: the messages of other tabs' pages reach this frame too, and are ignored.
import { useCallback, useEffect, useRef, useState } from 'react';
import { addComment as saveNewComment } from '@/lib/db';
import { fromDataUrl } from '@/features/feedback/PastedImages';
import {
  listen,
  toTab,
  type CaptureMode,
  type FromPage,
  type PageContext,
  type RecBoxState,
  type ToPage,
  type View,
} from '@/lib/messages';
import { CAPTURE_PORT, contextComment, recBox, views } from '@/lib/store';
import { toBackground } from '@/lib/background';
import { endScreencast, recordBox, type BoxRecording } from './boxRecorder';
import { cropScreenshot, type ViewportRect } from './crop';

type RecCmd = 'pause' | 'resume' | 'save' | 'discard';
type Step = 'idle' | 'selecting' | 'recording' | 'commenting';
type Tab = { id: number; windowId: number };
type Shot = Awaited<ReturnType<typeof cropShot>>;

/** The selected element, cut out of a screenshot (data URL) of the tab. */
async function cropShot(dataUrl: string, rect: ViewportRect, viewportWidth: number) {
  const page = await (await fetch(dataUrl)).blob();
  return { ...(await cropScreenshot(page, rect, viewportWidth)), page };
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
    void toBackground('setBusy', true).catch(() => {});
    let port: Browser.runtime.Port | undefined;
    let stopped = false;
    const connect = () => {
      if (stopped) return;
      try {
        port = browser.runtime.connect({ name: CAPTURE_PORT });
        port.onDisconnect.addListener(() => setTimeout(connect, 100));
      } catch {
        // The extension was reloaded: this frame goes with it.
      }
    };
    connect();
    return () => {
      stopped = true;
      port?.disconnect();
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
  const rawShot = useRef<string>(undefined);
  const screen = useRef<View['screen']>(undefined);
  // MAS-239: the box recording in progress, and the video it gave, saved with the comment.
  const rec = useRef<{
    recording: BoxRecording;
    rect: ViewportRect;
    context: PageContext;
    dataUrl?: string;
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
        await toPage({ type: 'pinpoint:select-start', mode: m });
        mode.current = m;
        setTool(m);
        go('selecting');
      } catch (e) {
        setError(`Could not start selecting: ${(e as Error).message}`);
      }
    },
    [toPage],
  );

  // A box recording left by this tab's previous page (the frame went with it, mid-recording): the
  // bar would show it running forever. It ends, thrown away. Same for a tab that no longer exists.
  useEffect(() => {
    if (!tab) return;
    void recBox.getValue().then(async (stale) => {
      if (!stale || rec.current) return;
      const alive = await browser.tabs.get(stale.tabId).then(
        () => true,
        () => false,
      );
      if (alive && stale.tabId !== tab.id) return; // another tab's, still recording
      void recBox.removeValue();
      if (!alive) return;
      void toTab(stale.tabId, { type: 'pinpoint:rec-box-end' });
      void endScreencast(stale.tabId);
    });
  }, [tab]);

  // A capture asked from elsewhere (the shortcuts, the right-click menu, the side panel's +) for
  // this tab. Not while one is being selected, recorded or written: dropped, not kept for later.
  useEffect(() => {
    if (!tab || !sessionId) return;
    const take = async () => {
      const request = await contextComment.getValue();
      if (!request || request.tabId !== tab.id) return;
      await contextComment.removeValue();
      if (stepRef.current !== 'idle' || Date.now() - request.at > 15_000) return;
      void start(request.mode);
    };
    void take();
    return contextComment.watch(() => void take());
  }, [tab, sessionId, start]);

  useEffect(() => {
    if (!tab) return;
    const idle = () => {
      context.current = undefined;
      video.current = undefined; // never another comment's
      setWritten(false);
      setRecorded(false);
      go('idle');
    };

    async function save(text: string, images: Blob[]) {
      const c = context.current;
      const session = sessionRef.current;
      if (!c || !session) return;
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
      dataUrl: string | undefined,
      rect: ViewportRect,
      ctx: PageContext,
      failed: (e: unknown) => undefined = () => undefined,
    ) {
      // Right away, the comment box: it can no longer end up in the screenshot.
      await toPage({ type: 'pinpoint:select-stop' }).catch(() => {});
      // A recorded box keeps the size it was recorded at: no handles.
      const fixed = !!video.current;
      if ((await toPage({ type: 'pinpoint:compose', fixed }).catch(() => false)) !== true) {
        setError('Could not open the comment box on the page. Reload the page and try again.');
        return idle();
      }
      context.current = ctx;
      rawShot.current = dataUrl;
      shotPromise.current = dataUrl
        ? cropShot(dataUrl, rect, ctx.viewport_width).catch(failed)
        : Promise.resolve(undefined);
      setRecorded(fixed);
      go('commenting');
    }

    const onMessage = (m: FromPage, sender: Browser.runtime.MessageSender) => {
      // MAS-239: the toolkit's Pause, Resume and Save, and Esc on the page, for this recording.
      if (m.type === 'pinpoint:rec-box-cmd') return recCommand(m.cmd);
      // Text or images written, or all removed: whether ending would lose something.
      if (m.type === 'pinpoint:compose-written') {
        if (stepRef.current === 'commenting') setWritten(m.written);
        return;
      }
      // Resized while writing: saved with this rectangle, and its screenshot cut again from the
      // one taken at capture (where the element stood then, plus the new offsets).
      if (m.type === 'pinpoint:compose-area') {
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
      if (m.type === 'pinpoint:compose-cancel') {
        if (stepRef.current !== 'commenting') return;
        setError(undefined);
        return idle();
      }
      if (m.type === 'pinpoint:compose-save') {
        if (stepRef.current !== 'commenting') return;
        void Promise.all((m.images ?? []).map(fromDataUrl))
          .then((images) => save(m.text, images))
          .catch((e: Error) => {
            setError(`Could not save the comment: ${e.message}`);
            idle();
          });
        return;
      }
      if (m.type === 'pinpoint:select-cancelled') {
        if (stepRef.current === 'selecting') go('idle');
        return;
      }
      if (m.type !== 'pinpoint:selected' || stepRef.current !== 'selecting' || !sender.tab) return;
      const { windowId } = sender.tab;
      // The size the toolkit emulates on the tab, saved with the comment.
      void views
        .getValue()
        .then((v) => (screen.current = v[tab.id]?.screen))
        .catch(() => (screen.current = undefined));
      void (async () => {
        const failed = (e: unknown) => {
          // A failed screenshot must not cost the comment.
          setError(
            `The screenshot failed (${(e as Error).message}). You can still save the comment.`,
          );
          return undefined;
        };
        // 1. The raw screenshot, while nothing of Pinpoint is on the page. A tab shown at another
        // screen size (MAS-237) is taken as Chrome draws it for the page.
        const emulated = await toBackground('viewShot', tab.id).catch(() => undefined);
        const dataUrl = emulated ?? (await shootReviewedTab(tab.id, windowId).catch(failed));
        // MAS-239: the box is recorded first; Save opens the comment box (the screenshot, taken
        // before, is the comment's thumbnail).
        if (mode.current === 'record') {
          await toPage({ type: 'pinpoint:select-stop' }).catch(() => {});
          try {
            const recording = await recordBox(tab.id, m.rect);
            const state: RecBoxState = { tabId: tab.id, paused: false, elapsed: 0, at: Date.now() };
            rec.current = { recording, rect: m.rect, context: m.context, dataUrl, state };
            await recBox.setValue(state);
            void toPage({ type: 'pinpoint:rec-box', rect: m.rect }).catch(() => {});
            go('recording');
          } catch (e) {
            setError(`Could not record: ${(e as Error).message}`);
            idle();
          }
          return;
        }
        await compose(dataUrl, m.rect, m.context, failed);
      })();
    };

    /**
     * Chrome only captures the tab shown in the window: if the reviewer switched tabs since the
     * click, that is another page. Checked before and after, as the switch can come during.
     */
    async function shootReviewedTab(tabId: number, windowId: number) {
      const shown = async () =>
        (await browser.tabs.query({ active: true, windowId }))[0]?.id === tabId;
      const wrong = new Error('another tab was shown');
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
        void recBox.removeValue();
        void toPage({ type: 'pinpoint:rec-box-end' }).catch(() => {});
        if (cmd === 'discard') {
          r.recording.discard();
          return idle();
        }
        return void r.recording.stop().then(
          (blob) => {
            video.current = blob;
            return compose(r.dataUrl, r.rect, r.context);
          },
          (e: Error) => {
            setError(`The recording could not be saved: ${e.message}`);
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
      void recBox.setValue(r.state);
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
    if (stepRef.current === 'commenting')
      void toPage({ type: 'pinpoint:compose-close' }).catch(() => {});
    if (stepRef.current === 'selecting')
      void toPage({ type: 'pinpoint:select-stop' }).catch(() => {});
    if (rec.current) {
      rec.current.recording.discard();
      rec.current = undefined;
      void recBox.removeValue();
      void toPage({ type: 'pinpoint:rec-box-end' }).catch(() => {});
    }
    context.current = undefined;
    video.current = undefined;
    setWritten(false);
    setRecorded(false);
    go('idle');
  }, [sessionId, toPage]);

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
