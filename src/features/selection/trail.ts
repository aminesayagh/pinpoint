import type { PageState } from '@/lib/db';
import { selectorFor } from './context.ts';

/** ms for a click's selector: a click on a large page must not wait (past it, a path). */
const TRAIL_BUDGET = 20;

/**
 * One step of Chrome DevTools Recorder's format, so the trail can be replayed there (UC-108). The
 * background adds the viewport and navigate steps from the page state sent with each one.
 */
export type Step =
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
export function recordTrail(send: (page: PageState, step?: Step) => void) {
  const page = (): PageState => ({
    url: location.href,
    width: innerWidth,
    height: innerHeight,
    scale: devicePixelRatio,
  });
  send(page()); // the page visited, even with no click
  addEventListener(
    'click',
    (e) => {
      if (!e.isTrusted || !(e.target instanceof Element) || ours(e.target)) return;
      const r = e.target.getBoundingClientRect();
      send(page(), {
        type: 'click',
        selectors: [[selectorFor(e.target, TRAIL_BUDGET)]],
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
      send(page(), {
        type: 'change',
        selectors: [[selectorFor(el, TRAIL_BUDGET)]],
        value: isSecret(el) ? '' : el.value,
      });
    },
    true,
  );
}
