import { i18n } from '#i18n';
import {
  Check,
  ChevronDown,
  Circle,
  Ellipsis,
  FoldHorizontal,
  Crop,
  GripVertical,
  Laptop,
  MessageSquare,
  Pause,
  Play,
  Smartphone,
  SquareDashedMousePointer,
  Tablet,
  UnfoldHorizontal,
  Video,
} from 'lucide-react';

import { useFocusRing, useHover, useMove } from 'react-aria';
import { useResizeObserver } from '@react-aria/utils';
import {
  Button,
  ListBox,
  Separator,
  ToggleButton,
  Header,
  ToggleButtonGroup,
  Toolbar,
  tv,
  type Tooltip,
} from '@heroui/react';
import { Hint } from '@/components/IconButton';
import { Resize, Show } from '@/components/Show';
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react';
import { listComments, listSessions, SESSION_STATUS, setSessionStatus } from '@/lib/db';
import {
  SHORTCUTS,
  toTab,
  type CaptureMode,
  type OpenSessionRequest,
  type Screen,
  type View,
  type ViewChange,
} from '@/lib/messages';
import { fromPage, toPage } from '@/lib/framePort';
import { toBackground } from '@/lib/background';
import { useLive } from '@/lib/useLive';
import {
  anyBusy,
  busyIn,
  BUSY_ELSEWHERE,
  BUSY_MESSAGE,
  captureBusy,
  openSession,
  recBox,
  revealComment,
  takeRequest,
  toolkitUi,
  useStored,
  views,
  viewsLost,
} from '@/lib/store';
import type { WxtStorageItem } from 'wxt/utils/storage';
import { pageKey, pageOf, pageTitle, screenOf, sizeLabel } from '@/features/feedback/organize';
import { usePins, type PageTab } from '@/features/feedback/usePins';
import { useCapture } from '@/features/selection/useCapture';
import { useSessionRecording } from '@/features/selection/useRecording';
import { RECORDING_ENABLED } from '@/lib/recorder';
import { MSG } from '@/lib/messageNames';

// The toolkit's bar (MAS-232), in its frame on the reviewed page (features/selection/toolkit.ts
// places it). Kept open at first ("…" chosen); otherwise it collapses to the grip, "…" and the
// comments 800 ms after the pointer leaves, and only hovering "…" opens it again: "…" never moves,
// and the rest of the collapsed bar opens nothing (MAS-289, board "Toolkit · Reviewer"). It makes the
// comments itself, and draws their pins, with the side panel closed: only Done opens the panel.

/** The toolkit's names for the sizes (its Laptop, Tablet and Phone buttons). */
/** The toolkit's size for each of those names. */
const SIZE_SCREEN: Record<string, Screen> = { Tablet: 'tablet', Mobile: 'phone' };
const SCREEN_NAME: Record<string, string> = {
  Desktop: i18n.t('toolkit.laptop'),
  Tablet: i18n.t('toolkit.tablet'),
  Mobile: i18n.t('toolkit.phone'),
};
/** From the page: where the list opens, and how wide the bar may be. */
type Layout = { up: boolean; avail?: number; room?: number };
type Placement = ComponentProps<typeof Tooltip.Content>['placement'];
const SHADOW = '0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)'; // shadow-md

// The bar's classes that change with its state.
/** The whole frame: the bar on the side it is anchored to. */
const frameClass = tv({
  // The bar at the frame's left: it grows and shrinks to the right, its opener in place.
  base: 'flex h-dvh w-full justify-start',
  variants: { up: { true: 'items-end', false: 'items-start' } },
});
/** Around the bar: room for its shadow; `tips`, room for the tooltips on the list's side. */
const boxClass = tv({
  // The bar and its lists at the left: a list wider than the collapsed bar doesn't move it.
  base: 'flex w-max flex-col items-start gap-1 px-2 py-4',
  // Tooltips: room above or below the bar, and wide enough for the longest one, which a collapsed
  // bar isn't (it was cut at the frame's right edge). Only while tooltips can show (MAS-248).
  variants: { tips: { true: 'min-w-80', false: '' }, up: { true: '', false: '' } },
  compoundVariants: [
    { tips: true, up: true, class: 'pt-16' },
    { tips: true, up: false, class: 'pb-16' },
  ],
});
/**
 * Tooltips clear the bar, not only their button: HeroUI's 3 px from the button would put them on
 * the bar's edge (its 4 px padding and its border).
 */
const TIP_OFFSET = 9;
/** The box recording's dot, in its black chip. */
const recDotClass = tv({
  base: 'size-2 rounded-full bg-current',
  variants: { paused: { true: 'opacity-40', false: 'animate-pulse' } },
});
/** The comments' chevron: toward the list. */
const chevronClass = tv({ variants: { up: { true: 'rotate-180', false: '' } } });
type Tab = { id: number; windowId: number };

/**
 * Asks the side panel to act. It is opened first, within the press (Chrome allows it only during a
 * user gesture); the request is written once it opens, never queued for a panel that won't come.
 */
