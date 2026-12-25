import { i18n } from '#i18n';
import { useTeamMembers } from '@/features/board/useMentions';
// The comment card, opened from a pin on the reviewed page (MAS-202: UC-75 open, UC-81 time,
// UC-32 edit, UC-33 delete; MAS-203: UC-15 answer, UC-76 make an answer its own issue), drawn as
// comment-card on the board (MAS-222): a header, then each comment and answer with the person's
// picture, name and time, then the reply row. An extension frame: it reads and writes the comment
// itself, and the side panel follows through the database's change notification. It tells the page
// script (pins.ts) its height and when to close.
import { toPage } from '@/lib/framePort';
import { IconButton } from '@/components/IconButton';
import { useConfirmDelete } from '@/components/useConfirmDelete';
import { Ellipsis, Split, X } from 'lucide-react';
import { Dropdown, Label } from '@/components/ui';
import { useEffect, useLayoutEffect, useState, type ReactNode } from 'react';
import { Avatar } from '@/components/Avatar';
import { frameHeight, viewerFrame, watchFloating } from '@/features/feedback/CommentField';
import { For, Keep, Resize, Show, Variant } from '@/components/Show';
import { Editor, Reply, SavedImages, Sending } from '@/features/feedback/CommentParts';
import { AuthorPicture, authorName, readText } from '@/features/chat/agents';
import {
  addComment,
  deleteComment,
  getComment,
  getUser,
  editComment,
  splitAnswer,
  type AuthoredComment,
} from '@/lib/db';
import { ago } from '@/lib/time';
import { useLive } from '@/lib/useLive';
import { useResizeObserver } from '@react-aria/utils';

const BODY = { current: document.body };
const PAD = 28; // the body's bottom padding, kept under a menu that floats past the card
const onViewer = viewerFrame;
// `card`: its own height, without a menu hanging out of it: the page places it by that.
const report = () => {
  // The card itself plus the body's padding (12 above, 28 below), without the room its menu takes.
  const dialog = document.querySelector('[role="dialog"]');
  const card = dialog ? Math.ceil(dialog.getBoundingClientRect().height) + 12 + 28 : undefined;
  toPage({ size: frameHeight(PAD), card });
};

/** The page focuses the frame: hand it on to the first field or button, unless one has it. */
function focusFirst() {
  if (document.activeElement === document.body)
    // The reply box first: on the "⋯" button, the focus ring showed as a big blue circle.
    (document.querySelector<HTMLElement>('textarea') ?? document.querySelector('button'))?.focus();
}

/** What the card shows; `of` is the comment's id or one of its answers'. */
type State = { kind: 'view' } | { kind: 'editing'; of: string };

