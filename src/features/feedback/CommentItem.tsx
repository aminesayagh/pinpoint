// A comment opened in place in the side panel's list (board: comment-item, MAS-255). Its page may
// be gone by now: everything shows here, without it. The header (its pin's number, the picture,
// the name, the time, ⋯), the whole text, the screenshot and the pasted images as small squares,
// the answers, then the reply row. A click on the picture closes it. A sent comment is read-only, with
// a link to its issue.
import { IconButton } from '@/components/IconButton';
import { Avatar } from '@/components/Avatar';
import { useConfirmDelete } from '@/components/useConfirmDelete';
import { Check, ChevronUp, Ellipsis, ExternalLink, Split } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { Dropdown, Label } from '@heroui/react';
import { useState, type ReactNode } from 'react';
import {
  addComment,
  deleteComment,
  getUser,
  setCommentImages,
  splitAnswer,
  updateComment,
  type Comment,
  type CommentView,
} from '@/lib/db';
import { ago } from '@/lib/time';
import { useLive } from '@/lib/useLive';
import { appear } from './CommentField';
import { Editor, Reply, SavedImages } from './CommentParts';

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
  onEdit: () => void;
}) {
  const confirm = useConfirmDelete();
  return (
    <Dropdown {...confirm.menu(id)}>
      <IconButton label="More actions">
        <Ellipsis size={16} />
      </IconButton>
      <Dropdown.Popover placement="bottom end">
        <Dropdown.Menu
          disabledKeys={onShow === false ? ['show'] : []}
          onAction={(k) => {
            if (k === 'show') return onShow && onShow();
            if (k === 'edit') return onEdit();
            confirm.press(id, () =>
              deleteComment(id).catch((e: Error) => onError(`Could not delete: ${e.message}`)),
            );
          }}
        >
          {onShow !== undefined ? (
            <Dropdown.Item id="show" textValue="Show on the page">
              <Label>Show on the page</Label>
            </Dropdown.Item>
          ) : null}
          <Dropdown.Item id="edit" textValue="Edit">
            <Label>Edit</Label>
          </Dropdown.Item>
          <Dropdown.Item
            id="delete"
            textValue="Delete"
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
  return c.issue_id ? (
    <Check size={16} aria-label="Sent" className="text-muted" />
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
}: {
  comment: CommentView;
  /** In place of its number: its checkbox, in the ended session. */
  lead?: ReactNode;
  /** Opened by the row's Edit: the comment is being edited from the start. */
  startEditing?: boolean;
  onClose: () => void;
  onShow: (() => void) | false;
}) {
  const user = useLive(getUser).value;
  // The comment or the answer being edited.
  const [editing, setEditing] = useState<string | undefined>(startEditing ? c.id : undefined);
  const [error, setError] = useState('');
  const [replyText, setReplyText] = useState('');
  // Sent or waiting for a check: what is in Linear is no longer changed from here.
  const draft = c.status === 'draft';

  /** Runs a change; resolves true once saved, false after showing why it wasn't. */
  const run = (action: () => Promise<unknown>, then: () => void = () => setEditing(undefined)) =>
    action().then(
      () => (then(), setError(''), true),
      (e: Error) => (setError(`Could not save: ${e.message}`), false),
    );

  /** `tools`: shown always; `edits`: only while it is unsent. */
  const who = (time: ReactNode, edits: ReactNode, tools?: ReactNode) => (
    <div className="flex min-h-7 items-center gap-2">
      <span className="truncate font-medium">{user?.name ?? 'You'}</span>
      <span className="flex-none text-xs text-muted">{time}</span>
      <span className="ml-auto flex flex-none gap-0.5">
        {tools}
        {draft && edits}
      </span>
    </div>
  );

  const editor = (x: Comment) => (
    <Editor
      value={x.content.text}
      commentId={x.id}
      onSave={(text, images) =>
        run(async () => {
          await updateComment(x.id, { content: { text } });
          if (images) await setCommentImages(x.id, images);
        })
      }
      onCancel={() => setEditing(undefined)}
    />
  );

  return (
    <motion.div layout="position" className="flex flex-col gap-0.5" {...appear}>
      {/* The header: its number (or ✓), the picture that closes it, the name, the time, ⋯. */}
      <div className="flex items-center gap-2">
        <span className="grid w-8 flex-none place-items-center">
          {lead ?? <Lead comment={c} />}
        </span>
        <button
          type="button"
          className="flex-none cursor-pointer rounded-full"
          aria-label={`Close comment ${c.sequence_number}`}
          onClick={onClose}
        >
          <Avatar name={user?.name} url={user?.avatar_url} size={24} />
        </button>
        <div className="min-w-0 flex-1">
          {who(
            c.issue?.external_id ? `Sent · ${c.issue.external_id}` : ago(c.created_at),
            <CommentMenu
              id={c.id}
              onShow={onShow}
              onEdit={() => setEditing(c.id)}
              onError={setError}
            />,
            // The row's open icon, turned: it closes (a click on the picture closes it too).
            <IconButton label="Close the comment" onPress={onClose}>
              <ChevronUp size={16} />
            </IconButton>,
          )}
        </div>
      </div>
      {/* Its text and media under its name, as an answer's (pl-[72px]: the number's column,
          the picture and their gaps). */}
      <AnimatePresence initial={false} mode="popLayout">
        {editing === c.id ? (
          <motion.div key="editing" layout="position" className="pl-[72px]" {...appear}>
            {editor(c)}
          </motion.div>
        ) : (
          <motion.p
            key="text"
            layout="position"
            className="pl-[72px] break-words whitespace-pre-wrap"
            {...appear}
          >
            {c.content.text}
          </motion.p>
        )}
      </AnimatePresence>
      {/* After the text (MAS-240): small squares, the screenshot first, as in the card. */}
      <SavedImages commentId={c.id} screenshot className="pt-1 pl-[72px]" />
      {/* Its answers and the reply row, their pictures under the comment's (pl-10). Left out
          when empty: no gap under the comment. */}
      {(c.answers.length > 0 ||
        c.status === 'unconfirmed' ||
        error ||
        (draft && !editing) ||
        c.issue?.url) && (
        <div className="mt-2 flex flex-col gap-2.5 pl-10">
          {/* Its answers: picture, name, time and tools, then the text, as in the card. */}
          <AnimatePresence initial={false} mode="popLayout">
            {c.answers.map((a) =>
              editing === a.id ? (
                <motion.div
                  key={a.id}
                  layout="position"
                  className="flex items-start gap-2"
                  {...appear}
                >
                  <span className="mt-1">
                    <Avatar name={user?.name} url={user?.avatar_url} size={24} />
                  </span>
                  {editor(a)}
                </motion.div>
              ) : (
                <motion.div
                  key={a.id}
                  layout="position"
                  className="flex flex-col gap-0.5"
                  {...appear}
                >
                  <div className="flex items-center gap-2">
                    <Avatar name={user?.name} url={user?.avatar_url} size={24} />
                    <div className="min-w-0 flex-1">
                      {who(
                        ago(a.created_at),
                        <>
                          <IconButton
                            label="Make it its own issue"
                            onPress={() => run(() => splitAnswer(a.id))}
                          >
                            <Split size={16} />
                          </IconButton>
                          <CommentMenu
                            id={a.id}
                            onEdit={() => setEditing(a.id)}
                            onError={setError}
                          />
                        </>,
                      )}
                    </div>
                  </div>
                  <p className="pl-8 break-words whitespace-pre-wrap">{a.content.text}</p>
                  <SavedImages commentId={a.id} className="pt-1 pl-8" />
                </motion.div>
              ),
            )}
          </AnimatePresence>
          {c.status === 'unconfirmed' && (
            <p className="text-xs text-muted">Not confirmed: the issue may exist in Linear.</p>
          )}
          {error && (
            <p role="alert" className="text-xs text-danger">
              {error}
            </p>
          )}
          {/* UC-15: an answer completes the comment, in the same issue. */}
          {draft && !editing && (
            <Reply
              user={user}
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
          )}
          {c.issue?.url && (
            <a
              href={c.issue.url}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-1.5 text-xs hover:underline"
            >
              <ExternalLink size={14} />
              Open the issue
            </a>
          )}
        </div>
      )}
    </motion.div>
  );
}
