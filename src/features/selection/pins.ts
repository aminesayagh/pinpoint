// Pins on the reviewed page (MAS-202, UC-74, UC-75): one numbered pin at the center of each saved
// comment's rectangle (its element, for comments drawn before rectangles were saved); once its card
// is open, the pin moves just past the rectangle's top-right corner, the rectangle shows with a
// handle on each corner to resize it, and the comment card opens next to the pin. The card is an
// extension frame (entrypoints/card), like the comment box: keys typed in it never reach the page.
import { pageVariables } from './pageStyle';
import { i18n } from '#i18n';
import { toExtension, type Area, type Pin } from '@/lib/messages';
import { ago } from '@/lib/time';
import { warmFrame } from './connectFrame';
import { follow, placeBeside } from './float';
import { addHandles, handleCss } from './resize';
import { MSG } from '@/lib/messageNames';

const SIZE = 32;
const CARD = 328; // as in the side panel
const GAP = 8;
const PAD = 12; // room for the card's shadow inside the frame
const EDGE = 8; // a pin never touches the window's edges

/** A saved selector may no longer be valid CSS on this page: then it is not found. */
export function find(selector: string) {
  try {
    return document.querySelector(selector);
  } catch {
    return null;
  }
}

/** The AI's picture, as in the extension's pages (Lucide's sparkles). */
const SPARKLES = [
  'M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z',
  'M20 2v4M22 4h-4',
  'M2 20a2 2 0 1 0 4 0a2 2 0 1 0 -4 0',
];
function sparkles() {
  const svg = (name: string, set: Record<string, string>) => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', name);
    for (const [k, v] of Object.entries(set)) el.setAttribute(k, v);
    return el;
  };
  const icon = svg('svg', {
    viewBox: '0 0 24 24',
    width: '14',
    height: '14',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '2',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
  });
  icon.append(...SPARKLES.map((d) => svg('path', { d })));
  return icon;
}

