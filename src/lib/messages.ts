import type { Step } from '@/features/selection/trail';
import type { ViewportRect } from '@/features/selection/crop';
import type { CommentElement, PageState } from '@/lib/db';

export type Area = NonNullable<CommentElement['area']>;

// Messages between the side panel (owns sessions and storage) and the content script (the page).

/** What the page knows about the selected element at capture time. */
export interface PageContext {
  page_url: string;
  page_title?: string;
  viewport_width: number;
  viewport_height: number;
  element?: CommentElement;
}

/** Side panel → content script. */
export type ToPage =
  /** `element`: a click selects a page element (MAS-235); otherwise a rectangle is drawn. */
  | { type: 'pinpoint:select-start'; mode?: CaptureMode }
  | { type: 'pinpoint:select-stop' }
  /** The floating comment box next to the selection; `fixed`: a recorded box, not resizable. */
  | { type: 'pinpoint:compose'; fixed?: boolean }
  | { type: 'pinpoint:compose-close' }
  /** MAS-239: the box being recorded, outlined just outside it (so it isn't in the video). */
  | { type: 'pinpoint:rec-box'; rect: { x: number; y: number; width: number; height: number } }
  | { type: 'pinpoint:rec-box-end' }
  | { type: 'pinpoint:ping' }
  /**
   * The session's comments on this page, drawn as pins (UC-74). Reply: for each, whether the page
   * still has its element, and the window width.
   */
  | {
      type: 'pinpoint:pins';
      pins: Pin[];
      /** The emulated screen size (`screenOf`), when there is one: the window's width may not say it. */
      current?: string;
    }
  /** Scrolls to the pin and opens its card. Reply: whether the element was found. */
  | { type: 'pinpoint:reveal'; id: string; edit?: boolean };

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
  /** The connected person (MAS-221), the comments' author. */
  author?: { name: string; avatar_url?: string };
}

/** Content script → side panel. */
export type FromPage =
  /** MAS-239: the toolkit's Pause, Resume and Save, and Esc on the page (discard). */
  | { type: 'pinpoint:rec-box-cmd'; cmd: 'pause' | 'resume' | 'save' | 'discard' }
  /** The page script is ready to draw pins: the side panel sends them now. */
  | { type: 'pinpoint:here' }
  /** `rect`: the selected element in the viewport (CSS px), ready for the screenshot. */
  | { type: 'pinpoint:selected'; context: PageContext; rect: ViewportRect }
  | { type: 'pinpoint:select-cancelled' }
  /** The reviewer resized the rectangle of the comment being written. */
  | { type: 'pinpoint:compose-area'; area: Area }
  /** The reviewer resized a comment's rectangle on the page. */
  | { type: 'pinpoint:area'; id: string; area: Area }
  /** `images`: pasted or dropped images, as data URLs (messages carry JSON only, UC-49). */
  | { type: 'pinpoint:compose-save'; text: string; images?: string[] }
  | { type: 'pinpoint:compose-cancel' }
  /** One step of the interaction trail (UC-108), kept by the background. */
  | { type: 'pinpoint:step'; page: PageState; step?: Step }
  /** `at`: set by the content script, never by the page (its clock may be faked). */
  | { type: 'pinpoint:log'; entry: ConsoleEntry; at: string };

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

/**
 * Background → side panel, through chrome.storage.session: the panel may still be opening when
 * the menu is clicked, so it picks the request up when it starts. Older than 15 s is ignored.
 */
export const CONTEXT_COMMENT_KEY = 'pinpoint_context_comment';
export interface ContextCommentRequest {
  at: number;
  /** The window it comes from: only that window's side panel takes it (MAS-249). */
  windowId?: number;
  /** From the toolkit's cursors; the right-click menu draws a rectangle. */
  mode?: CaptureMode;
}
/** `record` (MAS-239): a box is drawn, then what happens in it is recorded. */
export type CaptureMode = 'area' | 'element' | 'record';

/** MAS-239: the box recording in progress, kept by the side panel for the toolkit. */
export const REC_BOX_KEY = 'pinpoint_rec_box';
export interface RecBoxState {
  tabId: number;
  paused: boolean;
  /** Time recorded before `at`, in ms; it runs from `at` while not paused. */
  elapsed: number;
  at: number;
}

/**
 * Toolkit → side panel, as above: a comment chosen in the toolkit's list (MAS-236). The panel
 * opens its page if needed and its pin.
 */
export const REVEAL_COMMENT_KEY = 'pinpoint_reveal_comment';
export interface RevealCommentRequest {
  at: number;
  /** The window it comes from: only that window's side panel takes it (MAS-249). */
  windowId?: number;
  id: string;
}

/** The screen sizes the toolkit emulates (MAS-237); laptop is the window as it is. */
export const SCREENS = {
  tablet: { width: 768, height: 1024, deviceScaleFactor: 2 },
  phone: { width: 390, height: 844, deviceScaleFactor: 3 },
} as const;
export type Screen = keyof typeof SCREENS;
/** How a tab is shown: its emulated size and color scheme (MAS-237, MAS-238). Unset: as it is. */
export interface View {
  screen?: Screen;
  scheme?: 'light' | 'dark';
  /**
   * Set by the background: the emulated page is taller than the tab, so its bottom is out of
   * view (the page keeps its real size); the toolkit goes to the top of the window.
   */
  tall?: boolean;
}
/** A change the toolkit asks for, on top of the tab's current view. `laptop`: no size emulated. */
export interface ViewChange {
  screen?: Screen | 'laptop';
  scheme?: 'light' | 'dark';
}
/** The views of the tabs, by tab id, in session storage: kept by the background. */
export const VIEWS_KEY = 'pinpoint_views';
/** By tab id: why Chrome took the tab's view away and Pinpoint couldn't put it back. */
export const VIEW_LOST_KEY = 'pinpoint_view_lost';

/** Toolkit and side panel → background. */
export type ToBackground =
  /** Reply: the sender's tab ({ id, windowId }). */
  | { type: 'pinpoint:whoami' }
  /** Shows the sender's tab this way. Reply: an error message, or nothing. */
  | { type: 'pinpoint:view'; change: ViewChange }
  /** A screenshot of an emulated tab, as Chrome draws it for the page. Reply: a data URL, or nothing. */
  | { type: 'pinpoint:view-shot'; tabId: number }
  /**
   * Opens the side panel in the sender's window: the toolkit's frame, on a web page, has no
   * `sidePanel` API. Sent within the press, which Chrome counts as the user's action. Reply: an
   * error message, or nothing.
   */
  | { type: 'pinpoint:open-panel' };

/** Side panel → the recorder (offscreen document, MAS-76). Only it holds the tab's stream. */
export type ToRecorder =
  | { type: 'pinpoint:rec-start'; streamId: string; sessionId: string; tabId: number }
  /** `byReviewer`: their own pause, from the record button; only they resume it (UC-51). */
  | { type: 'pinpoint:rec-pause'; byReviewer?: boolean }
  /** `keepPaused`: the reviewer lets go of their pause while something else still holds it. */
  | { type: 'pinpoint:rec-resume'; byReviewer?: boolean; keepPaused?: boolean }
  | { type: 'pinpoint:rec-stop' } // answers once the video is saved
  | { type: 'pinpoint:rec-state' }; // answers with a RecorderState

/** Recorder → side panel: the recording ended and its video is saved, or `error` says why not. */
export type FromRecorder =
  | { type: 'pinpoint:recording-ended'; sessionId: string; error?: string }
  /** From the background: the right-click menu started a recording. */
  | { type: 'pinpoint:recording-started' };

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