async function toPanel<T extends { at: number }>(
  item: WxtStorageItem<T | null, Record<string, unknown>>,
  request: Omit<T, 'at'>,
) {
  // Through the background: this frame, on a web page, has no `sidePanel` API.
  const error = await toBackground('openPanel');
  if (error) throw new Error(error);
  await item.setValue({ ...request, at: Date.now() } as T);
}

const STARTING = i18n.t('toolkit.starting');

async function inProgress() {
  const s = (await listSessions()).find((x) => x.status === SESSION_STATUS.in_progress);
  return { session: s, comments: s ? await listComments(s.id) : [] };
}

export function Toolkit() {
  const live = useLive(inProgress).value;
  const comments = live?.comments ?? [];
  const [tab, setTab] = useState<Tab>();
  // The page in the tab, for its pins: a single-page app changes it without reloading this frame.
  const [page, setPage] = useState<string>();
  useEffect(() => {
    if (!tab) return;
    const read = (url?: string) => url && setPage(pageKey(url));
    void browser.tabs.get(tab.id).then(
      (t) => read(t.url),
      () => {},
    );
    const updated = (id: number, change: { url?: string }) => id === tab.id && read(change.url);
    browser.tabs.onUpdated.addListener(updated);
    return () => browser.tabs.onUpdated.removeListener(updated);
  }, [tab]);
  // One object per page: a new one each render would send the pins again, closing an open card.
  const pageTab = useMemo<PageTab | undefined>(
    () => (tab && page ? { id: tab.id, page } : undefined),
    [tab, page],
  );
  usePins(comments, pageTab, !!live?.session);
  const capture = useCapture(tab, live?.session?.id);
  // The tab's screen size, as the background keeps it.
  const allViews = useStored(views);
  const view: View = (tab && allViews?.[tab.id]) || {};
  const ui = useStored(toolkitUi) ?? {};
  const pinned = ui.pinned ?? true; // pinned at first (MAS-289)
  const sessionRec = useSessionRecording(live?.session?.id, RECORDING_ENABLED);
  // A comment being written or a box recorded, in any window (the session is shared by all, and
  // the tab may have moved): Done waits, or it would be lost.
  const busyMarks = useStored(captureBusy);
  const marked = anyBusy(busyMarks);
  // Which message: the box is in this window, or in another one (where this page shows none).
  const busyMessage = tab && !busyIn(busyMarks, tab.windowId) ? BUSY_ELSEWHERE : BUSY_MESSAGE;
  const [hover, setHover] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const closing = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(closing.current), []);
  // A tap or click elsewhere on the page takes the focus out of the frame: the bar closes (a tap
  // that opened it has no "pointer left" to close it).
  // The lists close too: open, they keep the bar from collapsing.
  useEffect(() => {
    const left = () => {
      setHover(false);
      setListOpen(false);
      setMoreOpen(false);
    };
    window.addEventListener('blur', left);
    return () => window.removeEventListener('blur', left);
  }, []);
  const [dragging, setDragging] = useState(false);
  const [commandError, setError] = useState<string>(); // a size or panel that failed
  // The comment or recording is finished: why Done waited no longer holds.
  if (!marked && (commandError === BUSY_MESSAGE || commandError === BUSY_ELSEWHERE))
    setError(undefined);
  // Its tab is known now: Done no longer waits for it.
  if (tab && commandError === STARTING) setError(undefined);
  // Chrome took the size away and it couldn't be put back: say why.
  const lost = useStored(viewsLost);
  const lostError = tab && lost?.[tab.id];
  const error = commandError ?? capture.error ?? lostError;
  // From the page: where the list opens, and how wide the bar may be.
  // From the page: where the list opens, and how wide the bar may be.
  const [layout, setLayout] = useState<Layout>({ up: true });
  // The keyboard focus inside keeps it open; a click's focus doesn't (the bar closes as usual).
  const { isFocusVisible: focused, focusProps: focusWithinProps } = useFocusRing({ within: true });
  // MAS-239: a box being recorded on this tab (the side panel records it): the bar shows its
  // time, Pause and Save, and stays open.
  const rec = useStored(tab ? recBox(tab.id) : undefined) ?? undefined;
  const [tick, setTick] = useState(() => Date.now());
  useEffect(() => {
    if (!rec || rec.paused) return;
    const t = setInterval(() => setTick(Date.now()), 500);
    return () => clearInterval(t);
  }, [rec]);
  const recCmd = capture.recCommand;
  const recTime = (() => {
    if (!rec) return '';
    const s = Math.floor((rec.elapsed + (rec.paused ? 0 : Math.max(0, tick - rec.at))) / 1000);
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  })();
  // Never collapsed while something is under way: a capture or its comment box, a box recording,
  // the "…" list, a drag. The comments' list opens from the collapsed bar without opening it.
  const open =
    hover || focused || pinned || moreOpen || dragging || !!rec || capture.step !== 'idle';
  // The grip: out of the bar at rest, its space too (the user's choice over the board's kept
  // space); shown on hover, collapsed, while it is used, and with the keyboard in the bar.
  const gripShown = hover || !open || dragging || !!rec || focused;
  // React Aria's hover (mouse and pen only, not a tap's emulated hover) and focus within.
  // Opened by the bar itself, not by the frame's transparent margin around it…
  const [onBar, setOnBar] = useState(false);
  const { hoverProps: barHover } = useHover({ onHoverChange: setOnBar });
  // …only "…" opens it: the bar opens to its right, so "…" stays under the pointer.
  const { hoverProps: openerHover } = useHover({ onHoverStart: () => setHover(true) });
  // …kept open while the pointer is anywhere in the frame (the list, the tooltips' room), and a
  // moment after it left, so a pointer passing over an edge doesn't make it flicker.
  const { hoverProps: frameHover } = useHover({
    onHoverStart: () => clearTimeout(closing.current),
    onHoverEnd: () => {
      clearTimeout(closing.current);
      closing.current = setTimeout(() => {
        setHover(false);
        // The pointer left the whole toolkit: a focus left inside it (a click, a shortcut) no
        // longer holds it open, unless it is kept open.
        if (!pinned) (document.activeElement as HTMLElement | null)?.blur();
      }, 800);
    },
  });
  // Tooltips toward the middle of the window, where the frame makes room for them.
  const tip: Placement = layout.up ? 'top' : 'bottom';
  // That room exists only while the pointer is on the bar or the keyboard in it (MAS-248).
  // Collapsed too: the comments' tooltip needs it as much as the open bar's.
  const tips = onBar || focused;
  // What sits on the list's side of the bar besides the list: the box's padding (the tooltips'
  // room, or the shadow's), the gap, the list's own border and padding, and the error under the
  // bar when the list opens downward.
  // ponytail: the error counted as up to 3 lines (60px); a longer one can still push the bar.
  const listSide = (tips ? 64 : 16) + 4 + 10 + (!layout.up && open && error ? 60 : 0);

  // On the session's start and end only, not at every change of the database: the page script
  // reads the site's stylesheets on "on".
  const inSession = !!live?.session;
  useEffect(() => toPage(inSession ? 'on' : 'off'), [inSession]);
  // An emulated page taller than the tab: the page script puts the bar at the window's top.
  const tall = !!view.tall;
  useEffect(() => toPage({ top: tall }), [tall]);

  // Its tab, asked again every second until known: the background may be (re)starting. Without it
  // the toolkit can't capture or draw pins on this page.
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const ask = () =>
      void toBackground('whoami')
        .catch(() => undefined)
        .then((found) => (found ? setTab(found) : (t = setTimeout(ask, 1000))));
    ask();
    return () => clearTimeout(t);
  }, []);
  useEffect(() => {
    return fromPage((m) => {
      const layout = (m as { pinpointToolkit?: Layout })?.pinpointToolkit;
      if (layout) setLayout(layout);
    });
  }, []);

  // The frame takes the size of the bar and its list.
  const box = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  // While the bar's layout animation runs, the frame keeps the larger size: shrinking at once,
  // it would cut the bar still drawn at its old size.
  const resizing = useRef(false);
  const last = useRef({ width: 0, height: 0 });
  const report = useRef(() => {});
  const anchoredDown = useRef(layout.up);
  useEffect(() => {
    anchoredDown.current = layout.up;
    report.current();
  }, [layout.up]);
  useLayoutEffect(() => {
    report.current = () => {
      // Layout sizes, not the drawn ones: Motion draws the animation with a transform.
      const b = box.current!;
      const r = bar.current!;
      const width = resizing.current ? Math.max(last.current.width, b.offsetWidth) : b.offsetWidth;
      const height = resizing.current
        ? Math.max(last.current.height, b.offsetHeight)
        : b.offsetHeight;
      last.current = { width, height };
      // Where the bar will be in a frame of this height: the box sits at its bottom when the bar
      // is anchored to the window's bottom, at its top otherwise. Measured in the frame as it is
      // now, it would pair the old frame's place with the new height, and the bar would jump.
      const inBox = r.offsetTop - b.offsetTop;
      const barTop = anchoredDown.current ? height - b.offsetHeight + inBox : inBox;
      // The bar's own width too, with its box's padding: the page keeps the bar inside the window
      // by it, while the frame may be wider (the tooltips' room) and pass the window's edge.
      toPage({
        size: { width, height, barTop, barHeight: r.offsetHeight, barWidth: r.offsetWidth + 16 },
      });
    };
    report.current();
  }, []);
  useResizeObserver({ ref: box, onResize: () => report.current() });

  function saveUi(next: { pinned?: boolean }) {
    void toolkitUi.setValue(next);
  }

  function panel(request: Omit<OpenSessionRequest, 'at'>) {
    if (!tab) return Promise.resolve(false); // the buttons wait for it
    setError(undefined);
    // To its window: only that window's side panel takes it (MAS-249). True once it took it.
    return toPanel(openSession(tab.windowId), request).then(
      () => true,
      (e: Error) => (setError(i18n.t('toolkit.panelFailed', [e.message])), false),
    );
  }
  /**
   * MAS-253: Done ends the session. The side panel opens on it (within the press, as Chrome
   * requires), to send its comments; with no session in progress, the toolkit leaves the page.
   */
  function done() {
    const s = live?.session;
    if (!s) return;
    // Its window unknown, the panel can't be opened there.
    if (!tab) {
      // Asked when the toolkit loaded; that may have failed (the background restarting): again.
      void toBackground('whoami').then(setTab, () => {});
      return setError(STARTING);
    }
    // Synchronous, so the panel opens within the press. A closed panel or window clears its mark (captureBusy).
    if (marked) return setError(busyMessage);
    setListOpen(false);
    // Ended once the panel shows it (MAS-259): a panel that can't open leaves it in progress.
    void panel({ id: s.id }).then((opened) => {
      if (opened)
        void setSessionStatus(s.id, SESSION_STATUS.ended).catch((e: Error) =>
          setError(i18n.t('toolkit.endFailed', [e.message])),
        );
    });
  }
  // MAS-265: each capture tool's keyboard shortcut. Alt+Shift+key always works (the page hears it
  // when Chrome doesn't); one set at chrome://extensions/shortcuts shows too, read again each time
  // the tools open.
  const [shortcuts, setShortcuts] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!open) return;
    void browser.commands
      .getAll()
      .then((all) =>
        setShortcuts(Object.fromEntries(all.map((c) => [c.name ?? '', c.shortcut ?? '']))),
      )
      .catch(() => {});
  }, [open]);
  const keyOf = (command: string) => `Alt+Shift+${SHORTCUTS[command]!.key}`;
  const withKey = (label: string, command: string) => {
    const set = shortcuts[command];
    const keys =
      set && set !== keyOf(command)
        ? i18n.t('toolkit.keyOr', [keyOf(command), set])
        : keyOf(command);
    return `${label} · ${keys}`;
  };
  function startCapture(cursor: CaptureMode) {
    setListOpen(false);
    setError(undefined);
    capture.clearError();
    void capture.start(cursor);
  }
  /**
   * A comment of the list: its pin opens on this page. On another page, that page opens in this
   * tab, and its toolkit opens the pin once drawn (revealComment).
   */
  function reveal(id: string) {
    const c = comments.find((x) => x.id === id);
    if (!tab || !c) return;
    if (page && pageOf(c) === page) {
      void toTab(tab.id, { type: MSG.reveal, id });
      return;
    }
    if (!c.page_url) return;
    void revealComment(tab.id)
      .setValue({ at: Date.now(), id })
      .then(() => browser.tabs.update(tab.id, { url: c.page_url }))
      .catch((e: Error) => setError(i18n.t('toolkit.openPageFailed', [e.message])));
  }
  // The comment asked for before this page opened: tried until the page has drawn its pins (a
  // slow page takes a few seconds).
  const ready = !!pageTab && !!live;
  useEffect(() => {
    if (!ready || !tab) return;
    let t: ReturnType<typeof setInterval> | undefined;
    void takeRequest(revealComment(tab.id)).then((request) => {
      if (!request) return;
      let tries = 0;
      t = setInterval(() => {
        void toTab(tab.id, { type: MSG.reveal, id: request.id }).then(
          (found) => (found === true || ++tries >= 12) && clearInterval(t),
        );
      }, 800);
    });
    return () => clearInterval(t);
  }, [ready, tab]);

  /** Resolves once the page shows the change; false if it failed (the error is shown). */
  function show(change: ViewChange) {
    setError(undefined);
    return toBackground('view', change).then(
      (e: string | undefined) => {
        setError(e && i18n.t('toolkit.changePageFailed', [e]));
        return !e;
      },
      (e: Error) => {
        setError(i18n.t('toolkit.changePageFailed', [e.message]));
        return false;
      },
    );
  }
  const screen = (s?: Screen) => void show({ screen: s ?? 'laptop' });

  // The grip. The pointer: total distance from where the drag started, in screen pixels, since
  // the frame moves with the bar (frame coordinates, as React Aria's useMove measures them, would
  // shift under the pointer). Pointer capture keeps the events coming past the frame's edge.
  const drag = useRef<{ id: number; x: number; y: number }>(undefined);
  const pointer = {
    onPointerDown(e: React.PointerEvent) {
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = { id: e.pointerId, x: e.screenX, y: e.screenY };
      setDragging(true);
      toPage({ drag: 'start' });
    },
    onPointerMove(e: React.PointerEvent) {
      const d = drag.current;
      if (d?.id === e.pointerId) toPage({ drag: { dx: e.screenX - d.x, dy: e.screenY - d.y } });
    },
    // Up, cancelled or capture lost: ended once.
    onLostPointerCapture() {
      if (!drag.current) return;
      drag.current = undefined;
      setDragging(false);
      toPage({ drag: 'end' });
    },
  };
  // The arrow keys, once the grip has the focus: React Aria's useMove (Shift for bigger steps).
  const keys = useRef({ x: 0, y: 0 });
  const { moveProps } = useMove({
    onMoveStart() {
      keys.current = { x: 0, y: 0 };
      toPage({ drag: 'start' });
    },
    onMove(e) {
      const step = e.shiftKey ? 50 : 10;
      keys.current = { x: keys.current.x + e.deltaX * step, y: keys.current.y + e.deltaY * step };
      toPage({ drag: { dx: keys.current.x, dy: keys.current.y } });
    },
    onMoveEnd: () => toPage({ drag: 'end' }),
  });

  // The session's comments by the toolkit size they were made at (none chosen: laptop), in the
  // order sizes first appear. Not the window's width: the counts match the size buttons (MAS-259).
  const toolkitSize = (c: (typeof comments)[number]) => c.metadata.screen ?? 'laptop';
  const screens = [...Map.groupBy(comments, (c) => SCREEN_LABEL[toolkitSize(c)]).entries()];
  const row = (c: (typeof comments)[number]) => (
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
  );

  // The list grows out of the bar, from its side.
  // The comments made at each screen size, shown after its button when there are some.
  const perScreen = (key: Screen | 'laptop') =>
    comments.filter((c) => toolkitSize(c) === key).length;
  const withCount = (key: Screen | 'laptop', label: string) => {
    const n = perScreen(key);
    return n ? `${label}, ${i18n.t('toolkit.commentCount', n)}` : label;
  };

  // A narrow page (a phone size): past 80% of its width, the sizes go into "…" first, then the
  // comments (MAS-289); "…" then moves to the right end, the grip, the tools and the session group
  // stay. Their widths are
  // measured with all of them shown, so moving them doesn't change the measure.
  const [hide, setHide] = useState(0);
  const fullWidth = useRef(0);
  const groupWidths = useRef([0, 0]); // sizes, comments, with their separators
  const sizesGroup = useRef<HTMLSpanElement>(null);
  const commentsGroup = useRef<HTMLSpanElement>(null);
  // What the last measure was taken with: when it changes, everything is shown and measured again.
  const measuredFor = useRef('');
  // The count per size, not only the total: each sets its button's width.
  // The grip and the recording's time come and go too, and take room.
  const measureKey = `${perScreen('laptop')}:${perScreen('tablet')}:${perScreen('phone')}:${view.screen}:${layout.avail}:${gripShown}:${!!sessionRec}`;
  useLayoutEffect(() => {
    if (!open || rec || !bar.current) return;
    const key = measureKey;
    // Counts, the size chosen or the room changed while groups are in "…": shown again first, so
    // their new widths are measured (before paint: no flicker).
    if (hide > 0 && key !== measuredFor.current) {
      measuredFor.current = key;
      return setHide(0);
    }
    measuredFor.current = key;
    if (hide === 0) {
      fullWidth.current = bar.current.offsetWidth;
      groupWidths.current = [sizesGroup, commentsGroup].map((g) => g.current?.offsetWidth ?? 0);
    }
    const room = (layout.avail ?? Infinity) * 0.8;
    let n = 0;
    let width = fullWidth.current;
    while (width > room && n < 2) {
      width -= groupWidths.current[n]!;
      if (n === 0) width += MORE_WIDTH - OPENER_WIDTH;
      n += 1;
    }
    if (n !== hide) setHide(n);
    // Measured again when what the bar shows changes: the counts, the comments, the size chosen.
  }, [open, rec, hide, layout.avail, measureKey]);

  // The session's comments: after the sizes, or next to "…" while the bar is collapsed.
  const commentsTool = (
    <span data-comments className="contents">
      <Tool
        label={i18n.t('toolkit.comments')}
        tip={tip}
        isSelected={listOpen}
        onChange={(o) => {
          setListOpen(o);
          if (o) setMoreOpen(false);
        }}
        wide
      >
        <MessageSquare size={16} />
        <span className="tabular-nums">{comments.length}</span>
        <ChevronDown size={14} className={chevronClass({ up: layout.up })} />
      </Tool>
    </span>
  );

  // "…": what doesn't fit, as a list under (or above) the bar, like the comments.
  const more = (
    <Show
      when={moreOpen && hide > 0}
      grow
      className="w-60 overflow-hidden rounded-xl border border-default bg-surface p-1 shadow-md"
    >
      <ListBox
        aria-label={i18n.t('toolkit.more')}
        onAction={(k) => {
          setMoreOpen(false);
          if (k === 'comments') return setListOpen(true);
          screen(k === 'laptop' ? undefined : (k as Screen));
        }}
      >
        {[
          ...(hide >= 1
            ? ([
                ['laptop', i18n.t('toolkit.laptopSize'), Laptop],
                ['tablet', i18n.t('toolkit.tabletSize'), Tablet],
                ['phone', i18n.t('toolkit.phoneSize'), Smartphone],
              ] as const)
            : []),
          ...(hide >= 2
            ? ([['comments', i18n.t('toolkit.comments'), MessageSquare]] as const)
            : []),
        ].map(([id, label, Icon]) => {
          const n = id === 'comments' ? comments.length : perScreen(id);
          const chosen = id !== 'comments' && (view.screen ?? 'laptop') === id;
          return (
            <ListBox.Item key={id} id={id} textValue={label} className="rounded-lg">
              <Icon size={16} className="shrink-0" />
              <span className="flex-1 truncate text-sm">{label}</span>
              {n > 0 && <span className="text-xs text-muted tabular-nums">({n})</span>}
              {chosen && <Check size={14} className="shrink-0" />}
            </ListBox.Item>
          );
        })}
      </ListBox>
    </Show>
  );

  const list = (
    <Show
      when={listOpen}
      grow
      className="w-72 overflow-hidden rounded-xl border border-default bg-surface p-1 shadow-md"
    >
      <Show
        when={comments.length > 0}
        fallback={<p className="px-2 py-1.5 text-sm text-muted">{i18n.t('toolkit.noComments')}</p>}
      >
        <ListBox
          aria-label={i18n.t('toolkit.comments')}
          className="overflow-y-auto"
          // 18rem at most, and never past the window's edge: the room on the list's side, less what
          // else is there (listSide).
          style={{
            maxHeight: layout.room ? `min(18rem, ${layout.room - listSide}px)` : '18rem',
          }}
          onAction={(id) => {
            setListOpen(false);
            const open = () => reveal(String(id));
            // A comment made at another screen size has its pin only at that size: the page
            // switches to it first.
            const c = comments.find((x) => x.id === id);
            const at = c && screenOf(c.metadata);
            const now = view.screen
              ? screenOf({ viewport_width: 0, viewport_height: 0, screen: view.screen })
              : layout.avail && sizeLabel(layout.avail);
            if (!at || !now || now === at) return open();
            void show({ screen: SIZE_SCREEN[at] ?? 'laptop' }).then((ok) => ok && open());
          }}
        >
          {/* Comments at more than one screen size: a section per size, so the reviewer knows
                  which ones the page at its current size shows. One size only: no heading. */}
          {screens.length > 1
            ? screens.map(([size, items]) => (
                <ListBox.Section key={size} id={size}>
                  <Header className="px-2 pt-1.5 pb-0.5 text-xs font-medium text-muted">
                    {SCREEN_NAME[size] ?? size}
                  </Header>
                  {items.map(row)}
                </ListBox.Section>
              ))
            : comments.map(row)}
        </ListBox>
      </Show>
    </Show>
  );

  return (
    // The whole frame. The bar keeps its place in it, centered and on the side it is anchored to
    // (the window's edge it is nearer): the frame keeps its larger size while the bar shrinks, and
    // grows after the bar does, so a box at the frame's corner would jump.
    <div className={frameClass({ up: layout.up })}>
      <div
        ref={box}
        // Room around the bar for its shadow, inside the frame; room for the tooltips on the list's
        // side (the tooltip, its gap and its shadow) only while the pointer is on the bar or the
        // keyboard in it, where tooltips show: elsewhere that strip would take the page's clicks
        // and keep the bar open (MAS-248).
        className={boxClass({ tips, up: layout.up })}
        style={{ maxWidth: layout.avail }}
        {...frameHover}
        onKeyDown={(e) => {
          if (e.key !== 'Escape') return;
          // A list open: it closes, and the focus goes back to the button that opened it (the
          // comments are in "…" when they don't fit).
          if (listOpen || moreOpen) {
            const back = listOpen && hide < 2 ? '[data-comments] button' : '[data-more] button';
            setListOpen(false);
            setMoreOpen(false);
            bar.current?.querySelector<HTMLElement>(back)?.focus();
          } else {
            setHover(false);
            (document.activeElement as HTMLElement | null)?.blur();
          }
        }}
        {...focusWithinProps}
      >
        {layout.up && list}
        {layout.up && more}
        {/* Opening and closing, the bar takes its new size at once (and the frame with it), and
          Motion's layout animation draws the change from the old size. Radius and shadow in
          `style`, where Motion keeps them from stretching. */}
        <Resize
          large
          ref={bar}
          onLayoutAnimationStart={() => (resizing.current = true)}
          onLayoutAnimationComplete={() => {
            resizing.current = false;
            report.current();
          }}
          // What leaves is clipped by the shrinking bar, not left floating past it.
          className="overflow-hidden border border-default bg-surface"
          style={{ borderRadius: 12, boxShadow: SHADOW }}
        >
          <div {...barHover} className="flex items-center">
            {/* A plain button: it only drags, and HeroUI's buttons keep the pointer events. Outside
                  the toolbar, its own tab stop: in it, the arrow keys move between the tools, here
                  they move the bar. Its leaving steps out of the row at once (pop), so the bar shrinks
                  while it fades. */}
            <Show when={gripShown} as="span" layout="position" pop className="flex pl-1">
              <Hint label={i18n.t('toolkit.move')} plain placement={tip} offset={TIP_OFFSET}>
                <button
                  type="button"
                  aria-label={i18n.t('toolkit.move')}
                  className="grid h-8 w-6 cursor-grab touch-none place-items-center rounded-lg text-muted active:cursor-grabbing"
                  {...pointer}
                  onKeyDown={moveProps.onKeyDown}
                >
                  <GripVertical size={16} />
                </button>
              </Hint>
            </Show>
            {/* Every button 32 px high: HeroUI makes small buttons 36 px in a narrow window, and the
                toolkit's frame is one; the bar keeps 40 px open or collapsed. */}
            <Toolbar
              aria-label={i18n.t('toolkit.name')}
              className="h-10 flex-nowrap gap-0.5 p-1 [&_button]:h-8"
            >
              {/* `layout="position"`: kept from stretching with the bar. `pop`: what leaves steps out
                  of the bar at once, so its layout animation carries the new size. */}
              <Show
                when={rec}
                layout="position"
                pop
                className="flex items-center gap-1 whitespace-nowrap"
              >
                {(rec) => (
                  <>
                    {/* The box's own time, in a black chip: not the session's. */}
                    <span className="flex h-7 items-center gap-1.5 rounded-lg bg-foreground px-2 text-sm text-background tabular-nums">
                      <span aria-hidden className={recDotClass({ paused: rec.paused })} />
                      <span aria-label={i18n.t('toolkit.recTime')}>{recTime}</span>
                    </span>
                    <Hint
                      label={rec.paused ? i18n.t('toolkit.recResume') : i18n.t('toolkit.recPause')}
                      placement={tip}
                      offset={TIP_OFFSET}
                    >
                      <Button
                        isIconOnly
                        size="sm"
                        variant="ghost"
                        className="rounded-lg"
                        aria-label={
                          rec.paused ? i18n.t('toolkit.recResume') : i18n.t('toolkit.recPause')
                        }
                        onPress={() => recCmd(rec.paused ? 'resume' : 'pause')}
                      >
                        {rec.paused ? <Play size={16} /> : <Pause size={16} />}
                      </Button>
                    </Hint>
                    <Hint label={i18n.t('toolkit.recSave')} placement={tip} offset={TIP_OFFSET}>
                      <Button size="sm" className="rounded-lg" onPress={() => recCmd('save')}>
                        {i18n.t('common.save')}
                      </Button>
                    </Hint>
                  </>
                )}
              </Show>
              <Show
                when={!rec}
                layout="position"
                pop
                className="flex items-center gap-0.5 whitespace-nowrap"
              >
                {/* The fold icon (unfold when collapsed): hovered, it opens the bar; chosen, it keeps it open. With no room on the
                      right, it moves to the bar's right end and holds what doesn't fit. */}
                <Show when={!(open && hide > 0)} as="span" layout="position" pop className="flex">
                  <span {...openerHover} className="flex">
                    <Tool
                      label={pinned ? i18n.t('toolkit.unpin') : i18n.t('toolkit.pin')}
                      tip={tip}
                      isSelected={pinned}
                      onChange={(p) => saveUi({ ...ui, pinned: p })}
                    >
                      {open ? <FoldHorizontal size={16} /> : <UnfoldHorizontal size={16} />}
                    </Tool>
                  </span>
                </Show>
              </Show>
              <Show
                when={open && !rec}
                layout="position"
                pop
                className="flex items-center gap-0.5 whitespace-nowrap"
              >
                <Separator orientation="vertical" className="h-5" />
                {/* The ways to start a comment (UC-141, MAS-239): each starts the capture at once,
                      during which the bar is hidden; Esc leaves it. The tool stays chosen until the
                      capture ends (its comment saved or thrown away). */}
                {CAPTURE_TOOLS.map(([mode, command, label, Icon]) => (
                  <Tool
                    key={mode}
                    label={withKey(label, command)}
                    tip={tip}
                    isSelected={capture.step !== 'idle' && capture.tool === mode}
                    isDisabled={!tab}
                    aria-keyshortcuts={keyOf(command)}
                    onPress={() => startCapture(mode)}
                  >
                    <Icon size={16} />
                  </Tool>
                ))}
                <Show when={hide < 1} as="span" layout="position" pop className="flex">
                  <span ref={sizesGroup} className="flex items-center gap-0.5">
                    <Separator orientation="vertical" className="h-5" />
                    <ToggleButtonGroup
                      aria-label={i18n.t('toolkit.screenSize')}
                      isDetached
                      size="sm"
                      selectionMode="single"
                      disallowEmptySelection
                      selectedKeys={[view.screen ?? 'laptop']}
                      className="gap-1"
                    >
                      <Tool
                        id="laptop"
                        label={withCount('laptop', i18n.t('toolkit.laptopSize'))}
                        wide={perScreen('laptop') > 0}
                        tip={tip}
                        onPress={() => screen(undefined)}
                      >
                        <Laptop size={16} />
                        <Count n={perScreen('laptop')} />
                      </Tool>
                      <Tool
                        id="tablet"
                        label={withCount('tablet', i18n.t('toolkit.tabletSizeFull'))}
                        wide={perScreen('tablet') > 0}
                        tip={tip}
                        onPress={() => screen('tablet')}
                      >
                        <Tablet size={16} />
                        <Count n={perScreen('tablet')} />
                      </Tool>
                      <Tool
                        id="phone"
                        label={withCount('phone', i18n.t('toolkit.phoneSizeFull'))}
                        wide={perScreen('phone') > 0}
                        tip={tip}
                        onPress={() => screen('phone')}
                      >
                        <Smartphone size={16} />
                        <Count n={perScreen('phone')} />
                      </Tool>
                    </ToggleButtonGroup>
                  </span>
                </Show>
              </Show>
              {/* The comments: one button, open or collapsed (next to "…" then), so it slides to its
                    place instead of leaving and coming back. Collapsed, a tap opens their list and
                    the bar stays collapsed. On a narrow page, in
                    "…" once the sizes are. */}
              <Show
                when={!rec && (!open || hide < 2)}
                as="span"
                layout="position"
                pop
                className="flex"
              >
                <span ref={commentsGroup} className="flex items-center gap-0.5">
                  <Show when={open} as="span" layout="position" pop className="flex">
                    <Separator orientation="vertical" className="h-5" />
                  </Show>
                  {commentsTool}
                </span>
              </Show>
              <Show
                when={open && !rec}
                layout="position"
                pop
                className="flex items-center gap-0.5 whitespace-nowrap"
              >
                {/* UC-51: the session recording, started from the side panel or the right-click
                      menu. Recording: a pause icon and the time in gray; paused by the reviewer, a
                      dot and the time, which resumes it. */}
                {/* Its own divider: none between the comments and Done. */}
                <Show
                  when={sessionRec}
                  as="span"
                  layout="position"
                  pop
                  className="flex items-center gap-0.5"
                >
                  {(sessionRec) => (
                    <>
                      <Separator orientation="vertical" className="h-5" />
                      <Hint
                        label={
                          sessionRec.held
                            ? i18n.t('toolkit.tabRecResume')
                            : i18n.t('toolkit.tabRecPause')
                        }
                        placement={tip}
                        offset={TIP_OFFSET}
                      >
                        <Button
                          size="sm"
                          variant="ghost"
                          className="rounded-lg px-1.5 text-muted"
                          aria-label={`${sessionRec.held ? i18n.t('toolkit.tabRecResume') : i18n.t('toolkit.tabRecPause')}, ${sessionRec.time}`}
                          onPress={sessionRec.held ? sessionRec.resume : sessionRec.pause}
                        >
                          {sessionRec.held ? (
                            <Circle size={10} fill="currentColor" />
                          ) : (
                            <Pause size={16} />
                          )}
                          <span role="timer" className="tabular-nums">
                            {sessionRec.time}
                          </span>
                        </Button>
                      </Hint>
                    </>
                  )}
                </Show>
                {/* Never disabled: a press while a comment is open says why it waits. */}
                <Hint label={i18n.t('toolkit.done')} placement={tip} offset={TIP_OFFSET}>
                  <Button size="sm" variant="primary" className="rounded-lg" onPress={done}>
                    {i18n.t('toolkit.doneLabel')}
                  </Button>
                </Hint>
                {/* No room on the right: "…" at the bar's right end, with what doesn't fit (the sizes,
                    then the comments). `pop`, so the bar's layout animation carries its new width. */}
                <Show
                  when={hide > 0}
                  as="span"
                  layout="position"
                  pop
                  className="flex items-center gap-0.5"
                >
                  <Separator orientation="vertical" className="h-5" />
                  <span data-more {...openerHover} className="flex">
                    <Tool
                      label={i18n.t('toolkit.more')}
                      tip={tip}
                      isSelected={moreOpen}
                      onChange={(o) => {
                        setMoreOpen(o);
                        if (o) setListOpen(false);
                      }}
                    >
                      <Ellipsis size={16} />
                    </Tool>
                  </span>
                </Show>
              </Show>
            </Toolbar>
          </div>
        </Resize>
        {!layout.up && list}
        {!layout.up && more}
        <Show
          when={open && error}
          as="p"
          role="alert"
          className="max-w-72 rounded-lg bg-surface px-2 py-1 text-xs text-danger shadow-md"
        >
          {error}
        </Show>
      </div>
    </div>
  );
}