export function createPins() {
  let pins: { pin: Pin; el: Element; button: HTMLButtonElement; left: number; top: number }[] = [];
  let open:
    | { id: string; frame: HTMLIFrameElement; full?: boolean; size?: number; card?: number }
    | undefined;
  let hidden = false;
  // Placed again only when the page may have moved (follow), not every frame.
  let watch: ReturnType<typeof follow> | undefined;
  const poke = () => watch?.poke();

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
      ${pageVariables}
      /* The number centered by its line box (the border's 2 px on each side taken out): a grid
         left it a pixel or two off, depending on the font. */
      button { position: fixed; width: ${SIZE}px; height: ${SIZE}px; margin: 0; padding: 0;
               box-sizing: border-box; display: block; text-align: center;
               border: 2px solid var(--pp-color-surface); border-radius: 50%;
               background: var(--pp-color-action); color: var(--pp-color-action-on);
               font: 600 var(--pp-text-body)/${SIZE - 4}px var(--pp-font-page);
               font-variant-numeric: tabular-nums; box-shadow: var(--pp-shadow-page); cursor: pointer; }
      /* The open one closes its card: a × in place of its number (Lucide's, 16 px). */
      button[aria-expanded='true'] { font-size: 0; }
      button[aria-expanded='true']:hover { background: var(--pp-color-action-hover); }
      button[aria-expanded='true']::before, button[aria-expanded='true']::after {
               content: ''; position: absolute; top: 50%; left: 50%; width: 12px; height: 1.5px;
               border-radius: 1px; background: currentColor;
               transform: translate(-50%, -50%) rotate(45deg); }
      button[aria-expanded='true']::after { transform: translate(-50%, -50%) rotate(-45deg); }
      /* The hover pill (design: Pins on the page): it opens over the pin, the picture in its place. */
      .pill { position: fixed; display: flex; align-items: center; gap: 8px; width: max-content;
              max-width: 340px; padding: 8px 16px 8px 8px; box-sizing: border-box;
              border-radius: 999px; background: var(--pp-color-surface); color: var(--pp-color-text);
              /* Light or dark, as the browser is set: the colors of the extension's cards. */
              color-scheme: light dark;
              box-shadow: var(--pp-shadow-page);
              cursor: pointer; z-index: 1; /* over the pins: the picture takes the pin's place */
              /* It grows out of the pin: a short fade and scale, from the pin's side. */
              opacity: 0; visibility: hidden; transform: scale(0.92); transform-origin: 22px 50%;
              transition: opacity 140ms ease, transform 180ms cubic-bezier(0.2, 0.8, 0.2, 1),
                          visibility 0s linear 180ms; }
      /* No room on the right: the pill runs left, its picture last, so the picture still sits on
         the pin and the text never runs under it. */
      .pill.right { transform-origin: calc(100% - 22px) 50%; flex-direction: row-reverse;
                    padding: 8px 8px 8px 16px; }
      /* The text stays left-aligned and stretched, so a long line still ends with "…". */
      .pill.on { opacity: 1; visibility: visible; transform: none;
                 transition: opacity 140ms ease, transform 180ms cubic-bezier(0.2, 0.8, 0.2, 1); }
      @media (prefers-reduced-motion: reduce) { .pill, .pill.on { transition: none; } }
      .face { flex: none; width: 28px; height: 28px; border-radius: 50%; object-fit: cover;
              display: grid; place-items: center; background: var(--pp-color-neutral);
              color: var(--pp-color-text); font: 600 var(--pp-text-small)/1 var(--pp-font-page); }
      .face.ai { background: var(--pp-color-text); color: var(--pp-color-surface); }
      .lines { min-width: 0; display: flex; flex-direction: column;
               font: var(--pp-text-body)/calc(20 / 14) var(--pp-font-page); }
      /* A long name ends with "…"; the time always shows. */
      .who { display: flex; align-items: baseline; gap: 8px; min-width: 0; white-space: nowrap; }
      .who b { font-weight: 600; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
      .who span { flex: none; color: var(--pp-color-text-muted); font-size: var(--pp-text-small); }
      .first { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      /* The open comment's rectangle; the rest of the page dims, as when writing. */
      .area { position: fixed; border: 2px solid var(--pp-color-action);
              border-radius: var(--pp-radius-mark); box-sizing: border-box; pointer-events: none;
              box-shadow: 0 0 0 100vmax var(--pp-color-veil); }
      ${handleCss('.area')}
      .area.fixed i { display: none; } /* a recorded box keeps its size */
      iframe { position: fixed; z-index: 2; /* the open card over any pill */ width: ${CARD + 2 * PAD}px; height: 0; border: 0; margin: 0;
               padding: 0; background: transparent; color-scheme: light dark; }
    `;
  root.append(style);

  // The open comment's rectangle, and its four handles.
  const frameEl = document.createElement('div');
  frameEl.className = 'area';
  frameEl.hidden = true;
  // Its corners resize it; saved (through the side panel) when released.
  const openPin = () => (open ? pins.find((x) => x.pin.id === open!.id) : undefined);
  // Saved in the element's size at capture, as drawn then: see boxOf.
  const areaOf = (p: { pin: Pin; el: Element }, r: DOMRect): Area => {
    const el = p.el.getBoundingClientRect();
    const [sx, sy] = scale(p, el);
    return {
      x: Math.round((r.left - el.left) / sx),
      y: Math.round((r.top - el.top) / sy),
      width: Math.round(r.width / sx),
      height: Math.round(r.height / sy),
    };
  };
  addHandles(
    frameEl,
    () => {
      const p = openPin();
      return p && !p.pin.recorded ? boxOf(p) : undefined;
    },
    (r) => {
      const p = openPin();
      if (p) p.pin.area = areaOf(p, r);
      poke();
    },
    () => {
      const p = openPin();
      if (p?.pin.area) onResize(p.pin.id, p.pin.area);
    },
  );
  root.append(frameEl);

  /** The pin's rectangle on screen now: its drawn area, or its whole element. */
  // The rectangle was drawn on the element at its size then: when the element is now wider or
  // taller (a resized window, another screen), the rectangle grows with it, as a share of it.
  function boxOf(p: { pin: Pin; el: Element }) {
    const r = p.el.getBoundingClientRect();
    const a = p.pin.area;
    if (!a) return r;
    const [sx, sy] = scale(p, r);
    return new DOMRect(r.left + a.x * sx, r.top + a.y * sy, a.width * sx, a.height * sy);
  }
  /** Now over then, for the element's width and height; 1 when unknown. */
  function scale(p: { pin: Pin }, now: DOMRect): [number, number] {
    const was = p.pin.size;
    return [
      was?.width && now.width ? now.width / was.width : 1,
      was?.height && now.height ? now.height / was.height : 1,
    ];
  }

  function onResize(id: string, area: Area) {
    void toExtension({ type: MSG.area, id, area });
  }

  // One pill for all pins, filled for the one under the cursor.
  const pill = document.createElement('div');
  pill.className = 'pill';
  pill.setAttribute('role', 'tooltip');
  root.append(pill);
  let over: string | undefined; // the pin whose pill shows
  let leaving = 0;
  const initials = (name: string) =>
    name
      .split(/\s+/)
      .map((w) => w[0] ?? '')
      .join('')
      .slice(0, 2)
      .toUpperCase();
  function face(author?: Pin['author']) {
    const fallback = document.createElement('span');
    fallback.className = 'face';
    if (author === 'ai') {
      fallback.classList.add('ai');
      fallback.append(sparkles());
      return fallback;
    }
    fallback.textContent = initials(author?.name ?? '?');
    if (!author?.avatar_url) return fallback;
    const img = document.createElement('img');
    img.className = 'face';
    img.alt = '';
    img.src = author.avatar_url;
    // The page's rules may forbid the picture: the initials instead.
    img.addEventListener('error', () => img.replaceWith(fallback));
    return img;
  }
  function showPill(p: { pin: Pin; button: HTMLButtonElement }) {
    clearTimeout(leaving);
    if (open?.id === p.pin.id || !p.pin.text) return; // the card is open: no pill
    over = p.pin.id;
    const who = document.createElement('div');
    who.className = 'who';
    const name = document.createElement('b');
    const { author } = p.pin;
    // The first name only, as on the comment's card.
    name.textContent =
      author === 'ai'
        ? i18n.t('chat.ai')
        : (author?.name.trim().split(/\s+/)[0] ?? i18n.t('pins.comment', [p.pin.n]));
    const when = document.createElement('span');
    when.textContent = p.pin.created_at ? ago(p.pin.created_at) : '';
    who.append(name, when);
    const first = document.createElement('div');
    first.className = 'first';
    first.textContent = p.pin.text;
    const lines = document.createElement('div');
    lines.className = 'lines';
    lines.append(who, first);
    pill.replaceChildren(face(p.pin.author), lines);
    pill.classList.add('on');
    placePill();
  }
  function hidePill(now = false) {
    clearTimeout(leaving);
    const go = () => (pill.classList.remove('on'), (over = undefined));
    if (now) go();
    else leaving = window.setTimeout(go, 120); // time to move from the pin onto the pill
  }
  /** The pill's picture over the pin, the pill running right (left when there is no room). */
  function placePill() {
    const p = pins.find((x) => x.pin.id === over);
    if (!p || p.button.hidden) return hidePill(true);
    // The pin's place as last written by place(): no layout read.
    const r = new DOMRect(p.left, p.top, SIZE, SIZE);
    const width = document.documentElement.clientWidth;
    const w = pill.offsetWidth;
    const right = r.left - 6 + w > width; // no room on the right: the pill runs left
    pill.classList.toggle('right', right);
    const left = right ? Math.max(0, r.right + 6 - w) : r.left - 6;
    Object.assign(pill.style, {
      left: `${left}px`,
      top: `${r.top + r.height / 2 - pill.offsetHeight / 2}px`,
    });
  }
  pill.addEventListener('pointerenter', () => clearTimeout(leaving));
  pill.addEventListener('pointerleave', () => hidePill());
  // The pill opens the card too, as the pin does.
  pill.addEventListener('click', () => {
    const id = over;
    hidePill(true);
    if (id) openCard(id);
  });

  // MAS-224: every position is read first, then every pin moved: a move between two reads makes
  // the browser lay the page out again, once per pin.
  const place = () => {
    const width = document.documentElement.clientWidth;
    const height = document.documentElement.clientHeight;
    // A single-page app may draw a pin's element anew: found again, or the pin stays hidden
    // until the comments change.
    for (const p of pins) if (!p.el.isConnected) p.el = find(p.pin.selector) ?? p.el;
    const boxes = pins.map((p) => boxOf(p));
    // Comments on the same rectangle (an answer made its own issue) sit side by side, in order and
    // centered together.
    const keys = pins.map(({ pin }) => `${pin.selector}|${JSON.stringify(pin.area ?? null)}`);
    const all = Map.groupBy(keys, (k) => k);
    const same = new Map<string, number>();
    frameEl.hidden = true;
    pins.forEach((p, i) => {
      const { pin, el, button } = p;
      const r = boxes[i]!;
      const key = keys[i]!;
      const k = same.get(key) ?? 0;
      same.set(key, k + 1);
      const off = !el.isConnected || (r.width === 0 && r.height === 0);
      button.hidden = hidden || off;
      // At the center of the rectangle; on its top-right corner once its card is open. Inside
      // the window, EDGE from its sides: its width without the scrollbar (innerWidth counts it).
      const isOpen = open?.id === pin.id && !button.hidden;
      // Open: just past the corner, so the corner's handle stays free to drag.
      const step = isOpen ? 0 : k * (SIZE + 2);
      const row = isOpen ? SIZE : all.get(key)!.length * (SIZE + 2) - 2;
      const x = isOpen ? r.right + SIZE / 2 + 8 : r.left + r.width / 2;
      const y = isOpen ? r.top - SIZE / 2 - 8 : r.top + r.height / 2;
      p.left = Math.max(EDGE, Math.min(x - row / 2, width - row - EDGE)) + step;
      p.top = Math.max(EDGE, Math.min(y - SIZE / 2, height - SIZE - EDGE));
      button.style.left = `${p.left}px`;
      button.style.top = `${p.top}px`;
      if (isOpen) {
        frameEl.hidden = false;
        frameEl.classList.toggle('fixed', !!pin.recorded);
        Object.assign(frameEl.style, {
          left: `${r.left}px`,
          top: `${r.top}px`,
          width: `${r.width}px`,
          height: `${r.height}px`,
        });
      }
    });
    if (over) placePill();
    if (open) {
      const i = pins.findIndex((x) => x.pin.id === open!.id);
      const p = pins[i];
      if (!p || p.button.hidden) close();
      else if (open.full) Object.assign(open.frame.style, { left: '0px', top: '0px' });
      else {
        // Beside the rectangle and its pin. The
        // pin's place as just written: reading it back would lay the page out again.
        const box = boxes[i]!;
        const left = Math.min(p.left, box.left);
        const top = Math.min(p.top, box.top);
        const around = new DOMRect(
          left,
          top,
          Math.max(p.left + SIZE, box.right) - left,
          Math.max(p.top + SIZE, box.bottom) - top,
        );
        void placeBeside(around, open.frame, { gap: GAP, pad: PAD, height: open.card });
      }
    }
  };
  function close() {
    if (open) {
      warm?.hide();
      Object.assign(open.frame.style, { height: '', width: '' });
      open.frame.hidden = true;
      pins.find((p) => p.pin.id === open!.id)?.button.setAttribute('aria-expanded', 'false');
    }
    open = undefined;
    poke();
    frameEl.hidden = true;
  }

  /**
   * MAS-223: one card frame, loaded once and kept hidden while pins show: a card opens without
   * loading and starting its code again. A new one if the page took it out (or the layer left).
   */
  let warm: ReturnType<typeof warmFrame> | undefined;
  function cardFrame() {
    if (warm?.frame.isConnected) return warm;
    warm?.frame.remove();
    try {
      warm = warmFrame(browser.runtime.getURL('/card.html'), fromCard);
    } catch {
      return (warm = undefined); // the extension was reloaded: this copy of the script is cut off
    }
    warm.frame.hidden = true;
    // Opened before it finished loading: the focus once it has.
    const frame = warm.frame;
    frame.addEventListener('load', () => open?.frame === frame && frame.focus());
    root.append(frame);
    return warm;
  }

  /** `edit`: the card opens with the comment being edited (the side panel's Edit). */
  function openCard(id: string, edit = false) {
    close();
    const p = pins.find((x) => x.pin.id === id);
    if (!p) return;
    const w = cardFrame();
    // The extension was reloaded: this copy of the script is cut off. Its pins go.
    if (!w) return void set([]);
    w.frame.title = i18n.t('pins.frame', [p.pin.n]);
    w.show({ id, edit });
    w.frame.hidden = false;
    p.button.setAttribute('aria-expanded', 'true');
    open = { id, frame: w.frame };
    poke();
    w.frame.focus(); // its card takes the focus once drawn (CommentCard)
  }

  // From the open card's frame: its height, and "close" after Esc or a delete.
  function fromCard(data: unknown) {
    if (!open || !warm) return; // a card closed since
    const m = data as { size: number; card?: number } | 'close' | 'full' | 'fit';
    if (m === 'close') return close(); // the frame is gone: nothing left to size
    // The image viewer: the card's frame takes the whole window while it shows.
    if (m === 'full' || m === 'fit') {
      // Where the card stood, for it to stay there inside the full-window frame.
      const r = open.frame.getBoundingClientRect();
      const at =
        m === 'full' && !open.full
          ? { x: r.left, y: r.top, width: r.width }
          : { x: 0, y: 0, width: 0 };
      warm.send({ pinpointOffset: at });
      open.full = m === 'full';
      // A size measured while full counts the offset: kept for after.
    } else if (m?.size && !open.full) {
      open.size = m.size;
      // Placed by its own height: the card stays put when its menu opens below it.
      open.card = m.card;
    }
    open.frame.style.height = open.full ? '100vh' : `${open.size}px`;
    open.frame.style.width = open.full ? '100vw' : '';
    poke();
  }
  // A click elsewhere on the page closes the card; clicks inside the layer don't reach here.
  document.addEventListener('pointerdown', (e) => e.target !== layer && close(), true);

  /** Draws the pins; returns, for each, whether its element is on the page. */
  // A comment made at one screen size (laptop, tablet, phone) shows its pin only at that size:
  // the page is laid out differently at another. `current`: the size chosen in the toolkit; none
  // is Laptop, whatever the window's width (MAS-262).
  function set(list: Pin[], current?: string) {
    const shownAt = current ?? 'Desktop';
    for (const { button } of pins) button.remove();
    pins = [];
    const found = list.map((pin) => {
      // Another size: not drawn, and not lost either.
      if (pin.screen && pin.screen !== shownAt) return true;
      const el = find(pin.selector);
      if (!el) return false;
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = String(pin.n);
      button.setAttribute('aria-label', i18n.t('pins.comment', [pin.n]));
      button.setAttribute('aria-expanded', 'false');
      button.addEventListener('click', () => {
        hidePill(true);
        if (open?.id === pin.id) close();
        else openCard(pin.id);
      });
      button.addEventListener('pointerenter', () => showPill({ pin, button }));
      button.addEventListener('pointerleave', () => hidePill());
      root.append(button);
      pins.push({ pin, el, button, left: 0, top: 0 });
      return true;
    });
    if (pins.length && !layer.isConnected) {
      document.documentElement.append(layer);
      layer.showPopover?.();
    }
    if (!pins.length) {
      layer.remove();
      // Out of the page, the card's frame would load again on its return: a fresh one then.
      warm?.frame.remove();
      warm = undefined;
    }
    if (open && !pins.some((p) => p.pin.id === open!.id)) close();
    if (open) pins.find((p) => p.pin.id === open!.id)?.button.setAttribute('aria-expanded', 'true');
    // The card's frame loads in a quiet moment, so the first card opens at once too.
    if (pins.length) requestIdleCallback(() => pins.length && cardFrame(), { timeout: 3000 });
    if (pins.length) watch ??= follow(place);
    else {
      watch?.stop();
      watch = undefined;
    }
    place();
    return found;
  }

  return {
    set,
    /** Scrolls to a pin's element and opens its card (a row clicked in the side panel). */
    reveal(id: string, edit = false) {
      const p = pins.find((x) => x.pin.id === id);
      if (!p?.el.isConnected) return false;
      p.el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      openCard(id, edit);
      return true;
    },
    /** Out of the way while an element is selected: the screenshot must not show them. */
    hide(value: boolean) {
      hidden = value;
      poke();
      if (!value) return;
      close();
      hidePill(true);
    },
  };
}
