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
  'pinpoint-toolkit, pinpoint-pins, pinpoint-composer, pinpoint-rec-box, pinpoint-overlay, pinpoint-viewer';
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
      struck: struck(e),
      // Anywhere in a button; a whole line of a bill can be a link, so only the link's own text.
      link:
        !!e.closest('button, [role=button]') ||
        e.matches('a, input[type=submit], input[type=button]'),
    };
  });
  const title = tidy(document.title).slice(0, LONGEST_TITLE);
  return { screen: { title, width: innerWidth, height: innerHeight, parts }, nodes };
}

/** Crossed out, by itself or by a part around it: the line is drawn over what is inside it. */
function struck(e: Element): boolean {
  if (e.closest('s, del')) return true;
  for (let p: Element | null = e; p; p = p.parentElement) {
    const { textDecorationLine, display, position, float } = getComputedStyle(p);
    if (textDecorationLine.includes('line-through')) return true;
    // The line of the parts around isn't drawn over these.
    if (display.startsWith('inline-') || float !== 'none' || /absolute|fixed/.test(position))
      return false;
  }
  return false;
}

/** The page and every shadow root in it, closed ones too: a style reaches only its own. */
function rootsOf(root: Document | ShadowRoot): (Document | ShadowRoot)[] {
  const inside = [...root.querySelectorAll<HTMLElement>('*')].flatMap((e) => {
    if (!(e instanceof HTMLElement) || e.matches(PINPOINT)) return [];
    // Only the extension has browser.dom, which opens the closed ones.
    const shadow = browser.dom?.openOrClosedShadowRoot(e) ?? e.shadowRoot;
    return shadow ? rootsOf(shadow) : [];
  });
  return [root, ...inside];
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
 * a comment being written stays as it is. Frames are hidden whole: a card number is often typed in
 * one, and nothing here can reach inside. Returns what shows everything again.
 */
export function hideForPicture(): () => void {
  const editable = '[contenteditable]:not([contenteditable=false])';
  const css = `
    :is(${PINPOINT}, iframe, frame, object, embed) { opacity: 0 !important; }
    :is(${TYPED}, ${editable}), ${editable} * {
      -webkit-text-fill-color: transparent !important; text-shadow: none !important; }
    :is(input, textarea)::placeholder { -webkit-text-fill-color: revert !important; }`;
  const sheets = rootsOf(document).map((root) => {
    const sheet = document.createElement('style');
    sheet.textContent = css;
    (root instanceof Document ? root.documentElement : root).append(sheet);
    return sheet;
  });
  return () => sheets.forEach((sheet) => sheet.remove());
}