/** `edit`: opened by the side panel's Edit, the comment is being edited from the start. */
export function CommentCard({ id, edit = false }: { id: string; edit?: boolean }) {
  const comment = useLive(() => getComment(id), id);
  // MAS-221: comments have no author of their own; the connected person wrote them.
  const user = useLive(getUser).value;
  // "@" offers the team of this comment's own session (UC-80).
  const members = useTeamMembers(comment.value?.session_id);
  const [state, setState] = useState<State>(edit ? { kind: 'editing', of: id } : { kind: 'view' });
  const [error, setError] = useState('');
  // Kept here, not in the reply box: the box is hidden while editing.
  const [replyText, setReplyText] = useState('');
  // Room under the card while a menu is open, so it opens below without being squeezed.
  const [menuOpen, setMenuOpen] = useState(false);
  // Delete asks in the menu itself: "Are you sure?", then deletes (see useConfirmDelete).
  const confirm = useConfirmDelete();

  const go = (next: State) => (setState(next), setError(''));
  /** Runs a change; resolves true once saved, false after showing why it wasn't. */
  const run = (action: () => Promise<unknown>, then: () => void = () => go({ kind: 'view' })) =>
    action().then(
      () => (then(), true),
      (e: Error) => (setError(i18n.t('settings.saveFailed', [e.message])), false),
    );

  useLayoutEffect(report);
  // Each change of the body's size (React Aria's observer).
  useResizeObserver({ ref: BODY, onResize: report });
  useEffect(() => {
    // The menu is drawn outside the card (a portal), so its arrival doesn't resize the body.
    // Floating parts (menus, the emoji picker) don't resize the body: measure when they come, and
    // again once their opening animation has ended.
    const stopFloating = watchFloating(report);
    window.addEventListener('focus', focusFirst);
    return () => {
      stopFloating();
      window.removeEventListener('focus', focusFirst);
    };
  }, []);
  // Esc leaves editing, then closes the card.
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
  const loaded = !comment.loading;
  useEffect(() => {
    if (loaded && document.hasFocus()) focusFirst();
  }, [loaded]);

  const c = comment.value;
  const card = (children: ReactNode) => (
    // Its size follows what it shows (editing, a new answer): Resize draws the change, and
    // everything inside is a Keep, never stretched.
    <Resize
      role="dialog"
      aria-label={i18n.t('card.comment')}
      className="flex flex-col gap-2.5 rounded-2xl border border-default bg-surface px-3.5 pt-2.5 pb-3.5 text-sm shadow-lg"
      style={{ marginBottom: menuOpen ? 96 : 0, borderRadius: 'var(--pp-x-radius-card-frame)' }}
    >
      <Keep className="flex items-center justify-between">
        <h1 className="text-title font-medium">{i18n.t('card.comment')}</h1>
        <IconButton label={i18n.t('card.close')} onPress={() => toPage('close')}>
          <X size={16} />
        </IconButton>
      </Keep>
      <Keep className="flex flex-col gap-2.5">{children}</Keep>
    </Resize>
  );
  const errorLine = (
    <Show when={error} as="p" role="alert" className="text-xs text-danger">
      {error}
    </Show>
  );

  if (!loaded) return null;
  if (comment.error)
    return card(
      <p className="text-xs text-danger">{i18n.t('card.readFailed', [comment.error.message])}</p>,
    );
  if (!c) return card(<p className="text-xs text-muted">{i18n.t('errors.commentGone')}</p>);
  // Sent or waiting for a check: what is in Linear is no longer changed from here.
  const draft = c.status === 'draft';

  const menu = (of: string, edit: boolean) => (
    <Dropdown {...confirm.menu(of, setMenuOpen)}>
      <IconButton label={i18n.t('common.more')}>
        <Ellipsis size={16} />
      </IconButton>
      <Dropdown.Popover placement="bottom end" shouldFlip={false}>
        <Dropdown.Menu
          onAction={(k) => {
            if (k === 'edit') return go({ kind: 'editing', of });
            confirm.press(of, () => {
              setMenuOpen(false);
              void run(
                () => deleteComment(of),
                () => (of === c?.id ? toPage('close') : go({ kind: 'view' })),
              );
            });
          }}
        >
          {edit ? (
            <Dropdown.Item id="edit" textValue={i18n.t('comment.edit')}>
              <Label>{i18n.t('comment.edit')}</Label>
            </Dropdown.Item>
          ) : null}
          <Dropdown.Item
            id="delete"
            textValue={i18n.t('common.delete')}
            variant="danger"
            shouldCloseOnSelect={false}
          >
            <Label>{confirm.label(of)}</Label>
          </Dropdown.Item>
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );

  /** A comment or an answer: picture, name, time and its tools, then its text. */
  const entry = (x: AuthoredComment, answer: boolean) => (
    // Reading and editing fade into each other.
    <Variant
      value={state.kind === 'editing' && state.of === x.id ? 'edit' : 'read'}
      views={{
        // While editing: only the picture beside the field (board: comment-card.editing).
        edit: () => (
          <div className="flex items-start gap-2.5">
            <span className="mt-1">
              <Avatar name={user?.name} url={user?.avatar_url} />
            </span>
            <Editor
              value={x.content.text}
              commentId={x.id}
              members={members}
              onSave={(text, images) => run(() => editComment(x.id, text, images))}
              onCancel={() => go({ kind: 'view' })}
              onViewer={onViewer}
            />
          </div>
        ),
        read: () => (
          <div className="flex flex-col gap-0.5">
            <div className="flex min-h-7 items-center gap-2.5">
              <AuthorPicture agent={x.agent} user={user} />
              <span className="truncate font-medium">{authorName(x.agent, user)}</span>
              <span className="flex-none text-xs text-muted">{ago(x.created_at)}</span>
              <Show when={draft} as="span" className="ml-auto flex flex-none gap-0.5">
                {answer && !x.ai_answer_id && (
                  <IconButton
                    label={i18n.t('comment.split')}
                    onPress={() => run(() => splitAnswer(x.id))}
                  >
                    <Split size={16} />
                  </IconButton>
                )}
                {/* A comment written by an agent isn't edited (board: Wireframing rules). */}
                {menu(x.id, !x.agent)}
              </Show>
              <Show when={c.status === 'unconfirmed'} as="span" className="ml-auto flex flex-none">
                <Sending />
              </Show>
            </div>
            <p className="pl-[38px] break-words whitespace-pre-wrap">{readText(x)}</p>
            {/* After the text, as in the comment field (MAS-240); the comment's screenshot first. */}
            <SavedImages commentId={x.id} screenshot={!answer} onViewer={onViewer} />
          </div>
        ),
      }}
    />
  );

  return card(
    <>
      {/* The comment, then its answers: each comes and goes on its own. */}
      <For each={[c, ...c.answers]} by={(x) => x.id} layout="position">
        {(x) => entry(x, x !== c)}
      </For>
      <Show when={c.status === 'unconfirmed'} as="p" className="text-xs text-muted">
        {i18n.t('list.unconfirmed')}
      </Show>
      <Show when={c.issue?.url} as="p" className="text-xs text-muted">
        {(url) => (
          <>
            {i18n.t('card.sentAs')}{' '}
            <a href={url} target="_blank" rel="noreferrer" className="underline">
              {c.issue?.external_id}
            </a>
          </>
        )}
      </Show>
      {errorLine}
      {/* UC-15: an answer completes the comment, in the same issue. */}
      <Show when={draft && state.kind === 'view'}>
        <Reply
          user={user}
          members={members}
          text={replyText}
          onChange={setReplyText}
          onEscape={() => toPage('close')}
          onViewer={onViewer}
          // The card stays open, the reply field empty and ready for the next one.
          onSave={(text, images) =>
            run(
              () =>
                addComment(
                  {
                    session_id: c.session_id,
                    parent_comment_id: c.id,
                    content: { text },
                    metadata: c.metadata,
                  },
                  undefined,
                  undefined,
                  images,
                ),
              () => (setReplyText(''), setError('')),
            )
          }
        />
      </Show>
    </>,
  );
}
