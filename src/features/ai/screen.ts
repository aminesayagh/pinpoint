// What an agent gets of the page: its visible parts, each with an id and its place on the picture.
// Runs in the page's content script. What the visitor typed is never read.

/** One visible part of the page. */
export interface Part {
  id: number;
  tag: string;
  text: string;
  /** x, y, width, height in the viewport (CSS px). */
  box: [number, number, number, number];
  /** The part it is in (its id), 0 for none. */
  up: number;
  /** Crossed out, such as an old price. */
  struck: boolean;
  /** A link or a button. */
  link: boolean;
}

export interface Screen {
  title: string;
  width: number;
  height: number;
  parts: Part[];
}

const MOST_PARTS = 250;
const MOST_TEXT = 300;
const LONGEST_TITLE = 500;
/** Pinpoint's own layers on the page. */
const PINPOINT =
  'pinpoint-toolkit, pinpoint-pins, pinpoint-composer, pinpoint-rec-box, pinpoint-overlay';
const USABLE = 'a, button, input, select, textarea, img, [role=button]';
const TYPED = 'textarea, input:not([type=button], [type=submit], [type=reset])';

const tidy = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
const own = (e: Element) =>
  tidy([...e.childNodes].map((n) => (n.nodeType === 3 ? n.nodeValue : '')).join(' '));

/**
 * The parts in view, and their elements in the same order (part 1 is `nodes[0]`).
 * ponytail: no frames or shadow DOM; add them when a reviewed site needs it.
 */
export function readScreen(): { screen: Screen; nodes: HTMLElement[] } {
  const nodes: HTMLElement[] = [];
  const texts: string[] = [];
  for (const e of document.body.querySelectorAll<HTMLElement>('*')) {
    if (nodes.length === MOST_PARTS) break;
    if (e.matches('script, style, noscript, option') || e.closest(PINPOINT)) continue;
    const words = own(e);
    if (!words && !e.matches(USABLE)) continue;
    if (!e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const r = e.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    if (r.bottom <= 0 || r.right <= 0 || r.top >= innerHeight || r.left >= innerWidth) continue;
    nodes.push(e);
    texts.push(textOf(e, words).slice(0, MOST_TEXT));
  }
  const parts = nodes.map((e, i): Part => {
    const r = e.getBoundingClientRect();
    let up = 0;
    for (let p = e.parentElement; p && !up; p = p.parentElement) up = nodes.indexOf(p) + 1;
    return {
      id: i + 1,
      tag: e.tagName.toLowerCase().slice(0, 40),
      text: texts[i]!,
      box: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)],
      up,
      struck:
        !!e.closest('s, del') || getComputedStyle(e).textDecorationLine.includes('line-through'),
      link: e.matches('a, button, [role=button], input[type=submit], input[type=button]'),
    };
  });
  const title = tidy(document.title).slice(0, LONGEST_TITLE);
  return { screen: { title, width: innerWidth, height: innerHeight, parts }, nodes };
}

function textOf(e: HTMLElement, words: string): string {
  const field = e as HTMLInputElement;
  const label =
    e.getAttribute('aria-label') ||
    (e as HTMLImageElement).alt ||
    field.placeholder ||
    (field.labels?.[0] && own(field.labels[0]));
  if (e.matches(TYPED) || e.isContentEditable) return tidy(label);
  if (e.matches('input')) return tidy(field.value) || tidy(label);
  if (e.matches('select'))
    return tidy((e as HTMLSelectElement).selectedOptions[0]?.text) || tidy(label);
  // A part that holds a field or an editable text: its own words only, never what is typed in it.
  if (e.querySelector(`${TYPED}, [contenteditable]`)) return words || tidy(label);
  return tidy(e.innerText) || tidy(label);
}

/**
 * Hides Pinpoint itself and what the visitor typed, while the picture is taken. Nothing is closed:
 * a comment being written stays as it is. Returns what shows everything again.
 */
export function hideForPicture(): () => void {
  const sheet = document.createElement('style');
  const editable = '[contenteditable]:not([contenteditable=false])';
  sheet.textContent = `
    ${PINPOINT} { opacity: 0 !important; }
    :is(${TYPED}, ${editable}), ${editable} * {
      -webkit-text-fill-color: transparent !important; text-shadow: none !important; }
    :is(input, textarea)::placeholder { -webkit-text-fill-color: revert !important; }`;
  document.documentElement.append(sheet);
  return () => sheet.remove();
}
