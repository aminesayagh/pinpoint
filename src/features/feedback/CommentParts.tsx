import { i18n } from '#i18n';
import type { Member } from '@/features/board/mentions';
// The pieces of an open comment, shared by the comment card on the page (an extension frame) and
// the comment opened in place in the side panel (comment-item, MAS-255): the editor, the reply
// row, and the media saved with a comment. In a frame, `onViewer` lets the frame take the whole
// window while the full-screen viewer shows; the side panel needs none.
import { Hint } from '@/components/IconButton';
import { MediaViewer } from '@/components/MediaViewer';
import { Avatar } from '@/components/Avatar';
import { Ellipsis, Play } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { CommentField } from './CommentField';
import { PastedImages, useImageInput } from './PastedImages';
import { getMedia, listCommentImages, MEDIA_TYPE, type User } from '@/lib/db';
import { useLive } from '@/lib/useLive';
import { useHold } from '@/lib/panelHold';

/** Editing a comment or an answer, in place: the comment field, with × and ✓. */
export function Editor({
  value,
  commentId,
  screenshot,
  onSave,
  onCancel,
  onViewer,
  members,
}: {
  value: string;
  commentId: string;
  /** A comment, not an answer: its screenshot and video stay in the strip, with no ×. */
  screenshot?: boolean;
  members?: Member[];
  onViewer?: (open: boolean) => void;
  /** `images` unset: they couldn't be read, leave the stored ones as they are. */
  onSave: (text: string, images?: Blob[]) => Promise<unknown>;
  onCancel: () => void;
}) {
  const [text, setText] = useState(value);
  const [saving, setSaving] = useState(false);
  // An edit open in the side panel keeps it open when a comment box opens on the page.
  useHold(true);
  // Its images, to keep, remove or add to (UC-49, UC-105).
  const imgs = useImageInput();
  const { reset } = imgs;
  // Saving waits for them: saved before, the comment would lose them all. Unreadable: the text
  // saves alone, the stored images untouched.
  const [loaded, setLoaded] = useState<'no' | 'yes' | 'failed'>('no');
  // Its screenshot and video, shown as when read and never saved again: only the images are
  // given to onSave. Read with them, so the strip shows at once as it was.
  const [kept, setKept] = useState<{ shot?: Blob; video?: Blob }>({});
  useEffect(() => {
    let live = true;
    const one = (type: (typeof MEDIA_TYPE)[keyof typeof MEDIA_TYPE]) =>
      screenshot ? getMedia(commentId, type).then((m) => m?.file) : undefined;
    void Promise.all([
      listCommentImages(commentId),
      one(MEDIA_TYPE.element_screenshot),
      one(MEDIA_TYPE.video),
    ]).then(
      ([m, shot, video]) => {
        if (!live) return;
        reset(m.map((x) => x.file));
        setKept({ shot, video });
        setLoaded('yes');
      },
      () => live && setLoaded('failed'),
    );
    return () => void (live = false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when editing starts
  }, [commentId]);
  // The screenshot is the first image, unless a recording stands for it (as SavedImages).
  const shots = useMemo(() => (kept.video || !kept.shot ? [] : [kept.shot]), [kept]);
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
      kept={shots}
      after={kept.video && <VideoThumb video={kept.video} poster={kept.shot} onViewer={onViewer} />}
      onViewer={onViewer}
      text={text}
      setText={setText}
      onSubmit={save}
      onEscape={onCancel}
      onCancel={onCancel}
      members={members}
    />
  );
}

/** A field beside the person's picture: the reply row, an answer being edited. */
export function BesideField({ user, children }: { user?: User; children: ReactNode }) {
  return (
    <div className="flex gap-small">
      <span className="flex h-(--pp-x-size-field) flex-none items-center">
        <Avatar name={user?.name} url={user?.avatar_url} />
      </span>
      {children}
    </div>
  );
}

/** The reply row, under the comment: the picture, then the shared field, flat (board: comment-card). */
export function Reply({
  user,
  text,
  onChange,
  onSave,
  onEscape,
  onViewer,
  members,
}: {
  user?: User;
  members?: Member[];
  text: string;
  onChange: (text: string) => void;
  onSave: (text: string, images: Blob[]) => Promise<unknown>;
  /** Esc on an empty reply. */
  onEscape?: () => void;
  onViewer?: (open: boolean) => void;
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
    <BesideField user={user}>
      <CommentField
        variant="new"
        inCard
        placeholder={i18n.t('field.reply')}
        text={text}
        setText={onChange}
        images={imgs}
        onViewer={onViewer}
        members={members}
        onSubmit={save}
        // Esc empties the reply first; on an empty one, what holds it decides.
        onEscape={() => (text ? onChange('') : onEscape?.())}
      />
    </BesideField>
  );
}

