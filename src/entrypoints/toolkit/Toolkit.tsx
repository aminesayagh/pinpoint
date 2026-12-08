import {
  ChevronDown,
  Crop,
  GripVertical,
  Laptop,
  MessageSquare,
  Moon,
  Pin,
  Smartphone,
  SquareDashedMousePointer,
  Sun,
  Tablet,
} from 'lucide-react';
import { Button, ListBox, Separator, ToggleButton, Toolbar } from '@heroui/react';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { listComments, listSessions, SESSION_STATUS } from '@/lib/db';
import {
  CONTEXT_COMMENT_KEY,
  REVEAL_COMMENT_KEY,
  VIEWS_KEY,
  type CaptureMode,
  type ContextCommentRequest,
  type RevealCommentRequest,
  type Screen,
  type ToBackground,
  type View,
} from '@/lib/messages';
import { useLive } from '@/lib/useLive';
import { pageTitle } from '@/features/feedback/organize';

// The toolkit's bar (MAS-232), in its frame on the reviewed page (features/selection/toolkit.ts
// places it). Closed, it shows the grip and the comment count; hovering opens it, the pin keeps it
// open. Its buttons work as the side panel's do: they open the panel when it is closed.

const UI_KEY = 'pinpoint_toolkit_ui';
type Ui = { pinned?: boolean; cursor?: CaptureMode };
type Tab = { id: number; windowId: number };

const toParent = (m: unknown) => parent.postMessage({ pinpoint: m }, '*');
const toBackground = (m: ToBackground) => browser.runtime.sendMessage(m);
const osDark = matchMedia('(prefers-color-scheme: dark)').matches;

/** The side panel does the work: opened now, in the click (Chrome allows it only then). */
function toPanel(tab: Tab | undefined, key: string, request: object) {
  if (tab) void browser.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
  void browser.storage.session.set({ [key]: { at: Date.now(), ...request } });
}

async function inProgress() {
  const s = (await listSessions()).find((x) => x.status === SESSION_STATUS.in_progress);
  return { session: s, comments: s ? await listComments(s.id) : [] };
}

