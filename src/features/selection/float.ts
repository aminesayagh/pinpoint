import { computePosition, flip, offset, shift, type Placement } from '@floating-ui/dom';

/**
 * MAS-264: a floating box (the comment box, a pin's card) beside its rectangle, never over it:
 * right, else left, else under, else above, kept inside the window (Floating UI). `pad`: the
 * transparent room the frame keeps around the box for its shadow; `gap`: between box and
 * rectangle. Over the rectangle only when nothing fits, as Floating UI's best fit. `keep`: the side
 * found before, kept while the box changes size (only moved to stay in the window).
 */
export function placeBeside(
  rect: DOMRect,
  frame: HTMLElement,
  { gap, pad, keep }: { gap: number; pad: number; keep?: Placement },
): Promise<Placement> {
  return computePosition({ getBoundingClientRect: () => rect }, frame, {
    strategy: 'fixed',
    placement: keep ?? 'right-start',
    middleware: [
      offset({ mainAxis: gap - pad, crossAxis: -pad }),
      !keep && flip({ fallbackPlacements: ['left-start', 'bottom-start', 'top-start'] }),
      shift({ padding: gap - pad, crossAxis: true }),
    ],
  }).then(({ x, y, placement }) => {
    Object.assign(frame.style, { left: `${x}px`, top: `${y}px` });
    return placement;
  });
}
