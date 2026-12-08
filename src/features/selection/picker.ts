// Selection inside the reviewed page (content script), as a screen capture: the reviewer drags a
// rectangle over what needs a change, and the screenshot is that rectangle. Nothing about the
// page's elements shows: that's the developer's concern, not the reviewer's. Behind the scenes,
// the smallest element around the rectangle is recorded for the developer and anchors the pin.
// A click without a drag takes the element under the pointer. The toolkit's element cursor
// (MAS-235): the element under the pointer is outlined, and a click takes it; a drag takes the
// smallest element around the dragged area, outlined as it grows. Its screenshot is the element.
// While active, a transparent layer covers the page, so the site receives none of these clicks.
// The layer is a popover (top layer), placed inside an open modal dialog when there is one.
import type { CaptureMode, FromPage } from '@/lib/messages';
import { pageContext } from './context';
import type { ViewportRect } from './crop';

const DRAG_MIN = 4; // px: below this a press is a click, not a drag

export function createPicker(send: (m: FromPage) => void) {
  let host: HTMLElement | undefined;

  /** The page element under a point, looking through Pinpoint's layer. */
  function elementAt(x: number, y: number) {
    const el = document.elementsFromPoint(x, y).find((e) => e !== host);
    return el && el !== document.documentElement ? el : undefined;
  }

  /** Smallest element whose box contains the whole dragged box. */
  function enclosing(box: ViewportRect) {
    let el = elementAt(box.x + box.width / 2, box.y + box.height / 2);
    while (el && el !== document.body) {
      const r = el.getBoundingClientRect();
      if (
        r.left <= box.x + 1 &&
        r.top <= box.y + 1 &&
        r.right >= box.x + box.width - 1 &&
        r.bottom >= box.y + box.height - 1
      ) {
        return el;
      }
      el = el.parentElement ?? undefined;
    }
    return document.body;
  }

  function start(mode: CaptureMode = 'area') {
    stop();
    const pick = mode === 'element';
    const layer = document.createElement('pinpoint-overlay');
    host = layer;
    layer.setAttribute('popover', 'manual');
    layer.style.cssText =
      'position:fixed;inset:0;width:100vw;height:100vh;max-width:none;max-height:none;margin:0;' +
      'border:0;padding:0;background:transparent;overflow:visible;z-index:2147483647;cursor:crosshair;';
    const root = layer.attachShadow({ mode: 'closed' });
    root.innerHTML = `
      <style>
        /* Focus: the page dims, then everything outside the rectangle stays dim. */
        :host { background: rgb(15 23 42 / 0.4) !important; }
        :host(.dragging) { background: transparent !important; }
        .drag { position: fixed; display: none; border: 2px solid #2563eb; border-radius: 2px;
                box-sizing: border-box; pointer-events: none;
                box-shadow: 0 0 0 100vmax rgb(15 23 42 / 0.4); }
        .area { position: fixed; display: none; border: 1px dashed #2563eb; box-sizing: border-box;
                pointer-events: none; }
        .hint { position: fixed; bottom: 12px; left: 50%; transform: translateX(-50%);
                font: 12px/1.4 system-ui, sans-serif; color: white; background: #1e293b;
                padding: 6px 10px; border-radius: 4px; white-space: nowrap; pointer-events: none; }
      </style>
      <div class="drag"></div>
      <div class="area"></div>
      <div class="hint">${pick ? 'Click the element that needs a change, or drag around several' : mode === 'record' ? 'Drag over what to record' : 'Drag over what needs a change'} · Esc cancels</div>`;
    const drag = root.querySelector<HTMLElement>('.drag')!;
    const areaBox = root.querySelector<HTMLElement>('.area')!; // the element cursor's dragged area
    // An open modal dialog makes everything outside it inert: the layer goes inside the topmost one.
    const modal = [...document.querySelectorAll(':modal')].at(-1);
    (modal ?? document.documentElement).append(layer);
    layer.showPopover?.();

    let origin: { x: number; y: number } | undefined;
    let dragging = false;

    const place = (node: HTMLElement, r: ViewportRect) =>
      Object.assign(node.style, {
        display: 'block',
        left: `${r.x}px`,
        top: `${r.y}px`,
        width: `${r.width}px`,
        height: `${r.height}px`,
      });

    const boxTo = (e: PointerEvent): ViewportRect => ({
      x: Math.min(origin!.x, e.clientX),
      y: Math.min(origin!.y, e.clientY),
      width: Math.abs(e.clientX - origin!.x),
      height: Math.abs(e.clientY - origin!.y),
    });

    layer.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      layer.setPointerCapture(e.pointerId);
      origin = { x: e.clientX, y: e.clientY };
      dragging = false;
    });
    layer.addEventListener('pointermove', (e) => {
      if (pick) {
        // The element a click (or the drag so far) would take, outlined; the page dims around it.
        if (origin) {
          const box = boxTo(e);
          dragging ||= box.width >= DRAG_MIN || box.height >= DRAG_MIN;
        }
        if (dragging) place(areaBox, boxTo(e));
        const el = dragging ? enclosing(boxTo(e)) : elementAt(e.clientX, e.clientY);
        layer.classList.toggle('dragging', !!el);
        if (!el) return void (drag.style.display = 'none');
        const r = el.getBoundingClientRect();
        return place(drag, { x: r.left, y: r.top, width: r.width, height: r.height });
      }
      if (!origin) return;
      const box = boxTo(e);
      dragging ||= box.width >= DRAG_MIN || box.height >= DRAG_MIN;
      layer.classList.toggle('dragging', dragging);
      if (dragging) place(drag, box);
    });
    layer.addEventListener('pointerup', (e) => {
      if (!origin) return;
      const dragged = dragging ? boxTo(e) : undefined;
      const el = dragged ? enclosing(dragged) : elementAt(e.clientX, e.clientY);
      // The element cursor's screenshot is the element; the rectangle tool's, the rectangle.
      const box = pick ? undefined : dragged;
      origin = undefined;
      dragging = false;
      drag.style.display = 'none';
      areaBox.style.display = 'none';
      layer.classList.remove('dragging');
      if (!el) return;
      // Where the cursor was, from the element's corner: it moves with the element on scroll.
      const r = el.getBoundingClientRect();
      lastPoint = { dx: e.clientX - r.left, dy: e.clientY - r.top };
      select(el, box);
    });
    window.addEventListener('keydown', onKey, true);
  }

  let lastSelected: Element | undefined;
  let lastPoint: { dx: number; dy: number } | undefined;
  /** In the element's size when chosen (`lastSize`): scaled with the element as it resizes. */
  let lastArea: { dx: number; dy: number; width: number; height: number } | undefined;
  let lastSize: { width: number; height: number } | undefined;
  const scale = (r: DOMRect): [number, number] => [
    lastSize?.width && r.width ? r.width / lastSize.width : 1,
    lastSize?.height && r.height ? r.height / lastSize.height : 1,
  ];
  /** The rectangle as it was on screen when chosen: kept if the page replaces the element. */
  let lastBox: ViewportRect | undefined;

  /** `box`: the dragged rectangle, which is the screenshot; without one, the element is. */
  function select(el: Element, box?: ViewportRect) {
    lastSelected = el;
    const r = el.getBoundingClientRect();
    lastSize = { width: r.width, height: r.height };
    // The rectangle, kept from the element's corner: it follows the element on scroll.
    lastArea = box
      ? { dx: box.x - r.left, dy: box.y - r.top, width: box.width, height: box.height }
      : { dx: 0, dy: 0, width: r.width, height: r.height };
    lastBox = box ?? { x: r.left, y: r.top, width: r.width, height: r.height };
    // Clicked: the screenshot is the element, brought fully on screen when it fits.
    const fits = r.width <= window.innerWidth && r.height <= window.innerHeight;
    const cut =
      r.top < 0 || r.left < 0 || r.bottom > window.innerHeight || r.right > window.innerWidth;
    if (!box && fits && cut) el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    // Chrome screenshots the last frame it displayed: remove the layer, then wait until the page
    // without it was painted and shown (two frames are not always enough).
    if (host) host.style.display = 'none';
    requestAnimationFrame(() =>
      requestAnimationFrame(() =>
        setTimeout(() => {
          const context = pageContext(el);
          // The drawn rectangle, from the element's corner: the pin goes to its center.
          if (context.element && box) context.element.area = drawn();
          send({ type: 'pinpoint:selected', context, rect: area() ?? lastBox! });
        }, 100),
      ),
    );
  }

  function onKey(e: KeyboardEvent) {
    if (e.key !== 'Escape' || !host || host.style.display === 'none') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    stop();
    send({ type: 'pinpoint:select-cancelled' });
  }

  function stop() {
    window.removeEventListener('keydown', onKey, true);
    host?.remove();
    host = undefined;
  }

  /** The element chosen last: where the comment box goes. */
  const selected = () => lastSelected;
  /** Where the cursor was when it was chosen, now (the element may have scrolled). */
  const point = () => {
    if (!lastSelected?.isConnected || !lastPoint) return;
    const r = lastSelected.getBoundingClientRect();
    return { x: r.left + lastPoint.dx, y: r.top + lastPoint.dy };
  };

  /** The captured rectangle, now: where the ring goes around it. */
  function area(): ViewportRect | undefined {
    // A page that re-renders may replace the element: the rectangle stays where it was drawn.
    if (!lastSelected?.isConnected || !lastArea) return lastBox;
    const r = lastSelected.getBoundingClientRect();
    const { dx, dy, width, height } = lastArea;
    const [sx, sy] = scale(r);
    return { x: r.left + dx * sx, y: r.top + dy * sy, width: width * sx, height: height * sy };
  }

  /** The reviewer resized the rectangle while writing: it follows the element from now on. */
  function resize(r: DOMRect) {
    lastBox = { x: r.left, y: r.top, width: r.width, height: r.height };
    if (!lastSelected?.isConnected) return;
    const e = lastSelected.getBoundingClientRect();
    const [sx, sy] = scale(e);
    lastArea = {
      dx: (r.left - e.left) / sx,
      dy: (r.top - e.top) / sy,
      width: r.width / sx,
      height: r.height / sy,
    };
  }

  /** The rectangle from the element's corner, as saved with the comment. */
  const drawn = () =>
    lastArea && {
      x: Math.round(lastArea.dx),
      y: Math.round(lastArea.dy),
      width: Math.round(lastArea.width),
      height: Math.round(lastArea.height),
    };

  return { start, stop, selected, point, area, resize, drawn };
}
