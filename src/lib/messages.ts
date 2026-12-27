import type { Step } from '@/features/selection/trail';
import type { ViewportRect } from '@/features/selection/crop';
import type { Agent, CommentElement, PageState } from '@/lib/db';
import type { Screen as Screenful } from '@/features/ai/screen';
import { MSG } from './messageNames.ts';

export type Area = NonNullable<CommentElement['area']>;

// Messages between the extension (the toolkit's frame captures, MAS-289) and the content script (the page).

/** What the page knows about the selected element at capture time. */
export interface PageContext {
  page_url: string;
  page_title?: string;
  viewport_width: number;
  viewport_height: number;
  element?: CommentElement;
}

/** Extension → content script. */
export type ToPage =
  /** `element`: a click selects a page element (MAS-235); otherwise a rectangle is drawn. */
  | { type: typeof MSG.selectStart; mode?: CaptureMode }
  /** `boxNext`: the comment box opens next, so the toolkit stays hidden (MAS-263). */
  | { type: typeof MSG.selectStop; boxNext?: boolean }
  /** The floating comment box next to the selection; `fixed`: a recorded box, not resizable. */
  | { type: typeof MSG.compose; fixed?: boolean }
  | { type: typeof MSG.composeClose }
  /** MAS-239: the box being recorded, outlined just outside it (so it isn't in the video). */
  | { type: typeof MSG.recBox; rect: { x: number; y: number; width: number; height: number } }
  | { type: typeof MSG.recBoxEnd }
  | { type: typeof MSG.ping }
  /**
   * The session's comments on this page, drawn as pins (UC-74). Reply: for each, whether the page
   * still has its element, and the window width.
   */
  | {
      type: typeof MSG.pins;
      pins: Pin[];
      /** The size chosen in the toolkit (`screenOf`); none is Laptop, whatever the width (MAS-262). */
      current?: string;
    }
  /** Scrolls to the pin and opens its card. Reply: whether the element was found. */
  | { type: typeof MSG.reveal; id: string; edit?: boolean }
  /** MAS-300: the reviewer removed this site: the page script stops and leaves the page. */
  | { type: typeof MSG.siteRemoved }
  /**
   * An agent reads the page (UC-195). Reply: a ScreenRead, once Pinpoint and what the visitor
   * typed are out of the picture. `read` names this reading for describeParts.
   */
  | { type: typeof MSG.readScreen; read: string; agent: Agent }
  /** The picture is taken: everything shows again. Reply: whether all was hidden until now. */
  | { type: typeof MSG.pictureTaken; read: string }
  /** The agent has answered. Reply: a PageContext (or null, gone from the page) for each part. */
  | { type: typeof MSG.describeParts; read: string; parts: number[] };

/** The page as an agent gets it, without its picture. */
export interface ScreenRead {
  page_url: string;
  screen: Screenful;
  /** What the agent's tool measured. */
  measured: string[];
}

export interface Pin {
  /** The comment's id: its card reads the comment itself. */
  id: string;
  n: number;
  selector: string;
  /** The drawn rectangle, from the element's corner; without one, the element itself. */
  area?: Area;
  /** The element's size when the comment was made: `area` is in it (pins.ts scales it). */
  size?: { width: number; height: number };
  /** The screen size the comment was made at (`screenOf`): its pin shows only at that size. */
  screen?: string;
  /** For the pill shown on hover (MAS-222): the first line of the comment, and when. */
  text?: string;
  /** MAS-239: a recorded box (the comment has a video): its rectangle can't be resized. */
  recorded?: boolean;
  created_at?: string;
  /**
   * Who wrote it: the connected person (MAS-221), the AI, or the client who found it (`client`:
   * named in full, where a person's first name is enough).
   */
  author?: { name: string; avatar_url?: string; client?: boolean } | 'ai';
}

