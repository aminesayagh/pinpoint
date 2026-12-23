import { i18n } from '#i18n';
import { useTeamMembers } from '@/features/board/useMentions';
// A comment opened in place in the side panel's list (board: comment-item, MAS-255). Its page may
// be gone by now: everything shows here, without it. The header (its pin's number, the picture,
// the name, the time, ⋯), the whole text, the screenshot and the pasted images as small squares,
// the answers, then the reply row. A click on the picture closes it. A sent comment is read-only, with
// a link to its issue.
import { IconButton } from '@/components/IconButton';
import { Avatar } from '@/components/Avatar';
import { useConfirmDelete } from '@/components/useConfirmDelete';
import { Check, ChevronUp, Ellipsis, ExternalLink, Split } from 'lucide-react';
import { Dropdown, Label } from '@/components/ui';
import { useState, type ReactNode } from 'react';
import {
  addComment,
  deleteComment,
  getUser,
  editComment,
  splitAnswer,
  type AuthoredComment,
  type Comment,
  type CommentView,
} from '@/lib/db';
import { AuthorPicture, authorName, readText } from '@/features/chat/agents';
import { ago } from '@/lib/time';
import { useLive } from '@/lib/useLive';
import { For, Keep, Show, Variant } from '@/components/Show';
import { Editor, Reply, SavedImages, Sending } from './CommentParts';

/**
 * The ⋯ menu of a comment or an answer, the same on the row and on the open comment: Show on the
 * page (comments only), Edit, Delete. Delete asks in the menu itself: "Are you sure?", then deletes.
 */
