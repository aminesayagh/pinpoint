import { computePosition, flip, offset, platform, shift, type Placement } from '@floating-ui/dom';

/**
 * MAS-264: a floating box (the comment box, a pin's card) beside its rectangle, never over it:
 * right, else left, else under, else above, kept inside the window (Floating UI). `pad`: the
 * transparent room the frame keeps around the box for its shadow; `gap`: between box and
 * rectangle. Over the rectangle only when nothing fits, as Floating UI's best fit. `height`: the
 * box's own height, when the frame is taller for a menu hanging out of it: the menu opening
 * mustn't move the box.
 */
export function placeBeside(
  rect: DOMRect,
  frame: HTMLElement,
  { gap, pad, height }: { gap: number; pad: number; height?: number },
): Promise<Placement> {
  return computePosition({ getBoundingClientRect: () => rect }, frame, {
    strategy: 'fixed',
    platform: height
      ? {
          ...platform,
          getDimensions: async (el) =>
            el === frame ? { width: frame.offsetWidth, height } : platform.getDimensions(el),
        }
      : platform,
    placement: 'right-start',
    middleware: [
      offset({ mainAxis: gap - pad, crossAxis: -pad }),
      flip({ fallbackPlacements: ['left-start', 'bottom-start', 'top-start'] }),
      shift({ padding: gap - pad, crossAxis: true }),
    ],
  }).then(({ x, y, placement }) => {
    // Placed by the box's own height, the frame (with its menu) may still pass the window's
    // bottom: then it rises just enough for the menu to show.
    if (height) y = Math.max(0, Math.min(y, innerHeight - frame.offsetHeight));
    Object.assign(frame.style, { left: `${x}px`, top: `${y}px` });
    return placement;
  });
}
