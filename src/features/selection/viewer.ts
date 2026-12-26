// The page script's side of the viewer opened from the side panel: a frame over the whole page
// (entrypoints/viewer), in a closed shadow root like the card's. Only the side panel opens it, on
// its own line (onViewerLine): the page can't open it, choose what it shows, or read its media,
// which the frame reads from the extension itself (by the comment's id).
import { i18n } from '#i18n';
import { onViewerLine, type FromViewer, type ToViewer } from '@/lib/messages';
import { warmFrame } from './connectFrame';

export function createViewer() {
  let warm: { layer: HTMLElement; frame: ReturnType<typeof warmFrame> } | undefined;
  // The line of the viewer shown now: a newer line (another click in the panel) takes its place.
  let current: Browser.runtime.Port | undefined;

  function ready() {
    if (warm?.layer.isConnected) return warm;
    warm?.layer.remove();
    const layer = document.createElement('pinpoint-viewer');
    // In the top layer, over the page's own dialogs.
    layer.setAttribute('popover', 'manual');
    layer.style.cssText =
      'position:fixed;inset:0;width:100vw;height:100vh;max-width:none;max-height:none;margin:0;' +
      'border:0;padding:0;background:transparent;overflow:hidden;z-index:2147483647;';
    const root = layer.attachShadow({ mode: 'closed' });
    const frame = warmFrame(browser.runtime.getURL('/viewer.html'), (m) => {
      if (m === 'close') hide(true);
    });
    const box = frame.frame;
    box.title = i18n.t('media.viewer');
    box.setAttribute('allowtransparency', 'true');
    // Transparent, as the frame's own page: the reviewed page shows behind the viewer.
    box.style.cssText =
      'position:fixed;inset:0;width:100%;height:100%;border:0;margin:0;padding:0;' +
      'background:transparent;color-scheme:light dark;';
    box.addEventListener('load', () => current && box.focus());
    root.append(box);
    document.documentElement.append(layer);
    return (warm = { layer, frame });
  }

  /** `tell`: closed on the page (×, Esc, a click beside the image): the panel is told. */
  function hide(tell: boolean) {
    const port = current;
    current = undefined;
    if (!warm) return;
    warm.frame.hide();
    if (warm.layer.matches(':popover-open')) warm.layer.hidePopover();
    if (tell) port?.postMessage('closed' satisfies FromViewer);
  }

  const stop = onViewerLine((port) => {
    port.onMessage.addListener((m: ToViewer) => {
      if (!m || typeof m !== 'object' || !('show' in m)) return;
      let w: typeof warm;
      try {
        w = ready();
      } catch {
        return; // the extension was reloaded: this copy of the script is cut off
      }
      current = port;
      w.frame.show(m.show);
      if (!w.layer.matches(':popover-open')) w.layer.showPopover();
      w.frame.frame.focus(); // Esc then works on the page too
    });
    // The panel closed it, closed itself, or opened another viewer since.
    port.onDisconnect.addListener(() => port === current && hide(false));
  });

  return {
    close: () => hide(true),
    dispose() {
      stop();
      hide(false);
      warm?.layer.remove();
      warm = undefined;
    },
  };
}
