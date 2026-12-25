// The comment box floating next to the selected element, inside the reviewed page (MAS-75).
// Opened only after the screenshot was taken, so it never appears in it. The box is an extension
// frame (entrypoints/composer): keys typed in it never reach the page, so sites that grab typing
// for their own field (ChatGPT does) cannot take it. This script draws the ring and places the frame.
// MAS-223: the frame is loaded once (as the reviewer picks an element) and kept, hidden, between
// boxes: a box opens without loading and starting its code again.

import { pageVariables } from './pageStyle';
import { i18n } from '#i18n';
import { warmFrame } from './connectFrame';
import { follow, placeBeside } from './float';
import { addHandles, handleCss } from './resize';

const WIDTH = 360; // room for the emoji picker under the field
const GAP = 8;
const PAD = 12; // room for the box's shadow inside the frame
const START = 44 + 2 * PAD; // the box's height before it says its own

type Ring = { move: (r: DOMRect) => void; end: (r: DOMRect) => void };

/** `onClose`: the box closed, by itself (saved, Esc) or from the toolkit. */
export function createComposer(onClose: () => void = () => {}) {
  let active = false;
  let watch: ReturnType<typeof follow> | undefined;
  // The open box's own: what the frame says, the rectangle, its handles' effect.
  let fromFrame: (m: unknown) => void = () => {};
  let target: () => DOMRect = () => new DOMRect();
  let ring: Ring | undefined;
  let afterResize = () => {};

  // UC-77: an open menu or dropdown of the site often closes when the page loses the focus. While
  // the box is open, the page doesn't hear that the focus left for it.
  // ponytail: best effort; a site listening on window in the capture phase before us still hears.
  const hush = (e: Event) => e.stopImmediatePropagation();
  const FOCUS_EVENTS = ['blur', 'focusout'] as const;
  let onEscape: (e: KeyboardEvent) => void = () => {};

  let warm:
    | {
        layer: HTMLElement;
        outline: HTMLElement;
        box: HTMLIFrameElement;
        frame: ReturnType<typeof warmFrame>;
      }
    | undefined;

  /**
   * The layer and its frame, made once inside `parent` (a modal dialog, or the page) and kept.
   * Moving a frame loads it again, so another parent gets new ones.
   */
  function ready(parent: Element) {
    if (warm?.layer.parentNode === parent) return warm;
    warm?.layer.remove();
    const layer = document.createElement('pinpoint-composer');
    layer.setAttribute('popover', 'manual');
    // A zero-size layer: the page stays usable around the box.
    layer.style.cssText =
      'position:fixed;inset:auto;top:0;left:0;width:0;height:0;margin:0;border:0;padding:0;' +
      'background:transparent;overflow:visible;z-index:2147483647;';
    const root = layer.attachShadow({ mode: 'closed' });
    root.innerHTML = `
      <style>
        ${pageVariables}
        /* Focus while writing: everything outside the captured part stays dim. The page still
           takes clicks: the dimming is only drawn. */
        .outline { position: fixed; border: 2px solid color-mix(in srgb, var(--pp-color-action) 60%, transparent);
                   border-radius: var(--pp-x-radius-mark); box-sizing: border-box; pointer-events: none;
                   box-shadow: 0 0 0 100vmax var(--pp-x-veil-page); }
        ${handleCss('.outline')}
        .outline.fixed i { display: none; } /* a recorded box keeps its size */
        iframe { position: fixed; width: ${WIDTH + 2 * PAD}px; height: ${START}px;
                 border: 0; margin: 0; padding: 0; background: transparent; color-scheme: light dark; }
        /* Entrance, each time the layer shows: the box rises toward the element, the ring fades
           in (the pin pops, in the frame). */
        iframe { animation: pp-rise 200ms cubic-bezier(0.2, 0.8, 0.2, 1) both;
                 transform-origin: top left; --from: 6px; }
        iframe.above { transform-origin: bottom left; --from: -6px; }
        .outline { animation: pp-fade 200ms ease-out both; }
        @keyframes pp-rise { from { opacity: 0; transform: translateY(var(--from)) scale(0.97); } }
        @keyframes pp-fade { from { opacity: 0; } }
        @media (prefers-reduced-motion: reduce) { iframe, .outline { animation: none; } }
      </style>
      <div class="outline"></div>`;
    const outline = root.querySelector<HTMLElement>('.outline')!;
    // Its corners resize the open box's rectangle; the box then finds its side again.
    addHandles(
      outline,
      () => target(),
      (r) => (ring?.move(r), watch?.poke()),
      (r) => (ring?.end(r), afterResize()),
    );
    const frame = warmFrame(browser.runtime.getURL('/composer.html'), (m) => fromFrame(m));
    const box = frame.frame;
    box.title = i18n.t('pins.composer');
    box.setAttribute('allowtransparency', 'true');
    // Opened before it finished loading: the focus once it has.
    box.addEventListener('load', () => active && box.focus());
    root.append(box);
    parent.append(layer);
    return (warm = { layer, outline, box, frame });
  }

  /** As the reviewer picks an element: the box's frame loads meanwhile. */
  function prewarm() {
    if (active) return;
    try {
      ready([...document.querySelectorAll(':modal')].at(-1) ?? document.documentElement);
    } catch {
      // The extension was reloaded: this copy of the script is cut off.
    }
  }

  /**
   * The box opens beside the element, never over it (placeBeside). `withRing`: its corners resize
   * the captured rectangle (`move` while dragging, `end` once released); none for a recorded box.
   * Not named `resize`: WXT would auto-import Show.tsx's `resize`, and Motion with it, into the
   * page script (150 KB).
   */
  function open(rect: () => DOMRect, withRing?: Ring) {
    remove();
    const { layer, outline, box, frame } = ready(
      [...document.querySelectorAll(':modal')].at(-1) ?? document.documentElement,
    );
    target = rect;
    ring = withRing;
    outline.classList.toggle('fixed', !withRing);
    let full = false;
    let size = START;
    let anchor: { x: number; y: number; above: boolean } | undefined; // the box's corner from the element's
    let placing = false;
    afterResize = () => {
      anchor = undefined;
      placing = false;
      watch?.poke();
    };
    box.classList.remove('above');
    Object.assign(box.style, { height: `${START}px`, width: '', left: '', top: '' });

    // From the frame: its height, and "close" after it sent or cancelled the comment.
    fromFrame = (data) => {
      const m = data as { size: number } | 'close' | 'full' | 'fit';
      if (m === 'close') return close();
      // The image viewer: the frame takes the whole window while it shows, then goes back.
      if (m === 'full' || m === 'fit') {
        // Where the box stood, for it to stay there inside the full-window frame.
        const r = box.getBoundingClientRect();
        const at =
          m === 'full' && !full
            ? { x: r.left, y: r.top, width: r.width }
            : { x: 0, y: 0, width: 0 };
        frame.send({ pinpointOffset: at });
        full = m === 'full';
      } else if (m?.size && !full) size = m.size; // measured while full, it counts the offset
      box.style.height = full ? '100vh' : `${size}px`;
      watch?.poke();
    };
    frame.show({ recorded: !withRing });

    for (const type of FOCUS_EVENTS) window.addEventListener(type, hush, true);
    // Escape pressed on the page, the focus outside the box: the box hears it all the same (it
    // closes, or asks first once something is written), and the site doesn't.
    onEscape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      frame.send('escape');
    };
    window.addEventListener('keydown', onEscape, true);

    const place = () => {
      if (full) {
        Object.assign(box.style, { top: '0px', left: '0px', width: '100vw' });
        return;
      }
      const r = target(); // read before any write: no layout pass forced in between
      box.style.width = `${WIDTH + 2 * PAD}px`;
      // A ring just outside the element, visible on any element color.
      Object.assign(outline.style, {
        left: `${r.left - 3}px`,
        top: `${r.top - 3}px`,
        width: `${r.width + 6}px`,
        height: `${r.height + 6}px`,
      });
      // Placed once, when the box opens; then it only follows the element (scrolling), its
      // top-left corner fixed: placing it again as it grows into the card on the first letter
      // would move it (another side, or another shift inside the window).
      // Opened above the element, its bottom stays: it grows upward, never over the element.
      if (anchor) {
        const h = box.offsetHeight;
        const top = anchor.above
          ? Math.max(r.top + anchor.y - h, -PAD)
          : Math.min(r.top + anchor.y, innerHeight - h + PAD);
        Object.assign(box.style, { left: `${r.left + anchor.x}px`, top: `${top}px` });
      } else if (!placing) {
        placing = true;
        void placeBeside(r, box, { gap: GAP, pad: PAD }).then((at) => {
          // Closed, or went full window meanwhile (the image viewer): placed again once back.
          if (!active || full) return void (placing = false);
          const above = at.startsWith('top');
          const top = parseFloat(box.style.top);
          anchor = {
            x: parseFloat(box.style.left) - r.left,
            y: (above ? top + box.offsetHeight : top) - r.top,
            above,
          };
          box.classList.toggle('above', above);
          watch?.poke();
        });
      }
    };

    active = true;
    layer.showPopover?.();
    place();
    // Placed again only when the page may have moved (MAS-224), not every frame.
    watch = follow(place);
    box.focus(); // the box takes the focus once drawn (Composer)
  }

  function close() {
    if (active) onClose();
    remove();
  }

  /** Hidden and emptied, its frame kept for the next box. */
  function remove() {
    watch?.stop();
    watch = undefined;
    window.removeEventListener('keydown', onEscape, true);
    for (const type of FOCUS_EVENTS) window.removeEventListener(type, hush, true);
    fromFrame = () => {};
    ring = undefined;
    if (!active || !warm) return;
    active = false;
    warm.frame.hide();
    if (warm.layer.isConnected) warm.layer.hidePopover?.();
  }

  /** The script stops (site removed, extension reloaded): the layer and its frame go. */
  function dispose() {
    close();
    warm?.layer.remove();
    warm = undefined;
  }

  return { open, close, prewarm, dispose };
}
