// Requests to the background, typed both ways (@webext-core/messaging): each name, what it sends
// and what it answers. The background answers them; the toolkit and the side panel ask.
import { defineExtensionMessaging } from '@webext-core/messaging';
import type { ViewChange } from './messages';

interface ToBackground {
  /** The sender's tab. */
  whoami(): { id: number; windowId: number } | undefined;
  /** Shows the sender's tab this way. Answers an error message, or nothing. */
  view(change: ViewChange): string | undefined;
  /** A screenshot of an emulated tab, as Chrome draws it for the page: a data URL, or nothing. */
  viewShot(tabId: number): string | undefined;
  /**
   * Opens the side panel in the sender's window: the toolkit's frame, on a web page, has no
   * `sidePanel` API. Sent within the press, which Chrome counts as the user's action. Answers an
   * error message, or nothing.
   */
  openPanel(): string | undefined;
  /** Closes the side panel of the sender's window: a comment box opened there (MAS-263). */
  closePanel(): void;
  /**
   * Starts the session asked for by the popup's Start session (pendingStart), once its site is
   * allowed. Also run when Chrome grants all sites, in case the prompt closed the popup.
   */
  startPending(): void;
  /** Marks the sender's tab busy or not (captureBusy): the background writes it, one at a time. */
  setBusy(busy: boolean): Promise<void>;
}

export const { sendMessage: toBackground, onMessage: inBackground } =
  defineExtensionMessaging<ToBackground>();