/** The ways to start a comment, in the bar's order (MAS-289): element, rectangle, record. */
const CAPTURE_TOOLS = [
  ['element', 'select-element', i18n.t('toolkit.selectElement'), SquareDashedMousePointer],
  ['area', 'draw-area', i18n.t('toolkit.drawArea'), Crop],
  ['record', 'record-box', i18n.t('toolkit.recordBox'), Video],
] as const satisfies readonly (readonly [CaptureMode, string, string, unknown])[];

/** "…" at the right end, with its separator, when something doesn't fit. */
const MORE_WIDTH = 42;
/** "…" at the left, which moves to the right end then. */
const OPENER_WIDTH = 34;
/** Each toolkit size, named as `screenOf` names a screen size. */
const SCREEN_LABEL = { laptop: 'Desktop', tablet: 'Tablet', phone: 'Mobile' } as const;

/** "(n)" after a size's icon: the comments made at that size, when there are some. */
const Count = ({ n }: { n: number }) =>
  n > 0 ? <span className="text-xs tabular-nums">({n})</span> : null;

/**
 * HeroUI's ghost look as it is, chosen state included (the user's choice for the toolkit), with the
 * panel's small rounding. `!`: a detached group gives its buttons HeroUI's pill rounding.
 */
const CHOSEN = 'rounded-lg!';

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
  isDisabled?: boolean;
  'aria-keyshortcuts'?: string;
  onChange?: (selected: boolean) => void;
  onPress?: () => void;
}) {
  return (
    <Hint label={label} placement={tip} offset={TIP_OFFSET}>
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
