// The toolkit (MAS-232): a bar floating on the reviewed page while a session is in progress. Like
// the comment box, it is an extension frame (entrypoints/toolkit), which reads the session itself;
// this script only places the frame: at the bottom center of the window (no grip: the toolkit hides
// while a comment is written, so it never needs moving out of the way).

import { i18n } from '#i18n';
import { connectFrame } from './connectFrame';

type Size = { width: number; height: number; barTop: number; barHeight: number };
type FromFrame = { size: Size } | 'on' | 'off' | { top: boolean };

/** The bar's distance from the window's bottom. */
const BOTTOM = 16;

export function createToolkit() {
  let size: Size | undefined;
  let on = false; // a session is in progress
  let hidden = false; // during a capture, out of the screenshot
  let told = ''; // what the frame was last told: where its list opens, and the room it has
  let removed = false; // taken off the page for good
  let atTop = false; // the page is taller than the tab: the bar stays at the window's top

  const layer = document.createElement('pinpoint-toolkit');
  layer.setAttribute('popover', 'manual');
  layer.style.cssText =
    'position:fixed;inset:auto;top:0;left:0;width:0;height:0;margin:0;border:0;padding:0;' +
    'background:transparent;overflow:visible;z-index:2147483645;';
  const root = layer.attachShadow({ mode: 'closed' });
  const frame = document.createElement('iframe');
  frame.title = i18n.t('toolkit.name');
  frame.setAttribute('allowtransparency', 'true');
  frame.style.cssText =
    'position:fixed;width:0;height:0;border:0;margin:0;padding:0;background:transparent;' +
    'color-scheme:light dark;';
  root.append(frame);
  /**
   * Calls the extension, unless it was reloaded or updated: this copy of the script is then cut
   * off, every call throws "Extension context invalidated", and the bar leaves the page (the new
   * copy draws its own on the next load).
   */
  const extension = (call: () => unknown) => {
    try {
      call();
    } catch {
      removed = true;
      layer.remove();
    }
  };
  let toFrame: (m: unknown) => void = () => {};
  extension(
    () => (toFrame = connectFrame(frame, browser.runtime.getURL('/toolkit.html'), fromFrame)),
  );

  /** The bar at the window's bottom center, 16 px from its bottom. */
  function draw() {
    layer.style.display = on && !hidden && size ? '' : 'none';
    if (!size) return;
    const w = document.documentElement.clientWidth;
    const h = innerHeight;
    const left = Math.max((w - size.width) / 2, 0);
    // A page taller than the tab (a tablet size on a laptop): its bottom is out of view, the bar
    // goes to the top of the window, which is always in view.
    const top = atTop
      ? 0
      : Math.min(
          Math.max(h - BOTTOM - size.barTop - size.barHeight, 0),
          Math.max(h - size.height, 0),
        );
    Object.assign(frame.style, {
      left: `${left}px`,
      top: `${top}px`,
      width: `${size.width}px`,
      height: `${size.height}px`,
    });
    // Its list opens above the bar in the lower half of the window, below it in the upper half.
    // On a phone-size page the bar wraps: it may be as wide as the window.
    const up = top + size.barTop > h / 2;
    // Where the bar is meant to be (at the bottom, or at the top), not where the frame's clamp put
    // it: measured from the frame, the room would count the list itself and grow with it.
    const barY = atTop
      ? size.barTop
      : Math.min(Math.max(h - BOTTOM - size.barHeight, 0), h - size.barHeight);
    const layout = {
      up,
      avail: w,
      // The window's room on the list's side of the bar: the list stays inside it (MAS-248).
      room: Math.round(up ? barY : h - barY - size.barHeight),
    };
    if (JSON.stringify(layout) !== told) {
      told = JSON.stringify(layout);
      toFrame({ pinpointToolkit: layout });
    }
  }

  function fromFrame(data: unknown) {
    const m = data as FromFrame;
    if (m === 'on' || m === 'off') on = m === 'on';
    else if ('size' in m) size = m.size;
    else if ('top' in m) atTop = m.top;
    if (m === 'on') told = ''; // tell the frame again
    draw();
  }
  window.addEventListener('resize', draw);

  // An open modal dialog makes everything outside it inert: the bar goes inside the topmost one,
  // and back out when it closes. Dialogs open and close all along the page's life.
  const reparent = () => {
    const parent = [...document.querySelectorAll(':modal')].at(-1) ?? document.documentElement;
    if (removed || layer.parentElement === parent) return;
    // Moved, not removed and added again: that would reload the frame, and with it the comment or
    // the box recording it holds (useCapture). `moveBefore` keeps it; only a bar that left the
    // page is added again.
    const move = (parent as { moveBefore?: (node: Node, child: Node | null) => void }).moveBefore;
    try {
      if (!layer.isConnected || !move) throw new Error('not movable');
      move.call(parent, layer, null);
      layer.hidePopover?.(); // shown again below: on top of the dialog
    } catch {
      parent.append(layer);
    }
    layer.showPopover?.();
  };
  reparent();
  // Also when a site removes an open dialog without closing it (many frameworks do): the bar,
  // inside it, would go with it. A cheap check per batch of changes: is the bar still on the page.
  const watch = new MutationObserver((records) => {
    if (!layer.isConnected || records.some((r) => r.type === 'attributes')) reparent();
  });
  watch.observe(document.documentElement, {
    subtree: true,
    childList: true,
    attributeFilter: ['open'],
  });
  draw();

  return {
    hide(yes: boolean) {
      hidden = yes;
      draw();
    },
    remove() {
      removed = true;
      watch.disconnect();
      layer.remove();
    },
  };
}