/**
 * The media saved with a comment or an answer, after its text: small squares, opened full
 * screen. The comment's own screenshot first (`screenshot`), so the reviewer sees there is one; a recording
 * last, its screenshot as its picture (design: Comment card).
 */
export function SavedImages({
  commentId,
  screenshot,
  onViewer,
}: {
  commentId: string;
  screenshot?: boolean;
  onViewer?: (open: boolean) => void;
}) {
  const media = useLive(
    async () => {
      const shot = screenshot
        ? await getMedia(commentId, MEDIA_TYPE.element_screenshot)
        : undefined;
      // MAS-239: a recorded comment's screenshot is its video's thumbnail.
      const video = screenshot ? await getMedia(commentId, MEDIA_TYPE.video) : undefined;
      const images = await listCommentImages(commentId);
      return { video, shot, images };
    },
    `${commentId}${screenshot ? '+shot' : ''}`,
  ).value;
  // Every reload brings new copies of the same files: keep the first while the media are the
  // same, or each thumbnail would load again and flash. An image replaced, or a screenshot cut
  // again, keeps its id: its size tells it apart.
  // ponytail: a new file of the exact same size shows the old one until the panel reopens.
  const ids = [media?.video, media?.shot, ...(media?.images ?? [])]
    .map((m) => m && `${m.id}:${m.file.size}`)
    .join();
  /* eslint-disable react-hooks/exhaustive-deps -- the same media, the same files; a new copy of
     the recording would start the playing video again */
  const [video, shot, images] = useMemo(
    () => [media?.video?.file, media?.shot?.file, media?.images.map((m) => m.file) ?? []],
    [ids],
  );
  /* eslint-enable react-hooks/exhaustive-deps */
  // The screenshot is the first image, unless a recording stands for it.
  const files = useMemo(() => (video || !shot ? images : [shot, ...images]), [video, shot, images]);
  if (!files.length && !video) return null;
  return (
    // The video last, as one of the strip's squares: it pages with the images.
    <div className="flex pt-tiny">
      <PastedImages
        images={files}
        after={video && <VideoThumb video={video} poster={shot} onViewer={onViewer} />}
        onViewer={onViewer}
      />
    </div>
  );
}

/**
 * MAS-239: a recorded box: the screenshot taken when it was drawn, with a play mark, the size of
 * the images. A click plays the video full screen.
 */
function VideoThumb({
  video,
  poster,
  onViewer,
}: {
  video: Blob;
  poster?: Blob;
  onViewer?: (open: boolean) => void;
}) {
  const url = useMemo(() => URL.createObjectURL(video), [video]);
  const posterUrl = useMemo(() => poster && URL.createObjectURL(poster), [poster]);
  useEffect(
    () => () => {
      URL.revokeObjectURL(url);
      if (posterUrl) URL.revokeObjectURL(posterUrl);
    },
    [url, posterUrl],
  );
  const [open, setOpen] = useState(false);
  return (
    <>
      <Hint plain label={i18n.t('field.play')}>
        <button
          type="button"
          aria-label={i18n.t('field.playFull')}
          className="relative grid size-(--pp-x-size-media) flex-none cursor-zoom-in place-items-center overflow-hidden rounded-small border border-border bg-(--pp-x-color-video)"
          onClick={() => {
            onViewer?.(true); // a frame takes the whole window while it plays
            setOpen(true);
          }}
        >
          {posterUrl && (
            <img src={posterUrl} alt="" className="absolute inset-0 size-full object-cover" />
          )}
          <span className="relative grid size-6 place-items-center rounded-full bg-(--pp-x-color-video-mark) text-(--pp-x-color-video-mark-icon)">
            <Play size={12} fill="currentColor" />
          </span>
        </button>
      </Hint>
      <MediaViewer
        slides={[
          {
            type: 'video',
            sources: [{ src: url, type: 'video/webm' }],
            poster: posterUrl,
            autoPlay: true,
            controls: true,
          },
        ]}
        index={open ? 0 : undefined}
        onClose={() => {
          setOpen(false);
          onViewer?.(false);
        }}
      />
    </>
  );
}

/**
 * In place of a comment's actions while it is in Linear's hands (being sent, or waiting for a
 * check): they come back if it turns out not to be there. Looks like the actions button, disabled.
 */
export function Sending() {
  return (
    <Hint plain label={i18n.t('field.sending')}>
      <span
        role="img"
        aria-label={i18n.t('field.sending')}
        className="grid size-8 flex-none place-items-center text-muted"
      >
        <Ellipsis size={16} />
      </span>
    </Hint>
  );
}
