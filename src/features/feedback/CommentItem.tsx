import { i18n } from '#i18n';
import { highlightMentions, useTeamMembers } from '@/features/board/useMentions';
import { AI } from '@/features/board/mentions';
// The comment card (design: Comment card, #184), the same wherever a comment shows: the Comments
// tab, its Drafts, the ended session, the chat, and the card on the page. Column 1 is the author's
// picture; column 2 the name, the time, the text, the media, the messages and, open, the answers.
// Closed: one line of text, a click anywhere opens it. Open: the whole text, why it matters (an
// agent's), the answers and the reply row; a click on the picture closes it. Its page may be gone
// by now (MAS-255): everything shows here, without it. A sent comment is read-only.
import { Avatar } from '@/components/Avatar';
import { IconButton } from '@/components/IconButton';
import { useConfirmDelete } from '@/components/useConfirmDelete';
import { Ellipsis, ExternalLink } from 'lucide-react';
import { Button, Dropdown, Label, tv } from '@/components/ui';
import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from 'react';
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
import { AgentIcon, AuthorPicture, authorName } from '@/features/chat/agents';
import { ago } from '@/lib/time';
import { useLive } from '@/lib/useLive';
import { For, Keep, Show, Variant } from '@/components/Show';
import { BesideField, Editor, Reply, SavedImages, Sending } from './CommentParts';
import { useImageInput } from './PastedImages';

/**
 * The ⋯ menu of a comment or an answer: Show on the page (comments only), See it in the chat, Edit, Make it its own
 * issue (my answers), Delete. Delete asks in the menu itself: "Are you sure?", then deletes.
 */
