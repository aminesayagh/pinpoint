import { Crop, Plus, SquareDashedMousePointer, Video } from 'lucide-react';
import { IconButton } from '@/components/IconButton';
import { Button, Dropdown, Label } from '@heroui/react';
import { fromDataUrl } from '@/features/feedback/PastedImages';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { addComment as saveNewComment } from '@/lib/db';
import {
  type CaptureMode,
  type FromPage,
  type PageContext,
  type ToPage,
  type RecBoxState,
} from '@/lib/messages';
import { endScreencast, recordBox, type BoxRecording } from './boxRecorder';
import { contextComment, recBox, views } from '@/lib/store';
import { toBackground } from '@/lib/background';
import type { View } from '@/lib/messages';
import { reachPage } from '@/lib/sites';
import { cropScreenshot, type ViewportRect } from './crop';
import { RECORDING_ENABLED } from '@/lib/recorder';
import { RecordButton } from './RecordButton';
import { useRecording } from './useRecording';

// One action in a session: Add comment = capture a part of the page (drag a rectangle), then write.
type State =
  | { step: 'idle' }
  | { step: 'selecting'; mode: CaptureMode }
  /** MAS-239: the box is being recorded; Save opens the comment box on it. */
  | { step: 'recording'; context: PageContext }
  /**
   * `written`: the box holds text or images; `recorded`: a recording waits in it. Only then would
   * ending the session lose something (MAS-259).
   */
  | {
      step: 'commenting';
      context: PageContext;
      shot?: Shot;
      written?: boolean;
      recorded?: boolean;
    };

type Shot = Awaited<ReturnType<typeof cropShot>>;

const toPage = (tabId: number, m: ToPage) => browser.tabs.sendMessage(tabId, m);

/** The selected element, cut out of a screenshot (data URL) of the tab. */
async function cropShot(dataUrl: string, rect: ViewportRect, viewportWidth: number) {
  const page = await (await fetch(dataUrl)).blob();
  return { ...(await cropScreenshot(page, rect, viewportWidth)), page };
}

