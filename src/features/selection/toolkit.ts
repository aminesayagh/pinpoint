// The toolkit (MAS-232): a bar floating on the reviewed page while a session is in progress. Like
// the comment box, it is an extension frame (entrypoints/toolkit), which reads the session itself;
// this script only places the frame. At first it sits at the bottom center of the window; its grip
// moves it, and it stays where it was dropped, inside the window, on every page.

import { i18n } from '#i18n';
import { toolkitPlace } from '@/lib/store';
import { connectFrame } from './connectFrame';

type Place = { dx: number; dy: number }; // from the window's bottom center to the bar's left edge
type Size = { width: number; height: number; barTop: number; barHeight: number; barWidth?: number };
type FromFrame =
  | { size: Size }
  | 'on'
  | 'off'
  | { drag: 'start' | 'end' | { dx: number; dy: number } }
  | { top: boolean };

export function createToolkit() {
  // Not placed yet (NaN): centered once its size is known, at the bottom.
  let place: Place = { dx: NaN, dy: 16 };
  let size: Size | undefined;
  let on = false; // a session is in progress
  let hidden = false; // during a capture, out of the screenshot
  let dragFrom: Place | undefined;
  let told = ''; // what the frame was last told: where its list opens, and the room it has
  let shown = place;
  let removed = false; // taken off the page for good
  let atTop = false; // the page is taller than the tab: the bar stays at the window's top
  let heldDy = 0; // the usual height, kept through a drag while the bar is held at the top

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

  /**
   * The bar's left edge and bottom in the window, kept inside it. By its left edge, not its
   * center: opening, the bar grows to the right of its opener, which stays under the pointer.
   */
  function draw() {
    layer.style.display = on && !hidden && size ? '' : 'none';
    if (!size) return;
    if (Number.isNaN(place.dx)) place = { ...place, dx: -size.width / 2 };
    const w = document.documentElement.clientWidth;
    const h = innerHeight;
    // Kept inside the window by the bar's width: the frame's tooltip room may pass the edge.
    const kept = size.barWidth ?? size.width;
    const left = Math.min(Math.max(w / 2 + place.dx, 0), Math.max(w - kept, 0));
    // A page taller than the tab (a tablet size on a laptop): its bottom is out of view, the bar
    // goes to the top of the window, which is always in view.
    const top = atTop
      ? 0
      : Math.min(
          Math.max(h - place.dy - size.barTop - size.barHeight, 0),
          Math.max(h - size.height, 0),
        );
    // Where it is drawn: what is kept once dropped, so it never stays outside the window.
    shown = { dx: left - w / 2, dy: h - top - size.barTop - size.barHeight };
    Object.assign(frame.style, {
      left: `${left}px`,
      top: `${top}px`,
      width: `${size.width}px`,
      height: `${size.height}px`,
    });
    // Its list opens above the bar in the lower half of the window, below it in the upper half.
    // On a phone-size page the bar wraps: it may be as wide as the window.
    const up = top + size.barTop > h / 2;
    // Where the bar is meant to be (dropped there, or at the top), not where the frame's clamp put
    // it: measured from the frame, the room would count the list itself and grow with it.
    const barY = atTop
      ? size.barTop
      : Math.min(Math.max(h - place.dy - size.barHeight, 0), h - size.barHeight);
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
    else if (m.drag === 'start') {
      dragFrom = shown; // where it is drawn, kept inside the window
      heldDy = place.dy;
    } else if (m.drag === 'end') {
      dragFrom = undefined;
      // Held at the top, only the sideways move is kept: its usual height stays for other sizes.
      place = atTop ? { dx: shown.dx, dy: heldDy } : shown;
      extension(() => toolkitPlace.setValue(place).catch(() => {}));
    } else if (dragFrom) place = { dx: dragFrom.dx + m.drag.dx, dy: dragFrom.dy - m.drag.dy };
    if (m === 'on') told = ''; // tell the frame again
    draw();
  }
  window.addEventListener('resize', draw);
  extension(() =>
    toolkitPlace
      .getValue()
      .then((v) => {
        if (v) place = v;
        draw();
      })
      .catch(() => {}),
  );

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
