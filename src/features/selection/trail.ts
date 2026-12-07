import { selectorFor } from './context.ts';

/** One step of Chrome DevTools Recorder's format, so the trail can be replayed there (UC-108). */
export type Step =
  | {
      type: 'setViewport';
      width: number;
      height: number;
      deviceScaleFactor: number;
      isMobile: false;
      hasTouch: false;
      isLandscape: false;
    }
  | { type: 'navigate'; url: string }
  | { type: 'click'; selectors: string[][]; offsetX: number; offsetY: number }
  | { type: 'change'; selectors: string[][]; value: string };

/** Password and card fields keep their value out of the trail. */
export function isSecret(el: { type: string; autocomplete: string; name: string; id: string }) {
  if (el.type === 'password') return true;
  const hints = `${el.autocomplete} ${el.name} ${el.id}`.toLowerCase();
  return /\bcc-|card|cvc|cvv|iban/.test(hints);
}

const ours = (t: EventTarget | null) => t instanceof Element && t.tagName.startsWith('PINPOINT-');

/** Records the reviewer's navigation, clicks and changed values on this page. */
export function recordTrail(send: (step: Step) => void) {
  send({
    type: 'setViewport',
    width: innerWidth,
    height: innerHeight,
    deviceScaleFactor: devicePixelRatio,
    isMobile: false,
    hasTouch: false,
    isLandscape: false,
  });
  send({ type: 'navigate', url: location.href });
  addEventListener(
    'click',
    (e) => {
      if (!e.isTrusted || !(e.target instanceof Element) || ours(e.target)) return;
      const r = e.target.getBoundingClientRect();
      send({
        type: 'click',
        selectors: [[selectorFor(e.target)]],
        offsetX: Math.round(e.clientX - r.left),
        offsetY: Math.round(e.clientY - r.top),
      });
    },
    true,
  );
  addEventListener(
    'change',
    (e) => {
      const el = e.target;
      if (!e.isTrusted || ours(el)) return;
      if (
        !(el instanceof HTMLInputElement) &&
        !(el instanceof HTMLTextAreaElement) &&
        !(el instanceof HTMLSelectElement)
      )
        return;
      // A secret field still shows it was filled: replay leaves it empty, to fill by hand.
      send({ type: 'change', selectors: [[selectorFor(el)]], value: isSecret(el) ? '' : el.value });
    },
    true,
  );
}
