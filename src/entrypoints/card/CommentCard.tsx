// The comment card, opened from a pin on the reviewed page (MAS-202: UC-75 open, UC-81 time,
// UC-32 edit, UC-33 delete; MAS-203: UC-15 answer, UC-76 make an answer its own issue). An
// extension frame: it reads and writes the comment itself, and the side panel follows through the
// database's change notification. It tells the page script (pins.ts) its height and when to close.
import { Ellipsis, Split } from 'lucide-react';
import { Button, Dropdown, Label, TextArea, TextField, Tooltip } from '@heroui/react';
import {
  useEffect,
  useLayoutEffect,
  useState,
  type KeyboardEvent as KeyEvent,
  type ReactNode,
} from 'react';
import {
  addComment,
  deleteComment,
  getComment,
  splitAnswer,
  updateComment,
  type Comment,
} from '@/lib/db';
import { ago } from '@/lib/time';
import { useLive } from '@/lib/useLive';

const PAD = 28; // the body's bottom padding, kept under a menu that floats past the card
const toPage = (m: { size: number } | 'close') => parent.postMessage({ pinpoint: m }, '*');

/** The frame's height: the card, or an open menu that floats past its bottom. */
function report() {
  const popovers = [...document.querySelectorAll('[data-slot="dropdown-popover"]')].map(
    (p) => p.getBoundingClientRect().bottom + PAD,
  );
  toPage({ size: Math.ceil(Math.max(document.body.offsetHeight, ...popovers)) });
}

/** The page focuses the frame: hand it on to the first field or button, unless one has it. */
function focusFirst() {
  if (document.activeElement === document.body)
    // The answer box first: on the "⋯" button, the focus ring showed as a big blue circle.
    (document.querySelector<HTMLElement>('textarea') ?? document.querySelector('button'))?.focus();
}

/** What the card shows; `of` is the comment's id or one of its answers'. */
type State = { kind: 'view' } | { kind: 'editing' | 'deleting'; of: string };

export function CommentCard({ id }: { id: string }) {
  const comment = useLive(() => getComment(id), id);
  const [state, setState] = useState<State>({ kind: 'view' });
  const [error, setError] = useState('');
  // Kept here, not in the answer box: the box is hidden while editing or deleting.
  const [answerText, setAnswerText] = useState('');
  // Room under the card while a menu is open, so it opens below without being squeezed.
  const [menuOpen, setMenuOpen] = useState(false);

  const go = (next: State) => (setState(next), setError(''));
  const run = (action: () => Promise<unknown>, then: () => void = () => go({ kind: 'view' })) =>
    action().then(then, (e: Error) => setError(`Could not save: ${e.message}`));

  useLayoutEffect(report);
  useEffect(() => {
    const resize = new ResizeObserver(report);
    resize.observe(document.body);
    // The menu is drawn outside the card (a portal), so its arrival doesn't resize the body.
    const added = new MutationObserver(() => requestAnimationFrame(report));
    added.observe(document.body, { childList: true });
    window.addEventListener('focus', focusFirst);
    return () => {
      resize.disconnect();
      added.disconnect();
      window.removeEventListener('focus', focusFirst);
    };
  }, []);
  // Esc leaves editing or deleting, then closes the card.
  const viewing = state.kind === 'view';
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (viewing) toPage('close');
      else go({ kind: 'view' });
    };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [viewing]);
  // The frame may get focus before the comment is read: hand it on once the card is drawn.
  const loaded = comment.value !== undefined || !!comment.error;
  useEffect(() => {
    if (loaded && document.hasFocus()) focusFirst();
  }, [loaded]);

  const c = comment.value;
  const card = (children: ReactNode) => (
    <div
      role="dialog"
      aria-label="Comment"
      className="flex flex-col gap-2 rounded-xl border border-default bg-surface p-3 text-sm shadow-lg"
      style={{ marginBottom: menuOpen ? 96 : 0 }}
    >
      {children}
    </div>
  );
  const errorLine = error && (
    <p role="alert" className="text-xs text-danger">
      {error}
    </p>
  );

  if (!loaded) return null;
  if (comment.error)
    return card(
      <p className="text-xs text-danger">Could not read the comment: {comment.error.message}</p>,
    );
  if (!c) return card(<p className="text-xs text-muted">This comment no longer exists.</p>);
  // Sent or waiting for a check: what is in Linear is no longer changed from here.
  const draft = c.status === 'draft';

  if (state.kind === 'deleting') {
    const answer = state.of !== c.id;
    const n = c.answers.length;
    const of = state.of;
    return card(
      <>
        <p className="font-semibold">{answer ? 'Delete this answer?' : 'Delete this comment?'}</p>
        <p>
          {!answer && n
            ? `It won't be sent, nor its ${n === 1 ? 'answer' : `${n} answers`}.`
            : "It won't be sent."}
        </p>
        {errorLine}
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" onPress={() => go({ kind: 'view' })}>
            Cancel
          </Button>
          <Button
            size="sm"
            variant="danger"
            autoFocus
            onPress={() =>
              run(
                () => deleteComment(of),
                () => (answer ? go({ kind: 'view' }) : toPage('close')),
              )
            }
          >
            Delete
          </Button>
        </div>
      </>,
    );
  }

  const menu = (of: string) => (
    <Dropdown onOpenChange={setMenuOpen}>
      <Button isIconOnly size="sm" variant="ghost" aria-label="More actions">
        <Ellipsis size={16} />
      </Button>
      <Dropdown.Popover placement="bottom end" shouldFlip={false}>
        <Dropdown.Menu onAction={(k) => go({ kind: k === 'edit' ? 'editing' : 'deleting', of })}>
          <Dropdown.Item id="edit" textValue="Edit">
            <Label>Edit</Label>
          </Dropdown.Item>
          <Dropdown.Item id="delete" textValue="Delete" variant="danger">
            <Label>Delete</Label>
          </Dropdown.Item>
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );

  const body = (x: Comment) =>
    state.kind === 'editing' && state.of === x.id ? (
      <Editor
        value={x.content.text}
        error={errorLine}
        onSave={(text) => run(() => updateComment(x.id, { content: { text } }))}
        onCancel={() => go({ kind: 'view' })}
      />
    ) : (
      <p className="whitespace-pre-wrap break-words">{x.content.text}</p>
    );

  return card(
    <>
      <div className="flex min-h-7 items-center justify-between text-xs text-muted">
        <span>
          {c.sequence_number} · {ago(c.created_at)}
        </span>
        {draft && menu(c.id)}
      </div>
      {body(c)}
      {c.status === 'unconfirmed' && (
        <p className="text-xs text-muted">Not confirmed: the issue may exist in Linear.</p>
      )}
      {c.issue?.url && (
        <p className="text-xs text-muted">
          Sent as{' '}
          <a href={c.issue.url} target="_blank" rel="noreferrer" className="underline">
            {c.issue.external_id}
          </a>
        </p>
      )}
      {c.answers.length > 0 && (
        <ul className="flex flex-col gap-2 border-t border-default pt-2">
          {c.answers.map((a) => (
            <li key={a.id} className="flex flex-col gap-0.5">
              <div className="flex min-h-7 items-center justify-between text-xs text-muted">
                <span>{ago(a.created_at)}</span>
                {draft && (
                  <span className="flex gap-0.5">
                    <Tooltip delay={300}>
                      <Button
                        isIconOnly
                        size="sm"
                        variant="ghost"
                        aria-label="Make it its own issue"
                        onPress={() => run(() => splitAnswer(a.id))}
                      >
                        <Split size={16} />
                      </Button>
                      <Tooltip.Content>Make it its own issue</Tooltip.Content>
                    </Tooltip>
                    {menu(a.id)}
                  </span>
                )}
              </div>
              {body(a)}
            </li>
          ))}
        </ul>
      )}
      {/* UC-15: an answer completes the comment, in the same issue. */}
      {draft && state.kind === 'view' && (
        <Answer
          text={answerText}
          onChange={setAnswerText}
          error={errorLine}
          onSave={(text) =>
            run(
              () =>
                addComment({
                  session_id: c.session_id,
                  parent_comment_id: c.id,
                  content: { text },
                  metadata: c.metadata,
                }),
              () => (setAnswerText(''), setError('')),
            )
          }
        />
      )}
    </>,
  );
}