export function Toolkit() {
  const live = useLive(inProgress).value;
  const comments = live?.comments ?? [];
  const [tab, setTab] = useState<Tab>();
  const [view, setView] = useState<View>({});
  const [ui, setUi] = useState<Ui>({});
  const [hover, setHover] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string>();
  // From the page: where the list opens, and how wide the bar may be.
  const [layout, setLayout] = useState<{ up: boolean; avail?: number }>({ up: true });
  const open = hover || !!ui.pinned || listOpen || dragging;

  useEffect(() => toParent(live?.session ? 'on' : 'off'), [live?.session]);

  useEffect(() => {
    void toBackground({ type: 'pinpoint:whoami' }).then((t: Tab | undefined) => setTab(t));
    void browser.storage.local.get(UI_KEY).then((v) => setUi((v[UI_KEY] as Ui) ?? {}));
    const onMessage = (e: MessageEvent) => {
      if (e.source !== parent) return;
      const m = (e.data as { pinpointToolkit?: { up: boolean; avail: number } })?.pinpointToolkit;
      if (m) setLayout(m);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  // The tab's screen size and color scheme, as the background keeps them.
  useEffect(() => {
    if (!tab) return;
    const read = () =>
      void browser.storage.session
        .get(VIEWS_KEY)
        .then((v) => setView((v[VIEWS_KEY] as Record<string, View> | undefined)?.[tab.id] ?? {}));
    read();
    const onChanged = (changes: Record<string, unknown>) => VIEWS_KEY in changes && read();
    browser.storage.session.onChanged.addListener(onChanged);
    return () => browser.storage.session.onChanged.removeListener(onChanged);
  }, [tab]);

  // The frame takes the size of the bar and its list.
  const box = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const report = () => {
      const b = box.current!.getBoundingClientRect();
      const r = bar.current!.getBoundingClientRect();
      toParent({
        size: {
          width: Math.ceil(b.width),
          height: Math.ceil(b.height),
          barTop: r.top - b.top,
          barHeight: r.height,
        },
      });
    };
    report();
    const o = new ResizeObserver(report);
    o.observe(box.current!);
    return () => o.disconnect();
  }, []);

  function saveUi(next: Ui) {
    setUi(next);
    void browser.storage.local.set({ [UI_KEY]: next });
  }

  function capture(cursor: CaptureMode) {
    saveUi({ ...ui, cursor });
    setListOpen(false);
    toPanel(tab, CONTEXT_COMMENT_KEY, { mode: cursor } satisfies Omit<ContextCommentRequest, 'at'>);
  }

  function show(next: View) {
    setError(undefined);
    void toBackground({ type: 'pinpoint:view', view: next }).then((e: string | undefined) =>
      setError(e && `Could not change the page: ${e}`),
    );
  }
  const screen = (s?: Screen) => show({ ...view, screen: s });
  const dark = (view.scheme ?? (osDark ? 'dark' : 'light')) === 'dark';
  // Back to the computer's own scheme when it matches: nothing left to emulate.
  const toggleScheme = () => {
    const next = dark ? 'light' : 'dark';
    show({ ...view, scheme: next === (osDark ? 'dark' : 'light') ? undefined : next });
  };

  function onGrip(e: React.PointerEvent) {
    e.currentTarget.setPointerCapture(e.pointerId);
    const from = { x: e.screenX, y: e.screenY };
    setDragging(true);
    toParent({ drag: 'start' });
    const el = e.currentTarget;
    const move = (m: PointerEvent) =>
      toParent({ drag: { dx: m.screenX - from.x, dy: m.screenY - from.y } });
    const end = () => {
      el.removeEventListener('pointermove', move as EventListener);
      el.removeEventListener('pointerup', end);
      el.removeEventListener('pointercancel', end);
      setDragging(false);
      toParent({ drag: 'end' });
    };
    el.addEventListener('pointermove', move as EventListener);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }

  const list = listOpen && (
    <div className="w-72 rounded-xl border border-default bg-surface p-1 shadow-md">
      {comments.length === 0 ? (
        <p className="px-2 py-1.5 text-sm text-muted">No comments yet.</p>
      ) : (
        <ListBox
          aria-label="The session's comments"
          className="max-h-72 overflow-y-auto"
          onAction={(id) => {
            setListOpen(false);
            toPanel(tab, REVEAL_COMMENT_KEY, { id: String(id) } satisfies Omit<
              RevealCommentRequest,
              'at'
            >);
          }}
        >
          {comments.map((c) => (
            <ListBox.Item
              key={c.id}
              id={c.id}
              textValue={c.content.text}
              className="flex-col items-start gap-0 rounded-lg py-1"
            >
              <span className="w-full truncate text-sm">
                {c.sequence_number} · {c.content.text.split('\n')[0]}
              </span>
              <span className="w-full truncate text-xs text-muted">{pageTitle(c)}</span>
            </ListBox.Item>
          ))}
        </ListBox>
      )}
    </div>
  );

  return (
    <div
      ref={box}
      // Room around the bar for its shadow, inside the frame.
      className="flex w-max flex-col items-center gap-1 px-3 pt-2 pb-4"
      style={{ maxWidth: layout.avail }}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => {
        setHover(false);
        if (!ui.pinned) setListOpen(false);
      }}
    >
      {layout.up && list}
      <div ref={bar}>
        <Toolbar
          aria-label="Pinpoint toolkit"
          className="flex-wrap justify-center gap-1 rounded-xl border border-default bg-surface p-1 shadow-md"
        >
          {/* A plain handle, not a button: it only drags, and HeroUI's buttons keep the pointer
              events to themselves. */}
          <span
            title="Move the toolkit"
            aria-hidden
            className="grid h-8 w-6 cursor-grab touch-none place-items-center text-muted active:cursor-grabbing"
            onPointerDown={onGrip}
          >
            <GripVertical size={16} />
          </span>
          {!open ? (
            <span className="flex h-8 items-center gap-1.5 px-1.5 text-sm" title="Comments">
              <MessageSquare size={16} />
              <span className="tabular-nums">{comments.length}</span>
            </span>
          ) : (
            <>
              <Tool
                label="Draw over what needs a change"
                on={ui.cursor !== 'element'}
                onPress={() => capture('area')}
              >
                <Crop size={16} />
              </Tool>
              <Tool
                label="Select a page element"
                on={ui.cursor === 'element'}
                onPress={() => capture('element')}
              >
                <SquareDashedMousePointer size={16} />
              </Tool>
              <Separator orientation="vertical" className="h-5" />
              <Tool label="Laptop size" on={!view.screen} onPress={() => screen(undefined)}>
                <Laptop size={16} />
              </Tool>
              <Tool
                label="Tablet size (768 × 1024)"
                on={view.screen === 'tablet'}
                onPress={() => screen('tablet')}
              >
                <Tablet size={16} />
              </Tool>
              <Tool
                label="Phone size (390 × 844)"
                on={view.screen === 'phone'}
                onPress={() => screen('phone')}
              >
                <Smartphone size={16} />
              </Tool>
              <Separator orientation="vertical" className="h-5" />
              <Hint label={dark ? 'Back to light' : 'Dark mode'}>
                <Button
                  isIconOnly
                  size="sm"
                  variant="ghost"
                  aria-label={dark ? 'Back to light' : 'Dark mode'}
                  onPress={toggleScheme}
                >
                  {dark ? <Sun size={16} /> : <Moon size={16} />}
                </Button>
              </Hint>
              <Separator orientation="vertical" className="h-5" />
              <Hint label="The session's comments">
                <ToggleButton
                  size="sm"
                  variant="ghost"
                  aria-label="The session's comments"
                  isSelected={listOpen}
                  onChange={setListOpen}
                >
                  <MessageSquare size={16} />
                  <span className="tabular-nums">{comments.length}</span>
                  <ChevronDown size={14} className={layout.up ? 'rotate-180' : ''} />
                </ToggleButton>
              </Hint>
              <Separator orientation="vertical" className="h-5" />
              <Tool
                label={ui.pinned ? 'Let the toolkit close' : 'Keep the toolkit open'}
                on={!!ui.pinned}
                onPress={() => saveUi({ ...ui, pinned: !ui.pinned })}
              >
                <Pin size={16} />
              </Tool>
            </>
          )}
        </Toolbar>
      </div>
      {!layout.up && list}
      {error && open && (
        <p
          role="alert"
          className="max-w-72 rounded-lg bg-surface px-2 py-1 text-xs text-danger shadow-md"
        >
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * The browser's own tooltip: it shows outside the frame, which is only as big as the bar (a
 * HeroUI tooltip would be cut). On a wrapper: HeroUI's buttons don't pass `title` on.
 */
const Hint = ({ label, children }: { label: string; children: ReactNode }) => (
  <span title={label} className="contents">
    {children}
  </span>
);

/** A tool that stays shown as chosen: HeroUI's toggle button, pressed again starts it again. */
function Tool({
  label,
  on,
  onPress,
  children,
}: {
  label: string;
  on?: boolean;
  onPress: () => void;
  children: ReactNode;
}) {
  return (
    <Hint label={label}>
      <ToggleButton
        isIconOnly
        size="sm"
        variant="ghost"
        aria-label={label}
        isSelected={!!on}
        onChange={onPress}
      >
        {children}
      </ToggleButton>
    </Hint>
  );
}
