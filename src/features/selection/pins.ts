// Pins on the reviewed page (MAS-202, UC-74, UC-75): one numbered pin on the corner of each saved
// comment's element, and the comment card next to a pin once it is clicked. The card is an
// extension frame (entrypoints/card), like the comment box: keys typed in it never reach the page.
import type { Pin } from '@/lib/messages';

const SIZE = 32;
const CARD = 300;
const GAP = 8;
const PAD = 12; // room for the card's shadow inside the frame

/** A saved selector may no longer be valid CSS on this page: then it is not found. */
export function find(selector: string) {
  try {
    return document.querySelector(selector);
  } catch {
    return null;
  }
}

export function createPins() {
  let pins: { pin: Pin; el: Element; button: HTMLButtonElement }[] = [];
  let open: { id: string; frame: HTMLIFrameElement } | undefined;
  let hidden = false;
  let raf = 0;

  const layer = document.createElement('pinpoint-pins');
  layer.setAttribute('popover', 'manual');
  // A zero-size layer: the page stays usable around the pins.
  layer.style.cssText =
    'position:fixed;inset:auto;top:0;left:0;width:0;height:0;margin:0;border:0;padding:0;' +
    'background:transparent;overflow:visible;z-index:2147483646;';
  const root = layer.attachShadow({ mode: 'closed' });
  // Fixed CSS only, as text: no markup is ever parsed in the page.
  const style = document.createElement('style');
  style.textContent = `
      /* The number centered by its line box (the border's 2 px on each side taken out): a grid
         left it a pixel or two off, depending on the font. */
      button { position: fixed; width: ${SIZE}px; height: ${SIZE}px; margin: 0; padding: 0;
               box-sizing: border-box; display: block; text-align: center;
               border: 2px solid white; border-radius: 50%; background: #2563eb; color: white;
               font: 600 15px/${SIZE - 4}px system-ui, sans-serif; font-variant-numeric: tabular-nums;
               box-shadow: 0 2px 6px rgb(15 23 42 / 0.3); cursor: pointer; }
      /* Always Pinpoint's blue; the open one a shade darker, with a ring. */
      button[aria-expanded='true'] { background: #1d4ed8; outline: 3px solid rgb(37 99 235 / 0.35); }
      iframe { position: fixed; width: ${CARD + 2 * PAD}px; height: 0; border: 0; margin: 0;
               padding: 0; background: transparent; color-scheme: light; }
    `;
  root.append(style);

  const place = () => {
    const onEl = new Map<Element, number>(); // an answer made its own issue shares its element
    for (const { el, button } of pins) {
      const k = onEl.get(el) ?? 0;
      onEl.set(el, k + 1);
      const r = el.getBoundingClientRect();
      const off = !el.isConnected || (r.width === 0 && r.height === 0);
      button.hidden = hidden || off;
      // On the top-right corner of the element, inside the window: its width without the
      // scrollbar (innerWidth counts it, and a pin there was cut in half).
      // Side by side, leftward; rightward instead when the window's left edge is in the way.
      const width = document.documentElement.clientWidth;
      const height = document.documentElement.clientHeight;
      const start = Math.max(0, Math.min(r.right - SIZE / 2, width - SIZE));
      const left = start - k * (SIZE + 2) >= 0 ? start - k * (SIZE + 2) : start + k * (SIZE + 2);
      button.style.left = `${left}px`;
      button.style.top = `${Math.max(0, Math.min(r.top - SIZE / 2, height - SIZE))}px`;
    }
    if (open) {
      const button = pins.find((p) => p.pin.id === open!.id)?.button;
      if (!button || button.hidden) close();
      else {
        const r = button.getBoundingClientRect();
        const h = open.frame.offsetHeight - 2 * PAD;
        // Right of the pin, left of it when there is no room, always inside the window.
        const right = r.right + GAP;
        const left =
          right + CARD <= document.documentElement.clientWidth
            ? right
            : Math.max(GAP, r.left - GAP - CARD);
        const top = Math.max(GAP, Math.min(r.top, innerHeight - h - GAP));
        Object.assign(open.frame.style, { left: `${left - PAD}px`, top: `${top - PAD}px` });
      }
    }
    // ponytail: follows scrolling and layout changes every frame, like the comment box. Fine for
    // a few dozen pins; observe the elements instead if a page holds hundreds.
    raf = pins.length ? requestAnimationFrame(place) : 0;
  };

  function close() {
    open?.frame.remove();
    if (open)
      pins.find((p) => p.pin.id === open!.id)?.button.setAttribute('aria-expanded', 'false');
    open = undefined;
  }

  function openCard(id: string) {
    close();
    const p = pins.find((x) => x.pin.id === id);
    if (!p) return;
    const frame = document.createElement('iframe');
    frame.title = `Pinpoint comment ${p.pin.n}`;
    frame.src = browser.runtime.getURL(`/card.html?id=${encodeURIComponent(id)}`);
    root.append(frame);
    p.button.setAttribute('aria-expanded', 'true');
    open = { id, frame };
    frame.addEventListener('load', () => frame.focus());
  }

  // From the card frame only: its height, and "close" after Esc or a delete.
  window.addEventListener('message', (e) => {
    if (!open || e.source !== open.frame.contentWindow) return;
    const m = (e.data as { pinpoint?: { size: number } | 'close' })?.pinpoint;
    if (m === 'close') close();
    else if (m?.size) open.frame.style.height = `${m.size}px`;
  });
  // A click elsewhere on the page closes the card; clicks inside the layer don't reach here.
  document.addEventListener('pointerdown', (e) => e.target !== layer && close(), true);

  /** Draws the pins; returns, for each, whether its element is on the page. */
  function set(list: Pin[]) {
    for (const { button } of pins) button.remove();
    pins = [];
    const found = list.map((pin) => {
      const el = find(pin.selector);
      if (!el) return false;
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = String(pin.n);
      button.setAttribute('aria-label', `Comment ${pin.n}`);
      button.setAttribute('aria-expanded', 'false');
      button.addEventListener('click', () => (open?.id === pin.id ? close() : openCard(pin.id)));
      root.append(button);
      pins.push({ pin, el, button });
      return true;
    });
    if (pins.length && !layer.isConnected) {
      document.documentElement.append(layer);
      layer.showPopover?.();
    }
    if (!pins.length) layer.remove();
    if (open && !pins.some((p) => p.pin.id === open!.id)) close();
    if (open) pins.find((p) => p.pin.id === open!.id)?.button.setAttribute('aria-expanded', 'true');
    cancelAnimationFrame(raf);
    place();
    return found;
  }

  return {
    set,
    /** Scrolls to a pin's element and opens its card (a row clicked in the side panel). */
    reveal(id: string) {
      const p = pins.find((x) => x.pin.id === id);
      if (!p?.el.isConnected) return false;
      p.el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      openCard(id);
      return true;
    },
    /** Out of the way while an element is selected: the screenshot must not show them. */
    hide(value: boolean) {
      hidden = value;
      if (value) close();
    },
  };
}