export function CommentMenu({
  id,
  onShow,
  onSeeInChat,
  onEdit,
  onSplit,
  onAgain,
  remove = () => deleteComment(id),
  onError,
  onDeleted,
  onOpenChange,
  flip = true,
}: {
  id: string;
  /** Why the delete failed. */
  onError: (message: string) => void;
  /** Unset: no Show on the page (an answer, or the card on the page). `false`: its page can't show it. */
  onShow?: (() => void) | false;
  /** Unset: no See it in the chat (hers, or its message there is gone). */
  onSeeInChat?: () => void;
  /** Unset: no Edit (a comment written by an agent, or found by a client). */
  onEdit?: () => void;
  /** Unset: no "Make it its own issue" (a comment, or an agent's answer). */
  onSplit?: () => void;
  /** The AI's last answer: Ask again, in its place. */
  onAgain?: () => void;
  remove?: () => Promise<unknown>;
  onDeleted?: () => void;
  /** The menu opened or closed (the card on the page makes room under it). */
  onOpenChange?: (open: boolean) => void;
  /** false: always below (the card on the page grows to hold it). */
  flip?: boolean;
}) {
  const confirm = useConfirmDelete();
  return (
    <Dropdown {...confirm.menu(id, onOpenChange)}>
      <IconButton label={i18n.t('common.more')}>
        <Ellipsis size={16} />
      </IconButton>
      <Dropdown.Popover placement="bottom end" shouldFlip={flip}>
        <Dropdown.Menu
          disabledKeys={onShow === false ? ['show'] : []}
          onAction={(k) => {
            if (k === 'show') return onShow && onShow();
            if (k === 'chat') return onSeeInChat?.();
            if (k === 'edit') return onEdit?.();
            if (k === 'split') return onSplit?.();
            if (k === 'again') return onAgain?.();
            confirm.press(id, () => {
              onOpenChange?.(false); // closed from here, the menu doesn't say so itself
              void remove().then(onDeleted, (e: Error) =>
                onError(i18n.t('common.deleteFailed', [e.message])),
              );
            });
          }}
        >
          {onShow !== undefined ? (
            <Dropdown.Item id="show" textValue={i18n.t('comment.show')}>
              <Label>{i18n.t('comment.show')}</Label>
            </Dropdown.Item>
          ) : null}
          {onSeeInChat ? (
            <Dropdown.Item id="chat" textValue={i18n.t('comment.seeInChat')}>
              <Label>{i18n.t('comment.seeInChat')}</Label>
            </Dropdown.Item>
          ) : null}
          {onEdit ? (
            <Dropdown.Item id="edit" textValue={i18n.t('comment.edit')}>
              <Label>{i18n.t('comment.edit')}</Label>
            </Dropdown.Item>
          ) : null}
          {onSplit ? (
            <Dropdown.Item id="split" textValue={i18n.t('comment.split')}>
              <Label>{i18n.t('comment.split')}</Label>
            </Dropdown.Item>
          ) : null}
          {onAgain ? (
            <Dropdown.Item id="again" textValue={i18n.t('comment.askAgain')}>
              <Label>{i18n.t('comment.askAgain')}</Label>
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

/** Column 1, the picture: beside the header row, or beside a field (the reply, an edited answer). */
const pictureClass = tv({
  base: 'flex flex-none items-center',
  variants: { beside: { row: 'h-(--pp-size-button)', field: 'h-(--pp-size-field)' } },
});
/**
 * A text that is read (the comment, why it matters, an answer): it ends under the header's icon,
 * not at the card's edge. Images and fields keep the full width.
 */
const textClass = tv({
  base: 'pr-small break-words whitespace-pre-wrap',
  variants: { muted: { true: 'text-muted' } },
});
/** A message under a comment: information in muted, an error in red. */
const messageClass = tv({
  base: 'pt-tiny pr-small text-xs break-words',
  variants: { error: { true: 'text-danger', false: 'text-muted' } },
});
const closedClass = tv({
  base: 'flex gap-small',
  variants: { opens: { true: 'cursor-pointer', false: '' } },
});
/** The closed card's one line: muted once sent. */
const lineClass = tv({
  base: 'w-full cursor-[inherit] truncate pr-small text-left',
  variants: { sent: { true: 'text-muted', false: '' } },
});

/** Whether a one-line text is cut by its "…", at the width it has now. */
function useCut() {
  const [cut, setCut] = useState(false);
  const ref = useCallback((el: HTMLElement | null) => {
    if (!el) return;
    const seen = new ResizeObserver(() => setCut(el.scrollWidth > el.clientWidth));
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  return { cut, ref };
}

/** A comment, an answer or a chat's message: its picture, then its header and what follows under it. */
export function Entry({
  picture,
  head,
  children,
}: {
  picture: ReactNode;
  head: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex gap-small">
      <span className={pictureClass({ beside: 'row' })}>{picture}</span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        {head}
        {children}
      </div>
    </div>
  );
}

const headClass = tv({
  base: 'flex h-(--pp-size-button) min-w-0 items-center gap-small',
  variants: { pressable: { true: 'cursor-pointer', false: '' } },
});
/** The header row: the name (shortened with "…"), the time, then its actions at the right. */
export function Head({
  name,
  time,
  actions,
  onPress,
}: {
  name: string;
  time?: string;
  actions?: ReactNode;
  /** A click on the row, its actions left out. */
  onPress?: () => void;
}) {
  return (
    <div
      className={headClass({ pressable: !!onPress })}
      onClick={onPress && ((e) => onCard(e) && onPress())}
    >
      {/* Two text sizes sit on one line: their baselines, not their middles. */}
      <span className="flex min-w-0 items-baseline gap-small">
        <span className="truncate font-medium">{name}</span>
        <span className="flex-none text-xs text-muted">{time}</span>
      </span>
      <span className="ml-auto flex flex-none">{actions}</span>
    </div>
  );
}

const Message = ({ error, children }: { error?: boolean; children: ReactNode }) => (
  <p role={error ? 'alert' : undefined} className={messageClass({ error: !!error })}>
    {children}
  </p>
);

/** A click inside the card that isn't on one of its own controls (nor in a menu or viewer). */
export const onCard = (e: MouseEvent) =>
  e.currentTarget.contains(e.target as Node) &&
  !(e.target as Element).closest('button, a, input, label, textarea');

/** What the AI says that isn't an answer to keep: the last row under the comment. */
export interface AiReply {
  /** Unset: nothing asked, or its answers are already rows of their own. */
  state?: 'looking' | 'nothing' | 'failed' | 'elsewhere';
  onAskAgain: () => void;
  onAskInChat: () => void;
  onDelete: () => Promise<unknown>;
}
const AI_SAYS = {
  looking: 'comment.aiLooking',
  nothing: 'comment.aiNothing',
  failed: 'comment.aiFailed',
  elsewhere: 'comment.aiElsewhere',
} as const;

function AiRow({
  id,
  ai,
  state,
  ...menu
}: { ai: AiReply; state: NonNullable<AiReply['state']> } & Pick<
  Parameters<typeof CommentMenu>[0],
  'id' | 'onError' | 'onOpenChange' | 'flip'
>) {
  const act = {
    failed: { label: i18n.t('chat.tryAgain'), do: ai.onAskAgain },
    elsewhere: { label: i18n.t('comment.askInChat'), do: ai.onAskInChat },
    looking: undefined,
    nothing: undefined,
  }[state];
  return (
    <Entry
      picture={<AgentIcon />}
      head={
        <Head
          name={i18n.t('chat.ai')}
          actions={
            (state === 'nothing' || state === 'elsewhere') && (
              <CommentMenu id={`${id}-ai`} onAgain={ai.onAskAgain} remove={ai.onDelete} {...menu} />
            )
          }
        />
      }
    >
      <p role="status" className={textClass({ muted: state === 'looking' })}>
        {i18n.t(AI_SAYS[state])}
      </p>
      {act && (
        <Button size="sm" className="mt-tiny self-start" onPress={act.do}>
          {act.label}
        </Button>
      )}
    </Entry>
  );
}

/** On the page, the conversation scrolls and the reply stays in view under it. */
const talkClass = tv({
  base: 'flex flex-col gap-medium',
  variants: {
    scrolls: {
      // Up to the card's edge, its bar in the card's padding, so nothing moves when it comes. Not while a comment is being
      // edited: the emoji list would be cut.
      true: '-mr-small max-h-80 overflow-y-auto [scrollbar-gutter:stable]',
    },
  },
});

/**
 * Replies started and not sent, by comment: closing a card never loses one.
 * ponytail: in memory, so a reload of the page loses them; sessionStorage if that is ever felt.
 */
const unfinished = new Map<string, { text: string; images: Blob[] }>();

/**
 * Where a comment made in the chat comes from: the client who found it in a story (none: the AI),
 * and the way back to its message there (none: that message is gone).
 */
export interface Origin {
  client?: { name: string; picture?: string };
  onSeeInChat?: () => void;
}

export function CommentItem({
  comment: c,
  open,
  onOpen,
  onClose,
  onShow,
  editing,
  onEdit,
  validate,
  select,
  handle,
  detail,
  error: outsideError,
  onViewer,
  onMenuOpen,
  onEscape,
  onDeleted,
  ai,
  origin,
  scrolls = false,
}: {
  comment: CommentView;
  /**
   * Closed: one line, and a click anywhere opens it (`onOpen`), when there is more to see or a
   * reply to write. A card that already shows everything doesn't open.
   */
  open: boolean;
  onOpen?: () => void;
  /**
   * Open: a click on its top line (picture, name, time, the space beside them) closes it, but
   * never while something is being written in it. Unset: it stays open.
   */
  onClose?: () => void;
  /** Show on the page, in the comment's menu. `false`: its page can't show it. */
  onShow?: (() => void) | false;
  /** The comment or the answer being edited, and the change of it (`undefined`: none). */
  editing?: string;
  onEdit: (id?: string) => void;
  /** An AI draft's one action, its ✓ (its checkbox in the ended session): no menu, no reply. */
  validate?: ReactNode;
  /** The ended session: its checkbox, after ⋯. */
  select?: ReactNode;
  /** Closed and hovered: the reorder handle, in place of the picture. */
  handle?: ReactNode;
  /** Closed: a line under it (the page, when the list isn't grouped by page). */
  detail?: string;
  /** An error its holder had (validating it). */
  error?: string;
  /** In a frame: the full-screen viewer opened or closed. */
  onViewer?: (open: boolean) => void;
  /** A menu opened or closed (the card on the page makes room under it). */
  onMenuOpen?: (open: boolean) => void;
  /** Esc on the empty reply. */
  onEscape?: () => void;
  /** The comment itself was deleted. */
  onDeleted?: () => void;
  /** She can ask the AI here, and it answers under her comment. */
  ai?: AiReply;
  /** Waits for the database: only the stories give it. */
  origin?: Origin;
  /** The card on the page: a long conversation scrolls above the reply. */
  scrolls?: boolean;
}) {
  const user = useLive(getUser).value;
  // "@" offers the team of this comment's own session (UC-80).
  const members = useTeamMembers(c.session_id);
  const [ownError, setError] = useState('');
  const [replyText, setReplyText] = useState(() => unfinished.get(c.id)?.text ?? '');
  const replyImages = useImageInput(unfinished.get(c.id)?.images);
  const { images } = replyImages;
  useEffect(() => {
    if (replyText || images.length) unfinished.set(c.id, { text: replyText, images });
    else unfinished.delete(c.id);
  }, [c.id, replyText, images]);
  const { cut, ref: lineRef } = useCut();
  const error = ownError || outsideError;
  // Sent or waiting for a check: what is in Linear is no longer changed from here.
  const draft = c.status === 'draft';
  // An AI draft is read, then validated: nothing else is done to it here.
  const editable = draft && !validate;
  const flip = !onMenuOpen;
  /** A text as it is read, with "@AI" in blue where she can ask it. */
  const said = (text: string) => (ai ? highlightMentions(text, [AI, ...members]) : text);
  // A new answer comes into view; opened, the conversation starts at her comment.
  const talk = useRef<HTMLDivElement>(null);
  const count = c.answers.length + (ai?.state ? 1 : 0);
  const seen = useRef(count);
  useLayoutEffect(() => {
    if (count > seen.current) talk.current?.scrollTo({ top: talk.current.scrollHeight });
    seen.current = count;
  }, [count]);

  /** Runs a change; resolves true once saved, false after showing why it wasn't. */
  const run = (action: () => Promise<unknown>, then: () => void = () => onEdit(undefined)) =>
    action().then(
      () => (then(), setError(''), true),
      (e: Error) => (setError(i18n.t('settings.saveFailed', [e.message])), false),
    );

  // A client's whole name, as in the chat: "Nurse on night shift".
  const client = origin?.client;
  const name = client?.name ?? authorName(c.agent, user);
  const face = client ? (
    <Avatar name={client.name} url={client.picture} />
  ) : (
    <AuthorPicture agent={c.agent} user={user} />
  );
  const time = c.issue?.external_id
    ? i18n.t('comment.sentAs', [c.issue.external_id])
    : ago(c.created_at);
  const issueUrl = c.issue?.url;
  const actions = issueUrl ? (
    <IconButton
      label={i18n.t('comment.openIssue')}
      onPress={() => void window.open(issueUrl, '_blank', 'noreferrer')}
    >
      <ExternalLink size={16} />
    </IconButton>
  ) : c.status === 'unconfirmed' ? (
    <Sending />
  ) : (
    (validate ??
    (draft && (
      <>
        {/* No ⋯ on the comment being edited: × and ✓ are in its field. */}
        {editing !== c.id && (
          <CommentMenu
            id={c.id}
            onShow={onShow}
            onSeeInChat={origin?.onSeeInChat}
            // A comment she didn't write isn't edited (board: Wireframing rules).
            onEdit={c.agent || client ? undefined : () => onEdit(c.id)}
            onError={setError}
            onDeleted={onDeleted}
            onOpenChange={onMenuOpen}
            flip={flip}
          />
        )}
        {select}
      </>
    )))
  );

  const messages = (
    <>
      <Show when={c.status === 'unconfirmed'}>
        <Message>{i18n.t('list.unconfirmed')}</Message>
      </Show>
      <Show when={error}>{(e) => <Message error>{e}</Message>}</Show>
    </>
  );

  const editor = (x: Comment) => (
    <Editor
      value={x.content.text}
      commentId={x.id}
      screenshot={!x.parent_comment_id}
      members={members}
      onViewer={onViewer}
      onSave={(text, images) => run(() => editComment(x.id, text, images))}
      onCancel={() => onEdit(undefined)}
    />
  );

  if (!open) {
    const line = c.content.text.split('\n')[0] ?? '';
    const opens =
      editable ||
      cut ||
      line !== c.content.text.trimEnd() ||
      !!c.content.why_it_matters ||
      c.answers.length > 0;
    return (
      <div
        className={closedClass({ opens })}
        data-whole={!opens || undefined}
        onClick={(e) => opens && onCard(e) && onOpen?.()}
      >
        <span className={pictureClass({ beside: 'row' })}>
          {/* Hovered, a draft's picture makes way for the handle that reorders it. */}
          <span
            className={
              handle ? 'flex group-hover/row:hidden group-focus-visible/row:hidden' : 'flex'
            }
          >
            {face}
          </span>
          {handle}
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <Head name={name} time={time} actions={actions} />
          {/* The keyboard's way in; the mouse opens it anywhere on the card. */}
          {opens ? (
            <button
              ref={lineRef}
              type="button"
              aria-label={i18n.t('list.open', [line])}
              className={lineClass({ sent: c.status === 'sent' })}
              onClick={onOpen}
            >
              {line}
            </button>
          ) : (
            <p ref={lineRef} className={lineClass({ sent: c.status === 'sent' })}>
              {line}
            </p>
          )}
          <SavedImages commentId={c.id} screenshot onViewer={onViewer} />
          {messages}
          <Show when={detail}>{(d) => <Message>{d}</Message>}</Show>
        </div>
      </div>
    );
  }

  // Closing would lose what is being written: it waits.
  const writing = !!editing || !!replyText.trim() || replyImages.images.length > 0;
  const close = writing ? undefined : onClose;
  // The keyboard's way out; the mouse closes it anywhere on the top line.
  const picture = close ? (
    // Over the picture, not around it: its initials aren't the button's name.
    <span className="relative flex">
      {face}
      <button
        type="button"
        className="absolute inset-0 cursor-pointer rounded-full"
        aria-label={i18n.t('comment.closeIt')}
        onClick={close}
      />
    </span>
  ) : (
    face
  );

  // What the card ends with: its bottom space depends on it (FeedbackList's card).
  const endsWithField =
    (editable && !editing) ||
    (!!editing && editing === (c.answers.at(-1)?.id ?? (error ? undefined : c.id)));

  return (
    <Keep className="flex flex-col gap-medium" data-ends={endsWithField ? 'field' : undefined}>
      <div ref={talk} className={talkClass({ scrolls: scrolls && !editing })}>
        <Entry
          picture={picture}
          head={<Head name={name} time={time} actions={actions} onPress={close} />}
        >
          {/* Reading and editing fade into each other. */}
          <Variant
            value={editing === c.id ? 'edit' : 'read'}
            layout="position"
            pop
            views={{
              edit: () => editor(c),
              read: () => (
                // 2 px under the text, as between the header and the text (design: Words).
                <div className="flex flex-col gap-0.5">
                  <p className={textClass()}>{said(c.content.text)}</p>
                  <Show
                    when={c.content.why_it_matters}
                    as="p"
                    className={textClass({ muted: true })}
                  >
                    {(why) => why}
                  </Show>
                  {/* After the text (MAS-240): the screenshot first; a recording last, its screenshot as its picture. */}
                  <SavedImages commentId={c.id} screenshot onViewer={onViewer} />
                </div>
              ),
            }}
          />
          {messages}
        </Entry>
        {/* Its answers: each comes and goes on its own; reading and editing fade into each other. */}
        <For each={c.answers} by={(a) => a.id} layout="position">
          {(a) => (
            <Variant
              value={editing === a.id ? 'edit' : 'read'}
              views={{
                edit: () => <BesideField user={user}>{editor(a)}</BesideField>,
                read: () => (
                  <Entry
                    picture={a.ai_answer_id ? <AgentIcon /> : <AuthorPicture user={user} />}
                    head={
                      <Head
                        // Whichever agent answered: she asked "AI".
                        name={a.ai_answer_id ? i18n.t('chat.ai') : authorName(undefined, user)}
                        time={ago(a.created_at)}
                        actions={c.status === 'unconfirmed' ? <Sending /> : draft && answerMenu(a)}
                      />
                    }
                  >
                    <p className={textClass()}>{said(a.content.text)}</p>
                    <SavedImages commentId={a.id} onViewer={onViewer} />
                  </Entry>
                ),
              }}
            />
          )}
        </For>
        <Show when={ai?.state}>
          {(state) => (
            <AiRow
              id={c.id}
              ai={ai!}
              state={state}
              onError={setError}
              onOpenChange={onMenuOpen}
              flip={flip}
            />
          )}
        </Show>
      </div>
      {/* UC-15: an answer completes the comment, in the same issue. */}
      <Show when={editable && !editing}>
        <Reply
          user={user}
          members={members}
          ai={!!ai}
          text={replyText}
          onChange={setReplyText}
          images={replyImages}
          onEscape={onEscape}
          onViewer={onViewer}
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
              () => {
                unfinished.delete(c.id); // here too: the card may have closed since
                setReplyText('');
              },
            )
          }
        />
      </Show>
    </Keep>
  );

  /** An answer's ⋯: mine, Edit, Make it its own issue, Delete; the AI's, Ask again and Delete. */
  function answerMenu(a: AuthoredComment) {
    const mine = !a.agent && !a.ai_answer_id;
    // Ask again: only while nobody replied to it.
    const last = a === c.answers.at(-1) && !ai?.state;
    return (
      <CommentMenu
        id={a.id}
        onEdit={mine ? () => onEdit(a.id) : undefined}
        onSplit={mine ? () => void run(() => splitAnswer(a.id)) : undefined}
        onAgain={!mine && last ? ai?.onAskAgain : undefined}
        onError={setError}
        onOpenChange={onMenuOpen}
        flip={flip}
      />
    );
  }
}
