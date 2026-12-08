// The comment card, opened from a pin on the reviewed page (MAS-202: UC-75 open, UC-81 time,
// UC-32 edit, UC-33 delete; MAS-203: UC-15 answer, UC-76 make an answer its own issue), drawn as
// comment-card on the board (MAS-222): a header, then each comment and answer with the person's
// picture, name and time, then the reply row. An extension frame: it reads and writes the comment
// itself, and the side panel follows through the database's change notification. It tells the page
// script (pins.ts) its height and when to close.
import { toPage } from '@/lib/framePort';
import { Hint, IconButton } from '@/components/IconButton';
import { Ellipsis, Play, Split, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { Dropdown, Label } from '@heroui/react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Avatar } from '@/components/Avatar';
import {
  appear,
  CommentField,
  frameHeight,
  viewerFrame,
  watchFloating,
} from '@/features/feedback/CommentField';
import { PastedImages, useImageInput } from '@/features/feedback/PastedImages';
import {
  addComment,
  deleteComment,
  getComment,
  getUser,
  getMedia,
  listCommentImages,
  MEDIA_TYPE,
  setCommentImages,
  splitAnswer,
  updateComment,
  type Comment,
  type User,
} from '@/lib/db';
import { ago } from '@/lib/time';
import { useLive } from '@/lib/useLive';

const PAD = 28; // the body's bottom padding, kept under a menu that floats past the card
const onViewer = viewerFrame;
const report = () => toPage({ size: frameHeight(PAD) });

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
  const [state, setState] = useState<State>(edit ? { kind: 'editing', of: id } : { kind: 'view' });
  const [error, setError] = useState('');
  // Kept here, not in the reply box: the box is hidden while editing.
  const [replyText, setReplyText] = useState('');
  // Room under the card while a menu is open, so it opens below without being squeezed.
  const [menuOpen, setMenuOpen] = useState(false);
  // Delete asks in the menu itself: "Are you sure?", then deletes; closing the menu cancels.
  // A second press within half a second is the same double-click, not a confirmation.
  const [sure, setSure] = useState<{ id: string; at: number }>();

  const go = (next: State) => (setState(next), setError(''));
  /** Runs a change; resolves true once saved, false after showing why it wasn't. */
  const run = (action: () => Promise<unknown>, then: () => void = () => go({ kind: 'view' })) =>
    action().then(
      () => (then(), true),
      (e: Error) => (setError(`Could not save: ${e.message}`), false),
    );

  useLayoutEffect(report);
  useEffect(() => {
    const resize = new ResizeObserver(report);
    resize.observe(document.body);
    // The menu is drawn outside the card (a portal), so its arrival doesn't resize the body.
    // Floating parts (menus, the emoji picker) don't resize the body: measure when they come, and
    // again once their opening animation has ended.
    const stopFloating = watchFloating(report);
    window.addEventListener('focus', focusFirst);
    return () => {
      resize.disconnect();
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
  const loaded = comment.value !== undefined || !!comment.error;
  useEffect(() => {
    if (loaded && document.hasFocus()) focusFirst();
  }, [loaded]);

  const c = comment.value;
  const card = (children: ReactNode) => (
    <motion.div
      layout
      transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
      role="dialog"
      aria-label="Comment"
      className="flex flex-col gap-2.5 rounded-2xl border border-default bg-surface px-3.5 pt-2.5 pb-3.5 text-sm shadow-lg"
      style={{ marginBottom: menuOpen ? 96 : 0, borderRadius: 16 }}
    >
      <div className="flex items-center justify-between">
        <h1 className="text-[15px] font-medium">Comment</h1>
        <IconButton label="Close" onPress={() => toPage('close')}>
          <X size={16} />
        </IconButton>
      </div>
      <div className="flex flex-col gap-2.5">{children}</div>
    </motion.div>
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

  const menu = (of: string) => (
    <Dropdown onOpenChange={(open) => (setMenuOpen(open), open || setSure(undefined))}>
      <IconButton label="More actions">
        <Ellipsis size={16} />
      </IconButton>
      <Dropdown.Popover placement="bottom end" shouldFlip={false}>
        <Dropdown.Menu
          onAction={(k) => {
            if (k === 'edit') return go({ kind: 'editing', of });
            if (sure?.id !== of) return setSure({ id: of, at: Date.now() });
            if (Date.now() - sure.at < 500) return;
            void run(
              () => deleteComment(of),
              () => (of === c?.id ? toPage('close') : go({ kind: 'view' })),
            );
          }}
        >
          <Dropdown.Item id="edit" textValue="Edit">
            <Label>Edit</Label>
          </Dropdown.Item>
          <Dropdown.Item
            id="delete"
            textValue="Delete"
            variant="danger"
            shouldCloseOnSelect={sure?.id === of}
          >
            <Label>{sure?.id === of ? 'Are you sure?' : 'Delete'}</Label>
          </Dropdown.Item>
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );

  /** A comment or an answer: picture, name, time and its tools, then its text. */
  const entry = (x: Comment, answer: boolean) =>
    state.kind === 'editing' && state.of === x.id ? (
      // While editing: only the picture beside the field (board: comment-card.editing).
      <motion.div key={x.id} layout="position" className="flex items-start gap-2.5" {...appear}>
        <span className="mt-1">
          <Avatar name={user?.name} url={user?.avatar_url} />
        </span>
        <Editor
          value={x.content.text}
          commentId={x.id}
          onSave={(text, images) =>
            run(async () => {
              await updateComment(x.id, { content: { text } });
              if (images) await setCommentImages(x.id, images);
            })
          }
          onCancel={() => go({ kind: 'view' })}
        />
      </motion.div>
    ) : (
      <motion.div key={x.id} layout="position" className="flex flex-col gap-0.5" {...appear}>
        <div className="flex min-h-7 items-center gap-2.5">
          <Avatar name={user?.name} url={user?.avatar_url} />
          <span className="truncate font-medium">{user?.name ?? 'You'}</span>
          <span className="flex-none text-xs text-muted">{ago(x.created_at)}</span>
          {draft && (
            <span className="ml-auto flex flex-none gap-0.5">
              {answer && (
                <IconButton
                  label="Make it its own issue"
                  onPress={() => run(() => splitAnswer(x.id))}
                >
                  <Split size={16} />
                </IconButton>
              )}
              {menu(x.id)}
            </span>
          )}
        </div>
        <p className="pl-[38px] break-words whitespace-pre-wrap">{x.content.text}</p>
        {/* After the text, as in the comment field (MAS-240); the comment's screenshot first. */}
        <SavedImages commentId={x.id} screenshot={!answer} />
      </motion.div>
    );

  return card(
    <>
      <AnimatePresence initial={false} mode="popLayout">
        {entry(c, false)}
        {c.answers.map((a) => entry(a, true))}
      </AnimatePresence>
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
      )}
    </>,
  );
}

/** Editing a comment or an answer, in place: the comment field, with × and ✓. */
function Editor({
  value,
  commentId,
  onSave,
  onCancel,
}: {
  value: string;
  commentId: string;
  /** `images` unset: they couldn't be read, leave the stored ones as they are. */
  onSave: (text: string, images?: Blob[]) => Promise<unknown>;
  onCancel: () => void;
}) {
  const [text, setText] = useState(value);
  const [saving, setSaving] = useState(false);
  // Its images, to keep, remove or add to (UC-49, UC-105).
  const imgs = useImageInput();
  const { reset } = imgs;
  // Saving waits for them: saved before, the comment would lose them all. Unreadable: the text
  // saves alone, the stored images untouched.
  const [loaded, setLoaded] = useState<'no' | 'yes' | 'failed'>('no');
  useEffect(() => {
    let live = true;
    void listCommentImages(commentId).then(
      (m) => live && (reset(m.map((x) => x.file)), setLoaded('yes')),
      () => live && setLoaded('failed'),
    );
    return () => void (live = false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when editing starts
  }, [commentId]);
  const save = () => {
    if (!text.trim() || saving || loaded === 'no') return; // once: a second Enter saves nothing twice
    setSaving(true);
    void onSave(text.trim(), loaded === 'yes' ? imgs.images : undefined).finally(() =>
      setSaving(false),
    );
  };
  return (
    <CommentField
      variant="edit"
      inCard
      images={imgs}
      onViewer={onViewer}
      text={text}
      setText={setText}
      onSubmit={save}
      onEscape={onCancel}
      onCancel={onCancel}
    />
  );
}

/** The reply row, under the comment: the picture, then the shared field, flat (board: comment-card). */
function Reply({
  user,
  text,
  onChange,
  onSave,
}: {
  user?: User;
  text: string;
  onChange: (text: string) => void;
  onSave: (text: string, images: Blob[]) => Promise<unknown>;
}) {
  const imgs = useImageInput();
  const [saving, setSaving] = useState(false);
  const save = () => {
    if (!text.trim() || saving) return;
    setSaving(true);
    void onSave(text.trim(), imgs.images)
      // Only once saved: a failed reply keeps its images, as it keeps its text.
      .then((saved) => saved && imgs.clear())
      .finally(() => setSaving(false));
  };
  return (
    <div className="mt-1 flex items-start gap-2.5">
      <span className="mt-1">
        <Avatar name={user?.name} url={user?.avatar_url} />
      </span>
      <CommentField
        variant="new"
        inCard
        placeholder="Reply"
        text={text}
        setText={onChange}
        images={imgs}
        onViewer={onViewer}
        onSubmit={save}
        // Esc empties the reply first; on an empty one, the card's Esc closes the card.
        onEscape={() => (text ? onChange('') : toPage('close'))}
      />
    </div>
  );
}

/**
 * The media saved with a comment or an answer, after its text: shown, opened full screen. The
 * comment's own screenshot first (`screenshot`), so the reviewer sees there is one.
 */
function SavedImages({ commentId, screenshot }: { commentId: string; screenshot?: boolean }) {
  const media = useLive(
    async () => {
      const shot = screenshot
        ? await getMedia(commentId, MEDIA_TYPE.element_screenshot)
        : undefined;
      // MAS-239: a recorded comment's screenshot is its video's thumbnail.
      const video = screenshot ? await getMedia(commentId, MEDIA_TYPE.video) : undefined;
      const images = await listCommentImages(commentId);
      return { video, shot, images: [video ? undefined : shot, ...images].filter((m) => !!m) };
    },
    `${commentId}${screenshot ? '+shot' : ''}`,
  ).value;
  // Every reload brings new copies of the same files: keep the first while the media are the
  // same, or each thumbnail would load again and flash.
  const ids = [media?.video, media?.shot, ...(media?.images ?? [])].map((m) => m?.id).join();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the same media, the same files
  const files = useMemo(() => media?.images.map((m) => m.file) ?? [], [ids]);
  // The same for the recording: a new copy would start the playing video again.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the same video, the same files
  const [video, poster] = useMemo(() => [media?.video?.file, media?.shot?.file], [ids]);
  if (!files.length && !video) return null;
  return (
    <div className="flex gap-1.5 pt-1 pl-[38px]">
      {video && <VideoThumb video={video} poster={poster} />}
      {!!files.length && <PastedImages images={files} onViewer={onViewer} />}
    </div>
  );
}

/**
 * MAS-239: a recorded box, the size of the images: the screenshot taken when it was drawn, with a
 * play mark. A click plays the video full screen, as an image opens.
 */
function VideoThumb({ video, poster }: { video: Blob; poster?: Blob }) {
  const url = useMemo(() => URL.createObjectURL(video), [video]);
  const posterUrl = useMemo(() => poster && URL.createObjectURL(poster), [poster]);
  useEffect(
    () => () => {
      URL.revokeObjectURL(url);
      if (posterUrl) URL.revokeObjectURL(posterUrl);
    },
    [url, posterUrl],
  );
  const viewer = useRef<HTMLDialogElement>(null);
  const [playing, setPlaying] = useState(false);
  return (
    <>
      <Hint plain label="Play the recording">
        <button
          type="button"
          aria-label="Play the recording full screen"
          className="relative grid size-12 flex-none cursor-zoom-in place-items-center overflow-hidden rounded-lg border border-default bg-black"
          onClick={() => {
            onViewer(true);
            setPlaying(true);
            viewer.current?.showModal();
          }}
        >
          {posterUrl && (
            <img src={posterUrl} alt="" className="absolute inset-0 size-full object-cover" />
          )}
          <span className="relative grid size-6 place-items-center rounded-full bg-black/60 text-white">
            <Play size={12} fill="currentColor" />
          </span>
        </button>
      </Hint>
      <dialog
        ref={viewer}
        className="m-0 h-dvh max-h-none w-dvw max-w-none items-center justify-center bg-transparent p-3 open:flex backdrop:bg-black/90"
        onClose={() => {
          setPlaying(false);
          onViewer(false);
        }}
        onClick={(e) => e.target === e.currentTarget && viewer.current?.close()}
        onKeyDown={(e) => {
          // Esc closes the player only, not the card.
          if (e.key === 'Escape') e.nativeEvent.stopImmediatePropagation();
        }}
      >
        {playing && (
          <video
            src={url}
            controls
            autoPlay
            className="max-h-full max-w-full rounded-lg bg-black shadow-2xl"
          />
        )}
      </dialog>
    </>
  );
}