/** Content script → extension. */
export type FromPage =
  /** MAS-239: the toolkit's Pause, Resume and Save, and Esc on the page (discard). */
  | { type: typeof MSG.recBoxCmd; cmd: 'pause' | 'resume' | 'save' | 'discard' }
  /** The page script is ready to draw pins: the side panel sends them now. */
  | { type: typeof MSG.here }
  /** `rect`: the selected element in the viewport (CSS px), ready for the screenshot. */
  | { type: typeof MSG.selected; context: PageContext; rect: ViewportRect }
  | { type: typeof MSG.selectCancelled }
  /** The reviewer resized the rectangle of the comment being written. */
  | { type: typeof MSG.composeArea; area: Area }
  /** The reviewer resized a comment's rectangle on the page. */
  | { type: typeof MSG.area; id: string; area: Area }
  /**
   * `images`: pasted or dropped images, as data URLs (messages carry JSON only, UC-49). Answered
   * `true` once stored, or with why not.
   */
  | { type: typeof MSG.composeSave; text: string; images?: string[] }
  | { type: typeof MSG.composeCancel }
  /** A capture tool's shortcut, pressed on the page (SHORTCUTS). */
  | { type: typeof MSG.shortcut; mode: CaptureMode }
  /** The comment box now holds text or images, or no longer does (MAS-259). */
  | { type: typeof MSG.composeWritten; written: boolean }
  /** A comment box opened in that window: its side panel closes, unless it holds work (MAS-263). */
  | { type: typeof MSG.panelClose; windowId: number }
  /** One step of the interaction trail (UC-108), kept by the background. */
  | { type: typeof MSG.step; page: PageState; step?: Step }
  /** `at`: set by the content script, never by the page (its clock may be faked). */
  | { type: typeof MSG.log; entry: ConsoleEntry; at: string };

/** A console entry of the reviewed page (entrypoints/console.ts, UC-50). */
export interface ConsoleEntry {
  level: 'debug' | 'log' | 'info' | 'warn' | 'error';
  message: string;
  page_url: string;
}
/** The page's world → the content script: an entry as JSON text, on this document event. */
export const CONSOLE_EVENT = 'pinpoint-console-entry';
/** The content script → the page's world: it listens, entries held so far can come. */
export const CONSOLE_READY = 'pinpoint-console-ready';
export const MAX_LOG_TEXT = 2000;
const LEVELS = new Set(['debug', 'log', 'info', 'warn', 'error']);

/**
 * An entry as the page sent it, checked: the page's own scripts can send one too. Anything that
 * isn't a known level with text and a web address is dropped.
 */
export function readConsoleEntry(detail: unknown): ConsoleEntry | undefined {
  if (typeof detail !== 'string' || detail.length > MAX_LOG_TEXT * 4) return;
  let e: Partial<Record<keyof ConsoleEntry, unknown>>;
  try {
    e = JSON.parse(detail);
  } catch {
    return;
  }
  const { level, message, page_url } = e ?? {};
  if (typeof level !== 'string' || !LEVELS.has(level)) return;
  if (typeof message !== 'string' || typeof page_url !== 'string' || !/^https?:/.test(page_url))
    return;
  return {
    level: level as ConsoleEntry['level'],
    message: message.slice(0, MAX_LOG_TEXT),
    page_url,
  };
}

export interface ContextCommentRequest {
  at: number;
  /** From the toolkit's cursors; the right-click menu draws a rectangle. */
  mode?: CaptureMode;
}
/** `record` (MAS-239): a box is drawn, then what happens in it is recorded. */
export type CaptureMode = 'area' | 'element' | 'record';

/**
 * MAS-265: the capture tools' keyboard shortcuts, Alt+Shift+key, by Chrome command name
 * (wxt.config.ts). The reviewed page hears them too: Chrome doesn't always give an extension its
 * keys (an unpacked one reloaded, or a key another extension took). When it does, Chrome takes the
 * key first and the page never sees it, so they never run twice.
 */
export const SHORTCUTS: Record<string, { mode: CaptureMode; key: string }> = {
  'draw-area': { mode: 'area', key: 'D' },
  'select-element': { mode: 'element', key: 'S' },
  'record-box': { mode: 'record', key: 'R' },
};

export interface RecBoxState {
  paused: boolean;
  /** Time recorded before `at`, in ms; it runs from `at` while not paused. */
  elapsed: number;
  at: number;
}

/**
 * What the side panel opens on: a session (`id`: the toolkit's Done, MAS-253; the popup's View
 * comments and Send comments, MAS-289), the settings, or else the session list (View sessions).
 */
export interface OpenSessionRequest {
  at: number;
  id?: string;
  settings?: boolean;
  /** The popup's Pause: the panel pauses the session in progress, then shows it to review. */
  pause?: boolean;
}

