// The comment card, opened from a pin on the reviewed page (MAS-202: UC-75 open, UC-81 time,
// UC-32 edit, UC-33 delete). An extension frame: it reads and writes the comment itself, and the
// side panel follows through the database's change notification. It tells the page script
// (pins.ts) its height and when to close.
import { deleteComment, getComment, updateComment, type CommentView } from '@/lib/db';
import { ago } from '@/lib/time';

type State = 'view' | 'menu' | 'editing' | 'deleting';

const card = document.querySelector<HTMLElement>('.card')!;
const id = new URLSearchParams(location.search).get('id') ?? '';
const toPage = (m: { size: number } | 'close') => parent.postMessage({ pinpoint: m }, '*');

let comment: CommentView | undefined;
let state: State = 'view';
let error = '';

function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> & { class?: string } = {},
  ...children: (Node | string | false | undefined)[]
) {
  const el = document.createElement(tag);
  const { class: className, ...rest } = props;
  if (className) el.className = className;
  Object.assign(el, rest);
  el.append(...children.filter((c): c is Node | string => !!c));
  return el;
}

const button = (text: string, onclick: () => void, primary = false) =>
  h('button', { type: 'button', textContent: text, onclick, class: primary ? 'primary' : '' });

// Lucide "ellipsis", as in the side panel. Built as nodes: no markup is parsed.
function ellipsis() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  const attrs = {
    width: '16',
    height: '16',
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '2',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
  };
  for (const [k, v] of Object.entries(attrs)) svg.setAttribute(k, v);
  for (const cx of ['12', '19', '5']) {
    const dot = document.createElementNS(ns, 'circle');
    for (const [k, v] of Object.entries({ cx, cy: '12', r: '1' })) dot.setAttribute(k, v);
    svg.append(dot);
  }
  return svg;
}

function go(next: State) {
  state = next;
  error = '';
  render();
}

async function run(action: () => Promise<unknown>, then: () => void) {
  try {
    await action();
    then();
  } catch (e) {
    error = `Could not save: ${(e as Error).message}`;
    render();
  }
}

function render() {
  card.replaceChildren();
  if (!comment) {
    card.append(h('p', { class: 'note', textContent: 'This comment no longer exists.' }));
    return;
  }
  const c = comment;
  const draft = c.status === 'draft';

  if (state === 'deleting') {
    card.append(
      h('p', { class: 'title', textContent: 'Delete this comment?' }),
      h('p', { class: 'text', textContent: "It won't be sent." }),
      error && h('p', { class: 'error', role: 'alert', textContent: error }),
      h(
        'div',
        { class: 'actions' },
        button('Cancel', () => go('view')),
        button(
          'Delete',
          () =>
            void run(
              () => deleteComment(c.id),
              () => toPage('close'),
            ),
          true,
        ),
      ),
    );
    card.querySelector<HTMLButtonElement>('.primary')?.focus();
    return;
  }

  const more = h('button', {
    type: 'button',
    class: 'icon',
    onclick: () => go(state === 'menu' ? 'view' : 'menu'),
  });
  more.append(ellipsis());
  more.setAttribute('aria-label', 'More actions');
  more.setAttribute('aria-haspopup', 'menu');
  more.setAttribute('aria-expanded', String(state === 'menu'));
  card.append(
    h(
      'div',
      { class: 'head' },
      h('span', { textContent: `${c.sequence_number} · ${ago(c.created_at)}` }),
      // Sent or waiting for a check: what is in Linear is no longer changed from here.
      draft && more,
    ),
  );

  if (state === 'editing') {
    const text = h('textarea', { value: c.content.text });
    text.setAttribute('aria-label', 'Comment');
    const save = button(
      'Save',
      () =>
        void run(
          () => updateComment(c.id, { content: { text: text.value.trim() } }),
          () => void load('view'),
        ),
      true,
    );
    text.addEventListener('input', () => (save.disabled = !text.value.trim()));
    text.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && text.value.trim()) {
        e.preventDefault();
        save.click();
      }
    });
    card.append(
      text,
      error && h('p', { class: 'error', role: 'alert', textContent: error }),
      h(
        'div',
        { class: 'actions' },
        button('Cancel', () => go('view')),
        save,
      ),
    );
    text.focus();
    text.setSelectionRange(text.value.length, text.value.length);
    return;
  }

  card.append(h('p', { class: 'text', textContent: c.content.text }));
  if (c.status === 'unconfirmed')
    card.append(
      h('p', { class: 'note', textContent: 'Not confirmed: the issue may exist in Linear.' }),
    );
  if (c.issue?.url)
    card.append(
      h(
        'p',
        { class: 'note' },
        'Sent as ',
        h('a', {
          href: c.issue.url,
          target: '_blank',
          rel: 'noreferrer',
          textContent: c.issue.external_id ?? '',
        }),
      ),
    );
  if (state === 'menu') {
    const menu = h(
      'div',
      { class: 'menu' },
      button('Edit', () => go('editing')),
      button('Delete', () => go('deleting')),
    );
    menu.setAttribute('role', 'menu');
    for (const item of menu.children) item.setAttribute('role', 'menuitem');
    card.append(menu);
    (menu.firstElementChild as HTMLElement).focus();
  }
}

async function load(next: State = state) {
  comment = await getComment(id);
  go(next);
}

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (state === 'view') toPage('close');
  else go('view');
});
new ResizeObserver(() => toPage({ size: document.body.offsetHeight })).observe(document.body);
window.addEventListener('focus', () =>
  card.querySelector<HTMLElement>('textarea, button')?.focus(),
);
void load();
