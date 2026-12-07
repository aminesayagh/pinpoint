// The comment card, opened from a pin on the reviewed page (MAS-202: UC-75 open, UC-81 time,
// UC-32 edit, UC-33 delete; MAS-203: UC-15 answer, UC-76 make an answer its own issue). An
// extension frame: it reads and writes the comment itself, and the side panel follows through the
// database's change notification. It tells the page script (pins.ts) its height and when to close.
import {
  addComment,
  deleteComment,
  getComment,
  splitAnswer,
  updateComment,
  type Comment,
  type CommentView,
} from '@/lib/db';
import { ago } from '@/lib/time';

/** What the card shows; `of` is the comment's id or one of its answers'. */
type State = { kind: 'view' } | { kind: 'menu' | 'editing' | 'deleting'; of: string };

const card = document.querySelector<HTMLElement>('.card')!;
const id = new URLSearchParams(location.search).get('id') ?? '';
const toPage = (m: { size: number } | 'close') => parent.postMessage({ pinpoint: m }, '*');

let comment: CommentView | undefined;
let state: State = { kind: 'view' };
let error = '';
let answerText = ''; // kept while the card redraws
let focusAnswer = false;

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

/** A Lucide icon, built as nodes: no markup is parsed. */
function icon(shapes: [string, Record<string, string>][]) {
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
  for (const [tag, a] of shapes) {
    const shape = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(a)) shape.setAttribute(k, v);
    svg.append(shape);
  }
  return svg;
}
const ELLIPSIS: [string, Record<string, string>][] = ['12', '19', '5'].map((cx) => [
  'circle',
  { cx, cy: '12', r: '1' },
]);
const SPLIT: [string, Record<string, string>][] = [
  'M16 3h5v5',
  'M8 3H3v5',
  'M12 22v-8.3a4 4 0 0 0-1.172-2.872L3 3',
  'm15 9 6-6',
].map((d) => ['path', { d }]);

function iconButton(label: string, shapes: typeof SPLIT, onclick: () => void, expanded?: boolean) {
  const b = h('button', { type: 'button', class: 'icon', title: label, onclick });
  b.append(icon(shapes));
  b.setAttribute('aria-label', label);
  if (expanded !== undefined) {
    b.setAttribute('aria-haspopup', 'menu');
    b.setAttribute('aria-expanded', String(expanded));
  }
  return b;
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

const errorLine = () => error && h('p', { class: 'error', role: 'alert', textContent: error });
const is = (kind: State['kind'], of: string) =>
  state.kind === kind && 'of' in state && state.of === of;

/** A text box: Enter saves, Shift+Enter adds a line. */
function textBox(
  value: string,
  label: string,
  onSave: (text: string) => void,
  onInput?: (t: string) => void,
) {
  const text = h('textarea', { value });
  text.setAttribute('aria-label', label);
  text.addEventListener('input', () => onInput?.(text.value));
  text.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      // Once: the box is locked until the card redraws, so a second Enter adds nothing twice.
      if (text.value.trim() && !text.readOnly) {
        text.readOnly = true;
        onSave(text.value.trim());
      }
    }
  });
  return text;
}

/** Editing a comment or an answer, in place. */
function editor(of: string, value: string) {
  const save = (text: string) =>
    void run(
      () => updateComment(of, { content: { text } }),
      () => void load({ kind: 'view' }),
    );
  const text = textBox(value, 'Edit', save);
  const saveButton = button('Save', () => text.value.trim() && save(text.value.trim()), true);
  text.addEventListener('input', () => (saveButton.disabled = !text.value.trim()));
  queueMicrotask(() => {
    text.focus();
    text.setSelectionRange(text.value.length, text.value.length);
  });
  const err = errorLine();
  return [
    text,
    ...(err ? [err] : []),
    h(
      'div',
      { class: 'actions' },
      button('Cancel', () => go({ kind: 'view' })),
      saveButton,
    ),
  ];
}

function menu(of: string) {
  const m = h(
    'div',
    { class: 'menu' },
    button('Edit', () => go({ kind: 'editing', of })),
    button('Delete', () => go({ kind: 'deleting', of })),
  );
  m.setAttribute('role', 'menu');
  for (const item of m.children) item.setAttribute('role', 'menuitem');
  queueMicrotask(() => (m.firstElementChild as HTMLElement).focus());
  return m;
}