export function Capture({
  sessionId,
  allowed,
  paused = false,
  actions,
  addSlot,
}: {
  sessionId: string;
  allowed: boolean;
  paused?: boolean;
  /** Where the header keeps the session's actions: the record button goes there. */
  actions?: HTMLElement | null;
  /** Next to the comments' filter: + goes there. */
  addSlot?: HTMLElement | null;
}) {
  const pausedRef = useRef(paused);
  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);
  const [state, setState] = useState<State>({ step: 'idle' });
  const [error, setError] = useState<string>();
  const recording = useRecording(sessionId, paused);
  const selectingTab = useRef<number>(undefined);
  // The tab showing the floating comment box, and the capture it belongs to.
  const composeTab = useRef<number>(undefined);
  // The cropped screenshot is made after the box is shown; saving waits for it.
  const shotPromise = useRef<Promise<Shot | undefined>>(Promise.resolve(undefined));
  // The raw screenshot, to cut again if the reviewer resizes the rectangle while writing.
  const rawShot = useRef<string>(undefined);
  // MAS-239: the box recording in progress, and the video it gave, saved with the comment.
  const rec = useRef<{
    recording: BoxRecording;
    tabId: number;
    rect: ViewportRect;
    context: PageContext;
    dataUrl?: string;
    state: RecBoxState;
  }>(undefined);
  const video = useRef<Blob>(undefined);
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);
  // While a comment is written or a box recorded, the session can't end: it would be lost. An
  // empty box loses nothing: it doesn't count, unless it holds a recording.
  // Marked for this panel's window only: another window's panel doesn't clear it.
  const busy =
    state.step === 'recording' ||
    (state.step === 'commenting' && (!!state.written || !!state.recorded));
  const [windowId, setWindowId] = useState<number>();
  useEffect(() => void browser.windows.getCurrent().then((w) => setWindowId(w.id)), []);
  useEffect(() => {
    if (windowId !== undefined) void toBackground('setBusy', { windowId, busy }).catch(() => {});
  }, [busy, windowId]);
  useEffect(
    () => () => {
      if (windowId !== undefined)
        void toBackground('setBusy', { windowId, busy: false }).catch(() => {});
    },
    [windowId],
  );

  useEffect(() => {
    const gone = (tabId: number) => {
      // The recorded tab closed or left its page: the recording ends, thrown away.
      const r = rec.current;
      if (r && tabId === r.tabId) {
        rec.current = undefined;
        r.recording.discard();
        void recBox.removeValue();
        return setState({ step: 'idle' });
      }
      if (tabId !== composeTab.current) return;
      composeTab.current = undefined;
      video.current = undefined; // never another comment's
      setState({ step: 'idle' });
    };
    const onUpdated = (tabId: number, change: { url?: string; status?: string }) =>
      (change.url || change.status === 'loading') && gone(tabId);
    browser.tabs.onUpdated.addListener(onUpdated);
    browser.tabs.onRemoved.addListener(gone);
    return () => {
      browser.tabs.onUpdated.removeListener(onUpdated);
      browser.tabs.onRemoved.removeListener(gone);
    };
  }, []);

  // A recording left by a side panel that was closed meanwhile (its cleanup below never ran): the
  // toolkit would show it running forever. It ends, thrown away.
  useEffect(() => {
    void recBox.getValue().then((stale) => {
      if (!stale || rec.current) return;
      void recBox.removeValue();
      void toPage(stale.tabId, { type: 'pinpoint:rec-box-end' }).catch(() => {});
      void endScreencast(stale.tabId);
    });
  }, []);

  // Unmounted (the session ended or was left): the box on the page would save into nothing.
  useEffect(
    () => () => {
      if (composeTab.current)
        void toPage(composeTab.current, { type: 'pinpoint:compose-close' }).catch(() => {});
      if (rec.current) {
        rec.current.recording.discard();
        void toPage(rec.current.tabId, { type: 'pinpoint:rec-box-end' }).catch(() => {});
        void recBox.removeValue();
        rec.current = undefined;
      }
    },
    [],
  );

  const screen = useRef<View['screen']>(undefined);
  /** Saves the comment written in the box on the page. */
  const saveComment = useCallback(
    async (description: string, images: Blob[] = []) => {
      const s = stateRef.current;
      if (s.step !== 'commenting') return;
      const shot = await shotPromise.current;
      const { element, page_url, page_title, viewport_width, viewport_height } = s.context;
      await saveNewComment(
        {
          session_id: sessionId,
          content: { text: description },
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
      video.current = undefined;
      setError(undefined);
      setState({ step: 'idle' }); // the new pin on the page shows it's saved
    },
    [sessionId],
  );

  const addComment = useCallback(async (mode: CaptureMode = 'area') => {
    setError(undefined);
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    try {
      if (!tab?.id || !(await reachPage(tab))) {
        return setError(
          'Pinpoint needs access to this site. Open a website and allow it when Chrome asks.',
        );
      }
      await toPage(tab.id, { type: 'pinpoint:select-start', mode });
      selectingTab.current = tab.id;
      setState({ step: 'selecting', mode });
    } catch (e) {
      setError(`Could not start selecting: ${(e as Error).message}`);
    }
  }, []);

  useEffect(() => {
    const take = async () => {
      const request = await contextComment.getValue();
      // Not for a session that isn't the one in progress (another window's panel takes it), nor
      // while a comment is being selected or written: that one would be lost.
      if (!request || pausedRef.current) return;
      // Another window's request: its own panel takes it (MAS-249).
      if (request.windowId && request.windowId !== (await browser.windows.getCurrent()).id) return;
      await contextComment.removeValue();
      // Asked while one is being selected, recorded or written: dropped, not kept to start
      // later when nobody expects it.
      if (stateRef.current.step !== 'idle') return;
      // Same as Add comment: the reviewer selects first, the comment comes after.
      if (Date.now() - request.at < 15_000) void addComment(request.mode);
    };
    void take();
    return contextComment.watch(() => void take());
  }, [addComment]);

  function cancel() {
    if (selectingTab.current)
      void toPage(selectingTab.current, { type: 'pinpoint:select-stop' }).catch(() => {});
    selectingTab.current = undefined;
    setState({ step: 'idle' });
  }

  // Messages from the page (element chosen, Esc) and from the keyboard shortcut.
  useEffect(() => {
    const onMessage = (m: FromPage, sender: Browser.runtime.MessageSender) => {
      // MAS-239: the toolkit's Pause, Resume and Save, and Esc on the page, for this recording.
      if (m.type === 'pinpoint:rec-box-cmd') {
        const r = rec.current;
        if (!r || sender.tab?.id !== r.tabId) return;
        if (m.cmd === 'save' || m.cmd === 'discard') {
          rec.current = undefined;
          void recBox.removeValue();
          void toPage(r.tabId, { type: 'pinpoint:rec-box-end' }).catch(() => {});
          if (m.cmd === 'discard') {
            r.recording.discard();
            return setState({ step: 'idle' });
          }
          return void r.recording.stop().then(
            (blob) => {
              video.current = blob;
              return compose(r.tabId, r.dataUrl, r.rect, r.context);
            },
            (e: Error) => {
              setError(`The recording could not be saved: ${e.message}`);
              setState({ step: 'idle' });
            },
          );
        }
        const s = r.state;
        if (m.cmd === 'pause' && !s.paused) {
          r.recording.pause();
          r.state = { ...s, paused: true, elapsed: s.elapsed + Date.now() - s.at, at: Date.now() };
        } else if (m.cmd === 'resume' && s.paused) {
          r.recording.resume();
          r.state = { ...s, paused: false, at: Date.now() };
        }
        void recBox.setValue(r.state);
        return;
      }
      // The background keeps the trail and the console; the comments list saves a resize and
      // sends the pins.
      if (
        m.type === 'pinpoint:step' ||
        m.type === 'pinpoint:log' ||
        m.type === 'pinpoint:area' ||
        m.type === 'pinpoint:here'
      )
        return;
      // Text or images written, or all removed: whether ending would lose something.
      if (m.type === 'pinpoint:compose-written') {
        if (sender.tab?.id !== composeTab.current) return;
        // Through stateRef too, at once: a resize read from it right after keeps this.
        const s = stateRef.current;
        if (s.step !== 'commenting') return;
        const next = { ...s, written: m.written };
        stateRef.current = next;
        return setState(next);
      }
      // Resized while writing: saved with this rectangle, and its screenshot cut again from the
      // one taken at capture (where the element stood then, plus the new offsets).
      if (m.type === 'pinpoint:compose-area') {
        const s = stateRef.current;
        if (sender.tab?.id !== composeTab.current || s.step !== 'commenting') return;
        const el = s.context.element;
        if (!el) return;
        const context = { ...s.context, element: { ...el, area: m.area } };
        const next = { ...s, context, shot: undefined };
        stateRef.current = next;
        setState(next);
        if (rawShot.current) {
          const rect = {
            x: el.x + m.area.x,
            y: el.y + m.area.y,
            width: m.area.width,
            height: m.area.height,
          };
          shotPromise.current = cropShot(rawShot.current, rect, context.viewport_width).catch(
            () => undefined,
          );
        }
        return;
      }
      if (m.type === 'pinpoint:compose-save' || m.type === 'pinpoint:compose-cancel') {
        if (sender.tab?.id !== composeTab.current) return;
        composeTab.current = undefined;
        if (m.type === 'pinpoint:compose-cancel') {
          video.current = undefined;
          setError(undefined);
          return setState({ step: 'idle' });
        }
        return void Promise.all((m.images ?? []).map(fromDataUrl))
          .then((images) => saveComment(m.text, images))
          .catch((e: Error) => {
            video.current = undefined; // never another comment's
            setError(`Could not save the comment: ${(e as Error).message}`);
            setState({ step: 'idle' });
          });
      }
      // Only the end of a selection from here: the toolkit's frame, on the same tab, sends its own
      // messages to the background (whoami, view, open-panel), which reach this listener too.
      if (m.type !== 'pinpoint:selected' && m.type !== 'pinpoint:select-cancelled') return;
      if (!sender.tab?.id || sender.tab.id !== selectingTab.current) return;
      selectingTab.current = undefined;
      const s = stateRef.current;
      const mode = s.step === 'selecting' ? s.mode : 'area';
      if (m.type === 'pinpoint:select-cancelled') return setState({ step: 'idle' });
      const { id, windowId } = sender.tab;
      // The size the toolkit emulates on the tab, saved with the comment.
      void views
        .getValue()
        .then((v) => (screen.current = v[id]?.screen))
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
        const emulated = await toBackground('viewShot', id).catch(() => undefined);
        const dataUrl =
          emulated ??
          (await browser.tabs.captureVisibleTab(windowId, { format: 'png' }).catch(failed));
        // MAS-239: the box is recorded first; Save opens the comment box (the screenshot, taken
        // before, is the comment's thumbnail).
        if (mode === 'record') {
          await toPage(id, { type: 'pinpoint:select-stop' }).catch(() => {});
          try {
            const recording = await recordBox(id, m.rect);
            const state: RecBoxState = { tabId: id, paused: false, elapsed: 0, at: Date.now() };
            rec.current = {
              recording,
              tabId: id,
              rect: m.rect,
              context: m.context,
              dataUrl,
              state,
            };
            await recBox.setValue(state);
            void toPage(id, { type: 'pinpoint:rec-box', rect: m.rect }).catch(() => {});
            setState({ step: 'recording', context: m.context });
          } catch (e) {
            setError(`Could not record: ${(e as Error).message}`);
            setState({ step: 'idle' });
          }
          return;
        }
        await compose(id, dataUrl, m.rect, m.context, failed);
      })();
    };
    /** 2. The comment box, then 3. the crop of the screenshot while the reviewer types. */
    async function compose(
      id: number,
      dataUrl: string | undefined,
      rect: ViewportRect,
      context: PageContext,
      failed: (e: unknown) => undefined = () => undefined,
    ) {
      // Right away, the comment box: it can no longer end up in the screenshot.
      await toPage(id, { type: 'pinpoint:select-stop' }).catch(() => {});
      // A recorded box keeps the size it was recorded at: no handles.
      const fixed = !!video.current;
      if ((await toPage(id, { type: 'pinpoint:compose', fixed }).catch(() => false)) !== true) {
        setError('Could not open the comment box on the page. Reload the page and try again.');
        video.current = undefined;
        return setState({ step: 'idle' });
      }
      composeTab.current = id;
      rawShot.current = dataUrl;
      const shot = dataUrl
        ? cropShot(dataUrl, rect, context.viewport_width).catch(failed)
        : Promise.resolve(undefined);
      shotPromise.current = shot;
      setState({ step: 'commenting', context, recorded: !!video.current });
      const done = await shot;
      setState((s) =>
        s.step === 'commenting' && s.context === context ? { ...s, shot: done } : s,
      );
    }
    browser.runtime.onMessage.addListener(onMessage);
    return () => browser.runtime.onMessage.removeListener(onMessage);
  }, [addComment, saveComment]);

  // Whatever the step: + next to the comments' filter (UC-11), and, in the header, a recording
  // that goes on while a comment is written (MAS-229).
  const recordButton = (
    <>
      {addSlot &&
        createPortal(
          // The three ways to start a comment, as in the toolkit.
          <Dropdown>
            <IconButton
              label="Add a comment"
              isDisabled={!allowed || paused || state.step !== 'idle'}
            >
              <Plus size={16} />
            </IconButton>
            <Dropdown.Popover placement="bottom end">
              <Dropdown.Menu onAction={(k) => void addComment(k as CaptureMode)}>
                <Dropdown.Item id="area" textValue="Draw over what needs a change">
                  <Crop size={16} />
                  <Label>Draw over what needs a change</Label>
                </Dropdown.Item>
                <Dropdown.Item id="element" textValue="Select a page element">
                  <SquareDashedMousePointer size={16} />
                  <Label>Select a page element</Label>
                </Dropdown.Item>
                <Dropdown.Item id="record" textValue="Record a box of the page">
                  <Video size={16} />
                  <Label>Record a box of the page</Label>
                </Dropdown.Item>
              </Dropdown.Menu>
            </Dropdown.Popover>
          </Dropdown>,
          addSlot,
        )}
      {RECORDING_ENABLED &&
        actions &&
        createPortal(
          <RecordButton recording={recording} isDisabled={!allowed || paused} />,
          actions,
        )}
    </>
  );

  // The comment is written in the box floating on the page (MAS-75): the panel only keeps its
  // actions meanwhile.
  if (state.step === 'commenting' || state.step === 'recording')
    return (
      <>
        {recordButton}
        {error && (
          <p role="alert" className="text-sm text-warning">
            {error}
          </p>
        )}
      </>
    );
  // Nothing to say: no empty block under the header (its actions are in the header).
  if (state.step !== 'selecting' && !recording.error && !error) return <>{recordButton}</>;

  return (
    <section className="flex flex-col gap-2">
      {state.step === 'selecting' && (
        <div className="flex items-center justify-between gap-2 rounded-lg bg-accent/10 px-3 py-2 text-sm">
          <span>
            {state.mode === 'element'
              ? 'Click the element that needs a change on the page.'
              : state.mode === 'record'
                ? 'Drag over what to record on the page.'
                : 'Drag over what needs a change on the page.'}{' '}
            Esc cancels.
          </span>
          <Button size="sm" variant="ghost" onPress={cancel}>
            Cancel
          </Button>
        </div>
      )}
      {recordButton}
      {recording.error && (
        <p role="alert" className="text-sm text-danger">
          {recording.error}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </section>
  );
}
