import type { Step } from '@/features/selection/trail';
import type { ViewportRect } from '@/features/selection/crop';
import type { CommentElement, PageState } from '@/lib/db';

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
  | { type: 'pinpoint:select-start' }
  | { type: 'pinpoint:select-stop' }
  | { type: 'pinpoint:compose' } // floating comment box next to the selected element
  | { type: 'pinpoint:compose-close' }
  | { type: 'pinpoint:ping' }
  /**
   * The session's comments on this page, drawn as pins (UC-74). Reply: for each, whether the page
   * still has its element, and the window width.
   */
  | { type: 'pinpoint:pins'; pins: Pin[] }
  /** Scrolls to the pin and opens its card. Reply: whether the element was found. */
  | { type: 'pinpoint:reveal'; id: string };

export interface Pin {
  /** The comment's id: its card reads the comment itself. */
  id: string;
  n: number;
  selector: string;
}

/** Content script → side panel. */
export type FromPage =
  /** `rect`: the selected element in the viewport (CSS px), ready for the screenshot. */
  | { type: 'pinpoint:selected'; context: PageContext; rect: ViewportRect }
  | { type: 'pinpoint:select-cancelled' }
  | { type: 'pinpoint:compose-save'; text: string }
  | { type: 'pinpoint:compose-cancel' }
  /** One step of the interaction trail (UC-108), kept by the background. */
  | { type: 'pinpoint:step'; page: PageState; step?: Step };

/**
 * Background → side panel, through chrome.storage.session: the panel may still be opening when
 * the menu is clicked, so it picks the request up when it starts. Older than 15 s is ignored.
 */
export const CONTEXT_COMMENT_KEY = 'pinpoint_context_comment';
export interface ContextCommentRequest {
  at: number;
}

/** Background → side panel, for the keyboard shortcut. */
export type FromBackground = { type: 'pinpoint:shortcut-select' };

/** Side panel → the recorder (offscreen document, MAS-76). Only it holds the tab's stream. */
export type ToRecorder =
  | { type: 'pinpoint:rec-start'; streamId: string; sessionId: string; tabId: number }
  | { type: 'pinpoint:rec-pause' }
  | { type: 'pinpoint:rec-resume' }
  | { type: 'pinpoint:rec-stop' } // answers once the video is saved
  | { type: 'pinpoint:rec-state' }; // answers with a RecorderState

/** Recorder → side panel: the recording ended and its video is saved, or `error` says why not. */
export type FromRecorder = { type: 'pinpoint:recording-ended'; sessionId: string; error?: string };

export interface RecorderState {
  sessionId: string;
  tabId: number;
  paused: boolean;
  /** Recorded time, in ms, not counting pauses, at `at`. */
  elapsed: number;
  at: number;
}