/** A comment of another page, chosen in the toolkit's list: that page's toolkit opens its pin. */
export interface RevealCommentRequest {
  at: number;
  id: string;
}

/**
 * The screen sizes the toolkit emulates (MAS-237); laptop is the window as it is. The pixel density
 * stays the screen's own (0): emulated, Chrome 159 divides the size of the extension's frames on the
 * page by it, and the toolkit and the comment box are cut. Screenshots are taken from the screen.
 */
export const SCREENS = {
  tablet: { width: 768, height: 1024, deviceScaleFactor: 0 },
  phone: { width: 390, height: 844, deviceScaleFactor: 0 },
} as const;
export type Screen = keyof typeof SCREENS;
/** How a tab is shown: its emulated size (MAS-237). Unset: as it is. */
export interface View {
  screen?: Screen;
  /**
   * Set by the background: the emulated page is taller than the tab, so its bottom is out of
   * view (the page keeps its real size); the toolkit goes to the top of the window.
   */
  tall?: boolean;
}
/** A change the toolkit asks for, on top of the tab's current view. `laptop`: no size emulated. */
export interface ViewChange {
  screen?: Screen | 'laptop';
}

/** Toolkit and side panel → background. */
/** Side panel → the recorder (offscreen document, MAS-76). Only it holds the tab's stream. */
export type ToRecorder =
  | { type: typeof MSG.recStart; streamId: string; sessionId: string; tabId: number }
  /** `byReviewer`: their own pause, from the record button; only they resume it (UC-51). */
  | { type: typeof MSG.recPause; byReviewer?: boolean }
  /** `keepPaused`: the reviewer lets go of their pause while something else still holds it. */
  | { type: typeof MSG.recResume; byReviewer?: boolean; keepPaused?: boolean }
  | { type: typeof MSG.recStop } // answers once the video is saved
  | { type: typeof MSG.recState }; // answers with a RecorderState

/** Recorder → side panel: the recording ended and its video is saved, or `error` says why not. */
export type FromRecorder =
  /** `unsaved`: the error is why the video couldn't be saved (from the recorder, which has no i18n). */
  | { type: typeof MSG.recordingEnded; sessionId: string; error?: string; unsaved?: boolean }
  /** From the background: the right-click menu started a recording. */
  | { type: typeof MSG.recordingStarted };

export interface RecorderState {
  sessionId: string;
  tabId: number;
  paused: boolean;
  /** Paused by the reviewer: a site allowed again, or the session shown again, doesn't resume it. */
  held: boolean;
  /** Recorded time, in ms, not counting pauses, at `at`. */
  elapsed: number;
  at: number;
}

// One way to send and to listen, for every message above: the calls, the "nothing listens" cases
// and the tab check live here, not at each call site. Requests to the background have their own
// typed helper (background.ts).

/** Side panel → background. */
export type FromPanel =
  /**
   * UC-195: run an agent on the page open in `tabId`. The background runs it (the panel can close
   * meanwhile) and writes the chat message, the answer and its drafts in the local tables.
   */
  { type: typeof MSG.runAgent; sessionId: string; tabId: number; agent: Agent };

/** Messages that go to the extension: from a page, a frame, the recorder or the background. */
type ToExtension = FromPage | ToRecorder | FromRecorder | FromPanel;

/**
 * To the extension (the side panel, the background, the recorder): its answer, or undefined when
 * nothing listens or the extension was reloaded meanwhile.
 */
export function toExtension(m: ToExtension): Promise<unknown> {
  try {
    return browser.runtime.sendMessage(m).catch(() => undefined);
  } catch {
    return Promise.resolve(undefined); // the extension was reloaded: this page's script is cut off
  }
}

/** To a tab's page script: its answer, or undefined when Pinpoint isn't on that page. */
export const toTab = <Answer = unknown>(tabId: number, m: ToPage) =>
  browser.tabs.sendMessage(tabId, m).catch(() => undefined) as Promise<Answer | undefined>;

type Sender = Browser.runtime.MessageSender;

/**
 * Listens to the messages sent to this page; `from.tab`: only that tab's. The handler's result is
 * passed on (true: it answers later, through `reply`). Returns the way to stop listening.
 */
