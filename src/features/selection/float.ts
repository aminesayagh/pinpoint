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

const TAIL = 300; // ms of following after the last change: a transition, smooth scrolling

/**
 * MAS-224: runs `update` at most once a frame, and only while something on the page may move: a
 * scroll (any scroller; a wheel, a touch or a key for scrollers inside a shadow root, whose scroll
 * the page doesn't hear), the window resized, the page changed (elements added, removed or
 * restyled), the pointer or the focus moved (`:hover`, `:focus-within`), an input changed
 * (`:checked`), an animation or transition started or ended, an image or a font loaded. After
 * each, it keeps following for TAIL, and as long as an animation runs (CSS or script): a long
 * transition, a carousel. An idle page costs nothing. Pinpoint's own layers live in closed shadow
 * roots, out of the observer's sight: moving a pin never wakes it.
 * `poke`: follow now (Pinpoint's own changes: a card resized, a handle dragged).
 */
export function follow(update: () => void) {
  let raf = 0;
  let until = 0;
  // ponytail: a page with an endless animation (a spinner) is followed every frame, as before.
  const moving = () =>
    performance.now() < until ||
    !!document.getAnimations?.().some((a) => a.playState === 'running');
  const frame = () => {
    update();
    raf = moving() ? requestAnimationFrame(frame) : 0;
  };
  const poke = () => {
    until = performance.now() + TAIL;
    if (!raf) raf = requestAnimationFrame(frame);
  };
  const opts = { capture: true, passive: true };
  const EVENTS = [
    'scroll',
    'wheel',
    'touchmove',
    'keydown',
    'pointerover',
    'pointerout',
    'focusin',
    'focusout',
    'input',
    'change',
    'transitionrun',
    'transitionend',
    'animationstart',
    'animationend',
    'load',
    'loadedmetadata',
  ] as const;
  for (const type of EVENTS) document.addEventListener(type, poke, opts);
  window.addEventListener('resize', poke, opts);
  document.fonts?.addEventListener('loadingdone', poke);
  const observer = new MutationObserver(poke);
  observer.observe(document.documentElement, {
    subtree: true,
    childList: true,
    attributes: true,
    characterData: true,
  });
  return {
    poke,
    stop() {
      cancelAnimationFrame(raf);
      raf = 0;
      for (const type of EVENTS) document.removeEventListener(type, poke, opts);
      window.removeEventListener('resize', poke, opts);
      document.fonts?.removeEventListener('loadingdone', poke);
      observer.disconnect();
    },
  };
}
