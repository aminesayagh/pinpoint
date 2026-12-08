// The comment box floating next to the selected element, inside the reviewed page (MAS-75).
// Opened only after the screenshot was taken, so it never appears in it. The box is an extension
// frame (entrypoints/composer): keys typed in it never reach the page, so sites that grab typing
// for their own field (ChatGPT does) cannot take it. This script draws the ring and places the frame.

import { addHandles, handleCss } from './resize';

const WIDTH = 360; // room for the emoji picker under the field
const GAP = 8;
const PAD = 12; // room for the box's shadow inside the frame

export function createComposer() {
  let host: HTMLElement | undefined;
  let frame = 0;
  let onMessage: ((e: MessageEvent) => void) | undefined;

  // UC-77: an open menu or dropdown of the site often closes when the page loses the focus. While
  // the box is open, the page doesn't hear that the focus left for it.
  // ponytail: best effort; a site listening on window in the capture phase before us still hears.
  const hush = (e: Event) => e.stopImmediatePropagation();
  const FOCUS_EVENTS = ['blur', 'focusout'] as const;

  /**
   * `point`: where the cursor was when the element was chosen. The box opens there, so it is on
   * screen even for a tall element; without it, next to the element. `resize`: the ring's corners
   * resize the captured rectangle (`move` while dragging, `end` once released).
   */
  function open(
    target: () => DOMRect,
    point?: () => { x: number; y: number } | undefined,
    resize?: { move: (r: DOMRect) => void; end: (r: DOMRect) => void },
  ) {
    close();
    const layer = document.createElement('pinpoint-composer');
    host = layer;
    layer.setAttribute('popover', 'manual');
    // A zero-size layer: the page stays usable around the box.
    layer.style.cssText =
      'position:fixed;inset:auto;top:0;left:0;width:0;height:0;margin:0;border:0;padding:0;' +
      'background:transparent;overflow:visible;z-index:2147483647;';
    const root = layer.attachShadow({ mode: 'closed' });
    root.innerHTML = `
      <style>
        /* Focus while writing: everything outside the captured part stays dim. The page still
           takes clicks: the dimming is only drawn. */
        .outline { position: fixed; border: 2px solid rgb(37 99 235 / 0.6); border-radius: 5px;
                   box-sizing: border-box; pointer-events: none;
                   box-shadow: 0 0 0 100vmax rgb(15 23 42 / 0.4); }
        ${handleCss('.outline')}
        iframe { position: fixed; width: ${WIDTH + 2 * PAD}px; height: ${44 + 2 * PAD}px;
                 border: 0; margin: 0; padding: 0; background: transparent; color-scheme: light; }
        /* Entrance: the box rises toward the element, the ring fades in (the pin pops, in the frame). */
        iframe { animation: pp-rise 200ms cubic-bezier(0.2, 0.8, 0.2, 1) both;
                 transform-origin: top left; --from: 6px; }
        iframe.above { transform-origin: bottom left; --from: -6px; }
        .outline { animation: pp-fade 200ms ease-out both; }
        @keyframes pp-rise { from { opacity: 0; transform: translateY(var(--from)) scale(0.97); } }
        @keyframes pp-fade { from { opacity: 0; } }
        @media (prefers-reduced-motion: reduce) { iframe, .outline { animation: none; } }
      </style>
      <div class="outline"></div>
      <iframe title="Pinpoint comment" allowtransparency="true"></iframe>`;
    const outline = root.querySelector<HTMLElement>('.outline')!;
    const box = root.querySelector('iframe')!;
    if (resize) addHandles(outline, target, resize.move, resize.end);
    box.src = browser.runtime.getURL('/composer.html');

    // From the frame only: its height, and "close" after it sent or cancelled the comment.
    onMessage = (e: MessageEvent) => {
      if (e.source !== box.contentWindow) return;
      const m = (e.data as { pinpoint?: { size: number } | 'close' | 'full' | 'fit' })?.pinpoint;
      if (m === 'close') return close();
      // The image viewer: the frame takes the whole window while it shows, then goes back.
      if (m === 'full' || m === 'fit') {
        // Where the box stood, for it to stay there inside the full-window frame.
        const r = box.getBoundingClientRect();
        const at =
          m === 'full' && !full
            ? { x: r.left, y: r.top, width: r.width }
            : { x: 0, y: 0, width: 0 };
        box.contentWindow?.postMessage({ pinpointOffset: at }, '*');
        full = m === 'full';
      } else if (m?.size && !full) size = m.size; // measured while full, it counts the offset
      box.style.height = full ? '100vh' : `${size}px`;
    };
    window.addEventListener('message', onMessage);
    for (const type of FOCUS_EVENTS) window.addEventListener(type, hush, true);

    // Below the cursor (or the element), above it when there is no room, always inside the window.
    let full = false;
    let size = 44 + 2 * PAD;
    const place = () => {
      if (full) {
        Object.assign(box.style, { top: '0px', left: '0px', width: '100vw' });
        frame = requestAnimationFrame(place);
        return;
      }
      box.style.width = `${WIDTH + 2 * PAD}px`;
      const r = target();
      // A ring just outside the element, visible on any element color.
      Object.assign(outline.style, {
        left: `${r.left - 3}px`,
        top: `${r.top - 3}px`,
        width: `${r.width + 6}px`,
        height: `${r.height + 6}px`,
      });
      const h = box.offsetHeight - 2 * PAD;
      const p = point?.();
      // The cursor, kept inside the window: the element may reach past it.
      const at = p && {
        x: Math.min(Math.max(p.x, 0), document.documentElement.clientWidth),
        y: Math.min(Math.max(p.y, 0), innerHeight),
      };
      const below = (at ? at.y : r.bottom) + GAP;
      const above = (at ? at.y : r.top) - GAP - h;
      const fitsBelow = below + h <= innerHeight;
      const top = fitsBelow ? below : above >= 0 ? above : Math.max(GAP, innerHeight - h - GAP);
      box.classList.toggle('above', !fitsBelow && above >= 0);
      // The box's pin (on its left) next to the cursor.
      const x = at ? at.x - 12 : r.left;
      const left = Math.max(
        GAP,
        Math.min(Math.max(GAP, x), document.documentElement.clientWidth - WIDTH - GAP),
      );
      Object.assign(box.style, { top: `${top - PAD}px`, left: `${left - PAD}px` });
      frame = requestAnimationFrame(place); // follows scrolling and layout changes
    };

    const modal = [...document.querySelectorAll(':modal')].at(-1);
    (modal ?? document.documentElement).append(layer);
    layer.showPopover?.();
    place();
    box.addEventListener('load', () => box.focus());
  }

  function close() {
    cancelAnimationFrame(frame);
    if (onMessage) window.removeEventListener('message', onMessage);
    for (const type of FOCUS_EVENTS) window.removeEventListener(type, hush, true);
    host?.remove();
    host = undefined;
  }

  return { open, close };
}