export function CommentMenu({
  id,
  onShow,
  onEdit,
  onError,
}: {
  id: string;
  /** Why the delete failed. */
  onError: (message: string) => void;
  /** Unset: an answer, which has no pin of its own. `false`: its page can't show it. */
  onShow?: (() => void) | false;
  /** Unset: no Edit (a comment written by an agent). */
  onEdit?: () => void;
}) {
  const confirm = useConfirmDelete();
  return (
    <Dropdown {...confirm.menu(id)}>
      <IconButton label={i18n.t('common.more')}>
        <Ellipsis size={16} />
      </IconButton>
      <Dropdown.Popover placement="bottom end">
        <Dropdown.Menu
          disabledKeys={onShow === false ? ['show'] : []}
          onAction={(k) => {
            if (k === 'show') return onShow && onShow();
            if (k === 'edit') return onEdit?.();
            confirm.press(id, () =>
              deleteComment(id).catch((e: Error) =>
                onError(i18n.t('common.deleteFailed', [e.message])),
              ),
            );
          }}
        >
          {onShow !== undefined ? (
            <Dropdown.Item id="show" textValue={i18n.t('comment.show')}>
              <Label>{i18n.t('comment.show')}</Label>
            </Dropdown.Item>
          ) : null}
          {onEdit ? (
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
            <Label>{confirm.label(id)}</Label>
          </Dropdown.Item>
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}

/** Its pin's number, or ✓ once sent: the left column of the row and of the open comment. */
export function Lead({ comment: c }: { comment: CommentView }) {
  return c.status === 'sent' ? (
    <Check size={16} aria-label={i18n.t('comment.sent')} className="text-muted" />
  ) : (
    <span className="text-xs font-medium tabular-nums text-muted">#{c.sequence_number}</span>
  );
}

export function CommentItem({
  comment: c,
  startEditing,
  onClose,
  onShow,
  lead,
  check,
}: {
  comment: CommentView;
  /** An AI draft's one action, its check: in place of its menu, and no reply (W16.10). */
  check?: ReactNode;
  /** In place of its number: its checkbox, in the ended session. */
  lead?: ReactNode;
  /** Opened by the row's Edit: the comment is being edited from the start. */
  startEditing?: boolean;
  onClose: () => void;
  onShow: (() => void) | false;
}) {
  const user = useLive(getUser).value;
  // "@" offers the team of this comment's own session (UC-80).
  const members = useTeamMembers(c.session_id);
  // The comment or the answer being edited.
  const [editing, setEditing] = useState<string | undefined>(startEditing ? c.id : undefined);
  const [error, setError] = useState('');
  const [replyText, setReplyText] = useState('');
  // Sent or waiting for a check: what is in Linear is no longer changed from here.
  const draft = c.status === 'draft';
  // An AI draft is read, then validated: nothing else is done to it here.
  const editable = draft && !check;

  /** Runs a change; resolves true once saved, false after showing why it wasn't. */
  const run = (action: () => Promise<unknown>, then: () => void = () => setEditing(undefined)) =>
    action().then(
      () => (then(), setError(''), true),
      (e: Error) => (setError(i18n.t('settings.saveFailed', [e.message])), false),
    );

  /** `tools`: shown always; `edits`: only while it is unsent. */
  const who = (of: AuthoredComment, time: ReactNode, edits: ReactNode, tools?: ReactNode) => (
    <div className="flex min-h-7 items-center gap-2">
      <span className="truncate font-medium">{authorName(of.agent, user)}</span>
      <span className="flex-none text-xs text-muted">{time}</span>
      <span className="ml-auto flex flex-none gap-0.5">
        {tools}
        {check ?? (draft && edits)}
        {c.status === 'unconfirmed' && <Sending />}
      </span>
    </div>
  );

  const editor = (x: Comment) => (
    <Editor
      value={x.content.text}
      commentId={x.id}
      members={members}
      onSave={(text, images) => run(() => editComment(x.id, text, images))}
      onCancel={() => setEditing(undefined)}
    />
  );

  // Something under the comment: its answers, a status, an error, the reply row or its issue.
  const hasBelow =
    c.answers.length > 0 ||
    c.status === 'unconfirmed' ||
    !!error ||
    (editable && !editing) ||
    !!c.issue?.url;

  return (
    <Keep className="flex flex-col gap-0.5">
      {/* The header: its number (or ✓), the picture that closes it, the name, the time, ⋯. */}
      <div className="flex items-center gap-2">
        <span className="grid w-8 flex-none place-items-center">
          {lead ?? <Lead comment={c} />}
        </span>
        <button
          type="button"
          className="flex-none cursor-pointer rounded-full"
          aria-label={i18n.t('comment.close', [c.sequence_number])}
          onClick={onClose}
        >
          <AuthorPicture agent={c.agent} user={user} size={24} />
        </button>
        <div className="min-w-0 flex-1">
          {who(
            c,
            c.issue?.external_id
              ? i18n.t('comment.sentAs', [c.issue.external_id])
              : ago(c.created_at),
            <CommentMenu
              id={c.id}
              onShow={onShow}
              onEdit={c.agent ? undefined : () => setEditing(c.id)}
              onError={setError}
            />,
            // The row's open icon, turned: it closes (a click on the picture closes it too).
            <IconButton label={i18n.t('comment.closeIt')} onPress={onClose}>
              <ChevronUp size={16} />
            </IconButton>,
          )}
        </div>
      </div>
      {/* Its text and media under its name, as an answer's (pl-[72px]: the number's column,
          the picture and their gaps). */}
      <Variant
        value={editing === c.id ? 'edit' : 'read'}
        layout="position"
        pop
        className="pl-[72px]"
        views={{
          edit: () => editor(c),
          read: () => <p className="break-words whitespace-pre-wrap">{readText(c)}</p>,
        }}
      />
      {/* After the text (MAS-240): small squares, the screenshot first, as in the card. */}
      <SavedImages commentId={c.id} screenshot className="pt-1 pl-[72px]" />
      {/* Its answers and the reply row, their pictures under the comment's (pl-10). Left out
          when empty: no gap under the comment. */}
      <Show when={hasBelow} className="mt-2 flex flex-col gap-2.5 pl-10">
        {/* Its answers: picture, name, time and tools, then the text, as in the card. Each comes
            and goes on its own; reading and editing fade into each other. */}
        <For each={c.answers} by={(a) => a.id} layout="position">
          {(a) => (
            <Variant
              value={editing === a.id ? 'edit' : 'read'}
              views={{
                edit: () => (
                  <div className="flex items-start gap-2">
                    <span className="mt-1">
                      <Avatar name={user?.name} url={user?.avatar_url} size={24} />
                    </span>
                    {editor(a)}
                  </div>
                ),
                read: () => (
                  <div className="flex flex-col gap-0.5">
                    <div className="flex items-center gap-2">
                      <AuthorPicture agent={a.agent} user={user} size={24} />
                      <div className="min-w-0 flex-1">
                        {who(
                          a,
                          ago(a.created_at),
                          <>
                            {!a.ai_answer_id && (
                              <IconButton
                                label={i18n.t('comment.split')}
                                onPress={() => run(() => splitAnswer(a.id))}
                              >
                                <Split size={16} />
                              </IconButton>
                            )}
                            <CommentMenu
                              id={a.id}
                              onEdit={a.agent ? undefined : () => setEditing(a.id)}
                              onError={setError}
                            />
                          </>,
                        )}
                      </div>
                    </div>
                    <p className="pl-8 break-words whitespace-pre-wrap">{readText(a)}</p>
                    <SavedImages commentId={a.id} className="pt-1 pl-8" />
                  </div>
                ),
              }}
            />
          )}
        </For>
        <Show when={c.status === 'unconfirmed'} as="p" className="text-xs text-muted">
          {i18n.t('list.unconfirmed')}
        </Show>
        <Show when={error} as="p" role="alert" className="text-xs text-danger">
          {error}
        </Show>
        {/* UC-15: an answer completes the comment, in the same issue. */}
        <Show when={editable && !editing}>
          <Reply
            user={user}
            members={members}
            text={replyText}
            onChange={setReplyText}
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
                () => setReplyText(''),
              )
            }
          />
        </Show>
        <Show when={c.issue?.url}>
          {(url) => (
            <a
              href={url}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-1.5 text-xs hover:underline"
            >
              <ExternalLink size={14} />
              {i18n.t('comment.openIssue')}
            </a>
          )}
        </Show>
      </Show>
    </Keep>
  );
}
