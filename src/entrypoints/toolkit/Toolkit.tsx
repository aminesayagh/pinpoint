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
import { AnimatePresence, motion } from 'motion/react';
import {
  Button,
  ListBox,
  Separator,
  ToggleButton,
  ToggleButtonGroup,
  Toolbar,
  type Tooltip,
} from '@heroui/react';
import { Hint } from '@/components/IconButton';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react';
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
import { fromPage, toPage } from '@/lib/framePort';
import { useLive } from '@/lib/useLive';
import { pageTitle } from '@/features/feedback/organize';

// The toolkit's bar (MAS-232), in its frame on the reviewed page (features/selection/toolkit.ts
// places it). Closed, it shows the grip and the comment count; hovering opens it, the pin keeps it
// open. Its buttons work as the side panel's do: they open the panel when it is closed.

const UI_KEY = 'pinpoint_toolkit_ui';
type Placement = ComponentProps<typeof Tooltip.Content>['placement'];
/** One motion for every change of the bar: quick, no bounce. */
const SPRING = { type: 'spring', bounce: 0, duration: 0.25 } as const;
type Ui = { pinned?: boolean };
type Tab = { id: number; windowId: number };

const toBackground = (m: ToBackground) => browser.runtime.sendMessage(m);
const systemDark = matchMedia('(prefers-color-scheme: dark)');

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
  const closing = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [listOpen, setListOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [settled, setSettled] = useState(false);
  const [wrapped, setWrapped] = useState(false); // the tools on more than one row
  // The computer's own scheme, followed: it may switch at sunset while the page is open.
  const [osDark, setOsDark] = useState(systemDark.matches);
  useEffect(() => {
    const changed = () => setOsDark(systemDark.matches);
    systemDark.addEventListener('change', changed);
    return () => systemDark.removeEventListener('change', changed);
  }, []);
  const [error, setError] = useState<string>();
  // From the page: where the list opens, and how wide the bar may be.
  const [layout, setLayout] = useState<{ up: boolean; avail?: number }>({ up: true });
  const open = hover || !!ui.pinned || listOpen || dragging;
  // Tooltips toward the middle of the window, where the frame makes room for them.
  const tip: Placement = layout.up ? 'top' : 'bottom';

  useEffect(() => toPage(live?.session ? 'on' : 'off'), [live?.session]);

  useEffect(() => {
    void toBackground({ type: 'pinpoint:whoami' }).then((t: Tab | undefined) => setTab(t));
    void browser.storage.local.get(UI_KEY).then((v) => setUi((v[UI_KEY] as Ui) ?? {}));
    return fromPage((m) => {
      const layout = (m as { pinpointToolkit?: { up: boolean; avail: number } })?.pinpointToolkit;
      if (layout) setLayout(layout);
    });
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
      setWrapped(r.height > 60); // one row is 42 px
      toPage({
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
    toPage({ drag: 'start' });
    const el = e.currentTarget;
    const move = (m: PointerEvent) =>
      toPage({ drag: { dx: m.screenX - from.x, dy: m.screenY - from.y } });
    const end = () => {
      el.removeEventListener('pointermove', move as EventListener);
      el.removeEventListener('pointerup', end);
      el.removeEventListener('pointercancel', end);
      setDragging(false);
      toPage({ drag: 'end' });
    };
    el.addEventListener('pointermove', move as EventListener);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }

  // The list grows out of the bar, from its side.
  const list = (
    <AnimatePresence>
      {listOpen && (
        <motion.div
          key="list"
          initial={{ opacity: 0, height: 0, y: layout.up ? 6 : -6 }}
          animate={{ opacity: 1, height: 'auto', y: 0 }}
          exit={{ opacity: 0, height: 0, y: layout.up ? 6 : -6 }}
          transition={SPRING}
          className="w-72 overflow-hidden rounded-xl border border-default bg-surface p-1 shadow-md"
        >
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
        </motion.div>
      )}
    </AnimatePresence>
  );

  return (
    <div
      ref={box}
      // Room around the bar for its shadow, inside the frame; while open, room for the tooltips on
      // the side where the window has room (the list's side): the tooltip, its gap and its shadow.
      className={`flex w-max flex-col items-center gap-1 p-4 ${open ? (layout.up ? 'pt-16' : 'pb-16') : ''}`}
      style={{ maxWidth: layout.avail }}
      // Kept open while the pointer is anywhere in the frame (the list, the tooltips' room)…
      onPointerEnter={() => clearTimeout(closing.current)}
      onPointerLeave={() => {
        clearTimeout(closing.current);
        // …and a moment after it left, so a pointer passing over an edge doesn't make it flicker.
        closing.current = setTimeout(() => {
          setHover(false);
          if (!ui.pinned) setListOpen(false);
        }, 300);
      }}
    >
      {layout.up && list}
      {/* Opened by the bar itself, not by the frame's transparent margin around it. */}
      <div ref={bar} onPointerEnter={() => setHover(true)}>
        <Toolbar
          aria-label="Pinpoint toolkit"
          className="flex-wrap justify-center gap-1 rounded-xl border border-default bg-surface p-1 shadow-md"
        >
          {/* A plain button: it only drags, and HeroUI's buttons keep the pointer events. */}
          <Hint label="Move the toolkit" plain placement={tip}>
            <button
              type="button"
              aria-label="Move the toolkit"
              className="grid h-8 w-6 cursor-grab touch-none place-items-center rounded-lg text-muted active:cursor-grabbing"
              onPointerDown={onGrip}
            >
              <GripVertical size={16} />
            </button>
          </Hint>
          {/* Opening, the count makes way for the tools: both slide their width, so the bar (and
              its frame, which follows its size) grows and shrinks smoothly from its center. */}
          <AnimatePresence initial={false}>
            {!open && (
              <motion.span
                key="count"
                initial={{ width: 0, opacity: 0 }}
                animate={{ width: 'auto', opacity: 1 }}
                // On rows, it closes at once: narrowing, it would wrap onto ever more rows and grow
                // into a tall column before it went.
                exit={
                  wrapped ? { opacity: 0, transition: { duration: 0 } } : { width: 0, opacity: 0 }
                }
                transition={SPRING}
                className="flex h-8 items-center gap-1.5 overflow-hidden px-1.5 text-sm whitespace-nowrap"
                title="Comments"
              >
                <MessageSquare size={16} className="shrink-0" />
                <span className="tabular-nums">{comments.length}</span>
              </motion.span>
            )}
            {open && (
              <motion.div
                key="tools"
                initial={{ width: 0, opacity: 0 }}
                animate={{ width: 'auto', opacity: 1 }}
                exit={{ width: 0, opacity: 0 }}
                transition={SPRING}
                onAnimationStart={() => setSettled(false)}
                onAnimationComplete={() => setSettled(true)}
                // Wraps on a narrow page only once in place: wrapping while it slides would jump.
                className={`flex items-center gap-1 ${settled ? 'flex-wrap justify-center' : 'overflow-hidden whitespace-nowrap'}`}
              >
                {/* Two tools to pick (UC-141): none is on until picked. A pick starts the capture,
                    during which the bar is hidden; Esc leaves it. */}
                <ToggleButtonGroup
                  aria-label="Capture tool"
                  isDetached
                  size="sm"
                  selectionMode="single"
                  selectedKeys={[]}
                  className="gap-1"
                >
                  <Tool
                    id="area"
                    label="Draw over what needs a change"
                    tip={tip}
                    onPress={() => capture('area')}
                  >
                    <Crop size={16} />
                  </Tool>
                  <Tool
                    id="element"
                    label="Select a page element"
                    tip={tip}
                    onPress={() => capture('element')}
                  >
                    <SquareDashedMousePointer size={16} />
                  </Tool>
                </ToggleButtonGroup>
                <Separator orientation="vertical" className="h-5" />
                <ToggleButtonGroup
                  aria-label="Screen size"
                  isDetached
                  size="sm"
                  selectionMode="single"
                  disallowEmptySelection
                  selectedKeys={[view.screen ?? 'laptop']}
                  className="gap-1"
                >
                  <Tool id="laptop" label="Laptop size" tip={tip} onPress={() => screen(undefined)}>
                    <Laptop size={16} />
                  </Tool>
                  <Tool
                    id="tablet"
                    label="Tablet size (768 × 1024)"
                    tip={tip}
                    onPress={() => screen('tablet')}
                  >
                    <Tablet size={16} />
                  </Tool>
                  <Tool
                    id="phone"
                    label="Phone size (390 × 844)"
                    tip={tip}
                    onPress={() => screen('phone')}
                  >
                    <Smartphone size={16} />
                  </Tool>
                </ToggleButtonGroup>
                <Separator orientation="vertical" className="h-5" />
                <Hint label={dark ? 'Back to light' : 'Dark mode'} placement={tip}>
                  <Button
                    isIconOnly
                    size="sm"
                    variant="ghost"
                    className="rounded-lg"
                    aria-label={dark ? 'Back to light' : 'Dark mode'}
                    onPress={toggleScheme}
                  >
                    {dark ? <Sun size={16} /> : <Moon size={16} />}
                  </Button>
                </Hint>
                <Separator orientation="vertical" className="h-5" />
                <Tool
                  label="The session's comments"
                  tip={tip}
                  isSelected={listOpen}
                  onChange={setListOpen}
                  wide
                >
                  <MessageSquare size={16} />
                  <span className="tabular-nums">{comments.length}</span>
                  <ChevronDown size={14} className={layout.up ? 'rotate-180' : ''} />
                </Tool>
                <Separator orientation="vertical" className="h-5" />
                <Tool
                  label={ui.pinned ? 'Let the toolkit close' : 'Keep the toolkit open'}
                  tip={tip}
                  isSelected={!!ui.pinned}
                  onChange={(pinned) => saveUi({ ...ui, pinned })}
                >
                  <Pin size={16} />
                </Tool>
              </motion.div>
            )}
          </AnimatePresence>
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

/** HeroUI's chosen look in the board's black (its foreground), with the panel's small rounding. */
const CHOSEN =
  // `!`: a detached group gives its buttons HeroUI's pill rounding.
  'rounded-lg! [--toggle-button-bg-selected:var(--foreground)] ' +
  '[--toggle-button-bg-selected-hover:var(--foreground)] ' +
  '[--toggle-button-bg-selected-pressed:var(--foreground)] ' +
  '[--toggle-button-fg-selected:var(--background)]';

/** A tool of the bar, with its tooltip: in a group (`id`), or on its own (`isSelected`). */
function Tool({
  id,
  label,
  tip,
  wide,
  children,
  ...props
}: {
  id?: string;
  label: string;
  tip: Placement;
  wide?: boolean;
  children: ReactNode;
  isSelected?: boolean;
  onChange?: (selected: boolean) => void;
  onPress?: () => void;
}) {
  return (
    <Hint label={label} placement={tip}>
      <ToggleButton
        id={id}
        isIconOnly={!wide}
        size="sm"
        variant="ghost"
        aria-label={label}
        className={CHOSEN}
        {...props}
      >
        {children}
      </ToggleButton>
    </Hint>
  );
}