export function listen<M extends ToExtension | ToPage>(
  handler: (m: M, sender: Sender, reply: (answer: unknown) => void) => unknown,
  from?: { tab: number },
) {
  const onMessage = (m: M, sender: Sender, reply: (answer: unknown) => void) => {
    if (from && sender.tab?.id !== from.tab) return;
    return handler(m, sender, reply);
  };
  browser.runtime.onMessage.addListener(onMessage);
  return () => browser.runtime.onMessage.removeListener(onMessage);
}

/**
 * A named connection to the background, kept open until closed: the background learns from its
 * end that the page or panel holding it is gone. Opened again if the background restarts.
 * Returns the way to close it.
 */
export function stayConnected(name: string, onConnect?: () => void) {
  let port: Browser.runtime.Port | undefined;
  let stopped = false;
  const connect = () => {
    if (stopped) return;
    try {
      port = browser.runtime.connect({ name });
      onConnect?.(); // each time: what the background forgot with the old port is said again
      port.onDisconnect.addListener(() => setTimeout(connect, 100));
    } catch {
      // The extension was reloaded: this page goes with it.
    }
  };
  connect();
  return () => {
    stopped = true;
    port?.disconnect();
  };
}

/**
 * Images travel inside one message (a comment box to the side panel, the panel to the page's
 * viewer), which Chrome caps: past this together, it would be dropped without a word.
 */
export const MAX_IMAGES_BYTES = 25 * 1024 * 1024;

/**
 * A media of a comment, opened from the side panel over the reviewed page (its viewer frame). A
 * saved comment's media are read there by its id; images not saved yet come as data URLs.
 */
export interface ViewerOpen {
  /** The comment: its screenshot and video (`screenshot`), and its images unless `images`. */
  commentId?: string;
  screenshot?: boolean;
  images?: string[];
  /** The place in the series (its strip's order) to open on. */
  index: number;
}

/** Side panel ⇄ page script, on the viewer's line: what to show; back, that it closed. */
export type ToViewer = { show: ViewerOpen };
export type FromViewer = 'closed';
export const VIEWER_LINE = 'pinpoint-viewer';

/**
 * The side panel's line to the viewer on a tab's page. Closing it (or the panel closing) closes
 * the viewer. `onClosed`: the viewer closed on the page (×, Esc, a click beside the image).
 */
export function viewerLine(tabId: number, onClosed: () => void) {
  const port = browser.tabs.connect(tabId, { name: VIEWER_LINE });
  port.onMessage.addListener((m: FromViewer) => m === 'closed' && onClosed());
  port.onDisconnect.addListener(() => onClosed());
  return {
    show: (open: ViewerOpen) => port.postMessage({ show: open } satisfies ToViewer),
    close: () => port.disconnect(),
  };
}

/**
 * Whether a line to the page script is the viewer's, from Pinpoint itself: a tab's line comes
 * only from the extension, but another extension could name one the same.
 */
export const isViewerLine = (
  port: { name: string; sender?: { id?: string } },
  extensionId: string,
) => port.name === VIEWER_LINE && port.sender?.id === extensionId;

/** The page script's side: each line the side panel opens for the viewer. */
export function onViewerLine(handler: (port: Browser.runtime.Port) => void) {
  const onConnect = (port: Browser.runtime.Port) => {
    if (isViewerLine(port, browser.runtime.id)) handler(port);
  };
  browser.runtime.onConnect.addListener(onConnect);
  return () => browser.runtime.onConnect.removeListener(onConnect);
}

/** What the viewer frame accepts as an opening: anything else is ignored. */
export function readViewerOpen(data: unknown): ViewerOpen | undefined {
  const o = data as Partial<Record<keyof ViewerOpen, unknown>> | undefined;
  if (!o || typeof o !== 'object' || !Number.isInteger(o.index) || (o.index as number) < 0) return;
  if (o.commentId !== undefined && typeof o.commentId !== 'string') return;
  if (o.images !== undefined) {
    if (!Array.isArray(o.images)) return;
    if (!o.images.every((u) => typeof u === 'string' && u.startsWith('data:image/'))) return;
  }
  return {
    commentId: o.commentId as string | undefined,
    screenshot: o.screenshot === true,
    images: o.images as string[] | undefined,
    index: o.index as number,
  };
}
