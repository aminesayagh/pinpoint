// What a comment records about the selected element (MAS-68). Everything here is best effort:
// pages change, and a selector or position may no longer match later.
// Data minimization: no form values, no child HTML, and only a short text.
import { finder } from '@medv/finder';
import type { PageContext } from '@/lib/messages';

const SAFE_ATTRS = /^(id|class|role|type|name|href|src|alt|title|placeholder|for|aria-.+)$/;

/**
 * A short CSS selector that finds the element again (@medv/finder): ids, classes and stable
 * attributes when they are unique, positions only where needed, so the pin survives small page
 * changes. Only harmless attributes: the selector goes into the Linear issue. `budget` (ms): past
 * it, a positional path. The trail asks on every click and passes a small one (MAS-259).
 */
export function selectorFor(el: Element, budget = 200) {
  try {
    return finder(el, {
      // Generated names (css-1x2y3z, a hash, digits) change with each build: never used.
      idName: (n) => !/\d{3,}|^[a-f0-9-]{8,}$|^:/.test(n),
      className: (n) => !/\d{3,}|^(css|sc|jsx|svelte|emotion)-|__[a-z0-9]{5,}$/i.test(n),
      attr: (name, value) =>
        /^(name|role|type|aria-label|data-testid|data-test|data-cy)$/.test(name) &&
        value.length < 60,
      timeoutMs: budget,
      maxNumberOfPathChecks: 2000,
    });
  } catch {
    return pathFor(el); // past the budget, or no longer in the page
  }
}

/** The fallback: a CSS path from the nearest unique id (or the root) down to the element. */
function pathFor(el: Element) {
  const parts: string[] = [];
  for (let e: Element | null = el; e && e !== document.documentElement; e = e.parentElement) {
    if (e.id && document.querySelectorAll(`#${CSS.escape(e.id)}`).length === 1) {
      parts.unshift(`#${CSS.escape(e.id)}`);
      break;
    }
    const tag = e.tagName.toLowerCase();
    const twins = [...(e.parentElement?.children ?? [])].filter((c) => c.tagName === e!.tagName);
    parts.unshift(twins.length > 1 ? `${tag}:nth-of-type(${twins.indexOf(e) + 1})` : tag);
  }
  return parts.join(' > ');
}

/** The element's opening tag with harmless attributes only (no value, no data-*, no children). */
export function htmlSnippet(el: Element) {
  const attrs = [...el.attributes]
    .filter((a) => SAFE_ATTRS.test(a.name))
    .map((a) => ` ${a.name}="${a.value.slice(0, 80).replace(/"/g, '&quot;')}"`)
    .join('');
  return `<${el.tagName.toLowerCase()}${attrs}>`.slice(0, 300);
}

const clean = (s?: string | null) => s?.replace(/\s+/g, ' ').trim() || undefined;

/** Accessible name first, then visible text. Never the content of fields people type into. */
export function labelFor(el: Element) {
  const byIds = el
    .getAttribute('aria-labelledby')
    ?.split(/\s+/)
    .map((id) => document.getElementById(id)?.textContent)
    .join(' ');
  const forLabel = el.id
    ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`)?.textContent
    : undefined;
  const typed = el.matches('input, textarea, select, [contenteditable=""], [contenteditable=true]');
  const label =
    clean(el.getAttribute('aria-label')) ??
    clean(byIds) ??
    clean(forLabel) ??
    clean(el.getAttribute('alt')) ??
    clean(el.getAttribute('title')) ??
    clean(el.getAttribute('placeholder')) ??
    (typed ? undefined : clean((el as HTMLElement).innerText));
  return label?.slice(0, 120);
}

export function pageContext(el: Element): PageContext {
  const r = el.getBoundingClientRect();
  return {
    page_url: location.href,
    page_title: document.title || undefined,
    viewport_width: window.innerWidth,
    viewport_height: window.innerHeight,
    element: {
      selector: selectorFor(el),
      tag: el.tagName.toLowerCase(),
      visible_text: labelFor(el),
      html_snippet: htmlSnippet(el),
      x: Math.round(r.left),
      y: Math.round(r.top),
      width: Math.round(r.width),
      height: Math.round(r.height),
      // Document coordinates: scrolling is added back.
      page_x: Math.round(r.left + window.scrollX),
      page_y: Math.round(r.top + window.scrollY),
    },
  };
}
