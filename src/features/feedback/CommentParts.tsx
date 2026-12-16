import { i18n } from '#i18n';
import type { Member } from '@/features/linear/mentions';
// The pieces of an open comment, shared by the comment card on the page (an extension frame) and
// the comment opened in place in the side panel (comment-item, MAS-255): the editor, the reply
// row, and the media saved with a comment. In a frame, `onViewer` lets the frame take the whole
// window while the full-screen viewer shows; the side panel needs none.
import { Hint } from '@/components/IconButton';
import { MediaViewer } from '@/components/MediaViewer';
import { Avatar } from '@/components/Avatar';
import { Ellipsis, Play } from 'lucide-react';
import { cn } from '@heroui/react';
import { Show } from '@/components/Show';
import { useEffect, useMemo, useState } from 'react';
import { CommentField } from './CommentField';
import { PastedImages, useImageInput } from './PastedImages';
import { getMedia, listCommentImages, MEDIA_TYPE, type User } from '@/lib/db';
import { useLive } from '@/lib/useLive';
import { useBusyMark } from '@/lib/busyMark';

/** Editing a comment or an answer, in place: the comment field, with × and ✓. */
export function Editor({
  value,
  commentId,
  onSave,
  onCancel,
  onViewer,
  members,
  where,
}: {
  value: string;
  commentId: string;
  /** Where it is edited: its unsaved changes hold the session there (MAS-263). */
  where: 'card' | 'panel';
  members?: Member[];
  onViewer?: (open: boolean) => void;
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
  // The stored images, to tell an image added or removed from none touched.
  const [stored, setStored] = useState<Blob[]>([]);
  const changed =
    text !== value ||
    imgs.images.length !== stored.length ||
    imgs.images.some((b, i) => b !== stored[i]);
  // MAS-263: while changed, ending, leaving and sending the session wait (an open, untouched edit
  // holds nothing).
  useBusyMark(changed, where);
  useEffect(() => {
    let live = true;
    void listCommentImages(commentId).then(
      (m) => {
        if (!live) return;
        const files = m.map((x) => x.file);
        reset(files);
        setStored(files);
        setLoaded('yes');
      },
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
      members={members}
    />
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
    <div className="mt-1 flex items-start gap-2.5">
      <span className="mt-1">
        <Avatar name={user?.name} url={user?.avatar_url} />
      </span>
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
    </div>
  );
}

/**
 * The media saved with a comment or an answer, after its text: small squares, opened full
 * screen. The comment's own screenshot first (`screenshot`), so the reviewer sees there is one.
 */
export function SavedImages({
  commentId,
  screenshot,
  onViewer,
  className = 'pt-1 pl-[38px]',
}: {
  commentId: string;
  screenshot?: boolean;
  onViewer?: (open: boolean) => void;
  className?: string;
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
    <div className={cn('flex gap-1.5', className)}>
      <Show when={video} as="span" className="flex">
        {(video) => <VideoThumb video={video} poster={shot} onViewer={onViewer} />}
      </Show>
      <Show when={files.length > 0} as="span" className="flex">
        <PastedImages images={files} onViewer={onViewer} />
      </Show>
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
          className="relative grid size-12 flex-none cursor-zoom-in place-items-center overflow-hidden rounded-lg border border-default bg-black"
          onClick={() => {
            onViewer?.(true); // a frame takes the whole window while it plays
            setOpen(true);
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
        className="grid size-8 flex-none place-items-center text-muted opacity-50"
      >
        <Ellipsis size={16} />
      </span>
    </Hint>
  );
}
