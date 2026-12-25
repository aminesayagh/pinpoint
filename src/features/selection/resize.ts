// The four corner handles that resize a comment's rectangle: on a pin's open comment, and while a
// new comment is written. Drawn inside a shadow root of the page, as plain DOM.

const MIN = 16;
const CORNERS = ['nw', 'ne', 'sw', 'se'] as const;

/** Handle styles, for the outline element that holds them (`.selector i`). */
export const handleCss = (selector: string) => `
  ${selector} i { position: absolute; width: 12px; height: 12px; box-sizing: border-box;
                  border: 2px solid var(--pp-color-action); border-radius: var(--pp-x-radius-handle);
                  background: var(--pp-color-surface);
                  pointer-events: auto; }
  ${selector} i[data-c='nw'] { left: -7px; top: -7px; cursor: nwse-resize; }
  ${selector} i[data-c='ne'] { right: -7px; top: -7px; cursor: nesw-resize; }
  ${selector} i[data-c='sw'] { left: -7px; bottom: -7px; cursor: nesw-resize; }
  ${selector} i[data-c='se'] { right: -7px; bottom: -7px; cursor: nwse-resize; }`;

/**
 * Adds the four handles to `outline`. Dragging one calls `move` with the rectangle as it is now,
 * then `end` once released. `start` gives the rectangle when the drag begins; undefined: no drag.
 */
export function addHandles(
  outline: HTMLElement,
  start: () => DOMRect | undefined,
  move: (r: DOMRect) => void,
  end: (r: DOMRect) => void,
) {
  for (const corner of CORNERS) {
    const handle = document.createElement('i');
    handle.dataset.c = corner;
    // The focus stays in the comment box: leaving it would close an empty one.
    handle.addEventListener('mousedown', (e) => e.preventDefault());
    handle.addEventListener('pointerdown', (e) => {
      const b = start();
      if (!b) return;
      e.preventDefault();
      e.stopPropagation();
      handle.setPointerCapture(e.pointerId);
      let now = b;
      const onMove = (m: PointerEvent) => {
        now = resized(b, corner, m.clientX - e.clientX, m.clientY - e.clientY);
        move(now);
      };
      const onUp = () => {
        handle.removeEventListener('pointermove', onMove);
        handle.removeEventListener('pointerup', onUp);
        handle.removeEventListener('pointercancel', onUp);
        if (now !== b) end(now);
      };
      handle.addEventListener('pointermove', onMove);
      handle.addEventListener('pointerup', onUp);
      handle.addEventListener('pointercancel', onUp);
    });
    outline.append(handle);
  }
}

/** The rectangle `b` with one corner moved by (dx, dy), never smaller than MIN on a side. */
export function resized(b: DOMRect, corner: string, dx: number, dy: number) {
  let { left, top, right, bottom } = b;
  if (corner.includes('w')) left = Math.min(left + dx, right - MIN);
  if (corner.includes('e')) right = Math.max(right + dx, left + MIN);
  if (corner.includes('n')) top = Math.min(top + dy, bottom - MIN);
  if (corner.includes('s')) bottom = Math.max(bottom + dy, top + MIN);
  return new DOMRect(left, top, right - left, bottom - top);
}
