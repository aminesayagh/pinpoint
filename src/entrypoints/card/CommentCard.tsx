// The comment card, opened from a pin on the reviewed page (MAS-202: UC-75 open, UC-81 time,
// UC-32 edit, UC-33 delete; MAS-203: UC-15 answer, UC-76 make an answer its own issue), drawn as
// comment-card on the board (MAS-222): a header, then each comment and answer with the person's
// picture, name and time, then the reply row. An extension frame: it reads and writes the comment
// itself, and the side panel follows through the database's change notification. It tells the page
// script (pins.ts) its height and when to close.
import { ArrowUp, Ellipsis, Split, X } from 'lucide-react';
import { Button, Dropdown, Label, Tooltip } from '@heroui/react';
import { useEffect, useLayoutEffect, useState, type ReactNode } from 'react';
import { Avatar } from '@/components/Avatar';
import { CommentField, frameHeight } from '@/features/feedback/CommentField';
import {
  addComment,
  deleteComment,
  getComment,
  getUser,
  splitAnswer,
  updateComment,
  type Comment,
  type User,
} from '@/lib/db';
import { ago } from '@/lib/time';
import { useLive } from '@/lib/useLive';

const PAD = 28; // the body's bottom padding, kept under a menu that floats past the card
const toPage = (m: { size: number } | 'close') => parent.postMessage({ pinpoint: m }, '*');
const report = () => toPage({ size: frameHeight(PAD) });

/** The page focuses the frame: hand it on to the first field or button, unless one has it. */
function focusFirst() {
  if (document.activeElement === document.body)
    // The reply box first: on the "⋯" button, the focus ring showed as a big blue circle.
    (document.querySelector<HTMLElement>('textarea') ?? document.querySelector('button'))?.focus();
}

/** What the card shows; `of` is the comment's id or one of its answers'. */
type State = { kind: 'view' } | { kind: 'editing' | 'deleting'; of: string };

export function CommentCard({ id }: { id: string }) {
  const comment = useLive(() => getComment(id), id);
  // MAS-221: comments have no author of their own; the connected person wrote them.
  const user = useLive(getUser).value;
  const [state, setState] = useState<State>({ kind: 'view' });
  const [error, setError] = useState('');
  // Kept here, not in the reply box: the box is hidden while editing or deleting.
  const [replyText, setReplyText] = useState('');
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
      className="flex flex-col gap-3 rounded-2xl border border-default bg-surface p-4 text-sm shadow-lg"
      style={{ marginBottom: menuOpen ? 96 : 0 }}
    >
      <div className="flex items-center justify-between">
        <h1 className="text-[15px] font-medium">Comment</h1>
        <Button
          isIconOnly
          size="sm"
          variant="ghost"
          aria-label="Close"
          onPress={() => toPage('close')}
        >
          <X size={16} />
        </Button>
      </div>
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
        <p className="text-base font-semibold">
          {answer ? 'Delete this answer?' : 'Delete this comment?'}
        </p>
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

  /** A comment or an answer: picture, name, time and its tools, then its text. */
  const entry = (x: Comment, answer: boolean) =>
    state.kind === 'editing' && state.of === x.id ? (
      // While editing: only the picture beside the field (board: comment-card.editing).
      <div key={x.id} className="flex items-start gap-3">
        <span className="mt-1">
          <Avatar name={user?.name} url={user?.avatar_url} />
        </span>
        <Editor
          value={x.content.text}
          onSave={(text) => run(() => updateComment(x.id, { content: { text } }))}
          onCancel={() => go({ kind: 'view' })}
        />
      </div>
    ) : (
      <div key={x.id} className="flex flex-col gap-1">
        <div className="flex min-h-7 items-center gap-3">
          <Avatar name={user?.name} url={user?.avatar_url} />
          <span className="truncate font-medium">{user?.name ?? 'You'}</span>
          <span className="flex-none text-xs text-muted">{ago(x.created_at)}</span>
          {draft && (
            <span className="ml-auto flex flex-none gap-0.5">
              {answer && (
                <Tooltip delay={300}>
                  <Button
                    isIconOnly
                    size="sm"
                    variant="ghost"
                    aria-label="Make it its own issue"
                    onPress={() => run(() => splitAnswer(x.id))}
                  >
                    <Split size={16} />
                  </Button>
                  <Tooltip.Content>Make it its own issue</Tooltip.Content>
                </Tooltip>
              )}
              {menu(x.id)}
            </span>
          )}
        </div>
        <p className="pl-10 break-words whitespace-pre-wrap">{x.content.text}</p>
      </div>
    );

  return card(
    <>
      {entry(c, false)}
      {c.answers.map((a) => entry(a, true))}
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
      {errorLine}
      {/* UC-15: an answer completes the comment, in the same issue. */}
      {draft && state.kind === 'view' && (
        <Reply
          user={user}
          text={replyText}
          onChange={setReplyText}
          onSave={(text) =>
            run(
              () =>
                addComment({
                  session_id: c.session_id,
                  parent_comment_id: c.id,
                  content: { text },
                  metadata: c.metadata,
                }),
              () => (setReplyText(''), setError('')),
            )
          }
        />
      )}
    </>,
  );
}

/** Editing a comment or an answer, in place: the comment field, with × and ✓. */
function Editor({
  value,
  onSave,
  onCancel,
}: {
  value: string;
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
    <CommentField
      variant="edit"
      text={text}
      setText={setText}
      onSubmit={save}
      onEscape={onCancel}
      onCancel={onCancel}
    />
  );
}

/** The reply row, under the comment: the picture, a rounded field, a round send button. */
function Reply({
  user,
  text,
  onChange,
  onSave,
}: {
  user?: User;
  text: string;
  onChange: (text: string) => void;
  onSave: (text: string) => Promise<unknown>;
}) {
  const [saving, setSaving] = useState(false);
  const save = () => {
    if (!text.trim() || saving) return;
    setSaving(true);
    void onSave(text.trim()).finally(() => setSaving(false));
  };
  return (
    <div className="flex items-center gap-3">
      <Avatar name={user?.name} url={user?.avatar_url} />
      <div className="flex min-w-0 flex-1 items-end gap-1.5 rounded-[18px] border border-slate-200 bg-slate-100 py-[5px] pr-[5px] pl-3.5 focus-within:border-[#2563eb] focus-within:bg-white">
        <textarea
          rows={1}
          aria-label="Reply"
          placeholder="Reply"
          value={text}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            // Enter replies, Shift+Enter adds a line.
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              save();
            }
          }}
          className="my-[3px] h-5 max-h-24 min-w-0 flex-1 resize-none border-0 bg-transparent p-0 leading-5 outline-none [field-sizing:content] placeholder:text-slate-400"
        />
        <button
          type="button"
          aria-label="Send the reply"
          disabled={!text.trim()}
          onClick={save}
          className="grid size-[26px] flex-none place-items-center rounded-full bg-[#2563eb] text-white disabled:bg-slate-200 disabled:text-slate-400"
        >
          <ArrowUp size={14} strokeWidth={2.5} />
        </button>
      </div>
    </div>
  );
}