/** Enter saves, Shift+Enter adds a line; once, until the text changes again. */
function onEnter(save: () => void) {
  return (e: KeyEvent) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      save();
    }
  };
}

/** Editing a comment or an answer, in place. */
function Editor({
  value,
  error,
  onSave,
  onCancel,
}: {
  value: string;
  error: ReactNode;
  onSave: (text: string) => Promise<unknown>;
  onCancel: () => void;
}) {
  const [text, setText] = useState(value);
  const [saving, setSaving] = useState(false);
  const save = () => {
    if (!text.trim() || saving) return; // once: a second Enter saves nothing twice
    setSaving(true);
    void onSave(text.trim()).finally(() => setSaving(false));
  };
  return (
    <>
      <TextField value={text} onChange={setText} aria-label="Edit" autoFocus>
        <TextArea
          rows={3}
          onKeyDown={onEnter(save)}
          // Opens with the cursor after the text, to go on writing.
          onFocus={(e) => e.target.setSelectionRange(e.target.value.length, e.target.value.length)}
        />
      </TextField>
      {error}
      <div className="flex gap-2">
        <Button size="sm" variant="secondary" onPress={onCancel}>
          Cancel
        </Button>
        <Button size="sm" isDisabled={!text.trim()} onPress={save}>
          Save
        </Button>
      </div>
    </>
  );
}

/** The answer box, under the comment. */
function Answer({
  text,
  onChange,
  error,
  onSave,
}: {
  text: string;
  onChange: (text: string) => void;
  error: ReactNode;
  onSave: (text: string) => Promise<unknown>;
}) {
  const [saving, setSaving] = useState(false);
  const save = () => {
    if (!text.trim() || saving) return;
    setSaving(true);
    void onSave(text.trim()).finally(() => setSaving(false));
  };
  return (
    <>
      <TextField value={text} onChange={onChange} aria-label="Answer">
        <TextArea rows={1} placeholder="Answer…" onKeyDown={onEnter(save)} />
      </TextField>
      {error}
    </>
  );
}