function answerRow(a: Comment, draft: boolean) {
  const row = h('li', { class: 'answer' });
  if (is('editing', a.id)) {
    row.append(...editor(a.id, a.content.text));
    return row;
  }
  row.append(
    h(
      'div',
      { class: 'head' },
      h('span', { textContent: ago(a.created_at) }),
      draft &&
        h(
          'span',
          { class: 'tools' },
          iconButton(
            'Make it its own issue',
            SPLIT,
            () =>
              void run(
                () => splitAnswer(a.id),
                () => void load({ kind: 'view' }),
              ),
          ),
          iconButton(
            'More actions',
            ELLIPSIS,
            () => go(is('menu', a.id) ? { kind: 'view' } : { kind: 'menu', of: a.id }),
            is('menu', a.id),
          ),
        ),
    ),
    h('p', { class: 'text', textContent: a.content.text }),
  );
  if (is('menu', a.id)) row.querySelector('.head')!.append(menu(a.id));
  return row;
}

/** The frame's height: the card, or a menu that floats past its bottom. */
function size() {
  const menus = [...document.querySelectorAll('.menu')].map(
    (m) => m.getBoundingClientRect().bottom,
  );
  toPage({ size: Math.ceil(Math.max(document.body.offsetHeight, ...menus.map((b) => b + 12))) });
}

function render() {
  queueMicrotask(size);
  card.replaceChildren();
  if (!comment) {
    card.append(h('p', { class: 'note', textContent: 'This comment no longer exists.' }));
    return;
  }
  const c = comment;
  const draft = c.status === 'draft';

  if (state.kind === 'deleting') {
    const answer = state.of !== c.id;
    const n = c.answers.length;
    const of = state.of;
    card.append(
      h('p', {
        class: 'title',
        textContent: answer ? 'Delete this answer?' : 'Delete this comment?',
      }),
      h('p', {
        class: 'text',
        textContent:
          !answer && n
            ? `It won't be sent, nor its ${n === 1 ? 'answer' : `${n} answers`}.`
            : "It won't be sent.",
      }),
      errorLine(),
      h(
        'div',
        { class: 'actions' },
        button('Cancel', () => go({ kind: 'view' })),
        button(
          'Delete',
          () =>
            void run(
              () => deleteComment(of),
              () => (answer ? void load({ kind: 'view' }) : toPage('close')),
            ),
          true,
        ),
      ),
    );
    card.querySelector<HTMLButtonElement>('.primary')?.focus();
    return;
  }

  const head = h(
    'div',
    { class: 'head' },
    h('span', { textContent: `${c.sequence_number} · ${ago(c.created_at)}` }),
    // Sent or waiting for a check: what is in Linear is no longer changed from here.
    draft &&
      iconButton(
        'More actions',
        ELLIPSIS,
        () => go(is('menu', c.id) ? { kind: 'view' } : { kind: 'menu', of: c.id }),
        is('menu', c.id),
      ),
  );
  if (is('menu', c.id)) head.append(menu(c.id));
  card.append(head);
  if (is('editing', c.id)) card.append(...editor(c.id, c.content.text));
  else card.append(h('p', { class: 'text', textContent: c.content.text }));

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

  if (c.answers.length)
    card.append(h('ul', { class: 'answers' }, ...c.answers.map((a) => answerRow(a, draft))));

  // UC-15: an answer completes the comment, in the same issue.
  if (draft && state.kind === 'view') {
    const field = textBox(
      answerText,
      'Answer',
      (text) =>
        void run(
          () =>
            addComment({
              session_id: c.session_id,
              parent_comment_id: c.id,
              content: { text },
              metadata: c.metadata,
            }),
          () => {
            answerText = '';
            focusAnswer = true;
            void load({ kind: 'view' });
          },
        ),
      (t) => (answerText = t),
    );
    field.placeholder = 'Answer…';
    field.rows = 1;
    card.append(field, errorLine());
    if (focusAnswer) {
      focusAnswer = false;
      queueMicrotask(() => field.focus());
    }
  }
}

async function load(next: State = state) {
  comment = await getComment(id);
  go(next);
}

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (state.kind === 'view') toPage('close');
  else go({ kind: 'view' });
});
new ResizeObserver(size).observe(document.body);
window.addEventListener('focus', () =>
  card.querySelector<HTMLElement>('textarea, button')?.focus(),
);
void load();
