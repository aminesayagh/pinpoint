// The pieces of an open comment, shared by the comment card on the page (an extension frame) and
// the comment opened in place in the side panel (comment-item, MAS-255): the editor, the reply
// row, and the media saved with a comment. In a frame, `onViewer` lets the frame take the whole
// window while the full-screen viewer shows; the side panel needs none.
import { Hint } from '@/components/IconButton';
import { MediaViewer } from '@/components/MediaViewer';
import { Avatar } from '@/components/Avatar';
import { Play } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { CommentField } from './CommentField';
import { PastedImages, useImageInput } from './PastedImages';
import { getMedia, listCommentImages, MEDIA_TYPE, type User } from '@/lib/db';
import { useLive } from '@/lib/useLive';

/** Editing a comment or an answer, in place: the comment field, with × and ✓. */
export function Editor({
  value,
  commentId,
  onSave,
  onCancel,
  onViewer,
}: {
  value: string;
  commentId: string;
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
export function Reply({
  user,
  text,
  onChange,
  onSave,
  onEscape,
  onViewer,
}: {
  user?: User;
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
        placeholder="Reply"
        text={text}
        setText={onChange}
        images={imgs}
        onViewer={onViewer}
        onSubmit={save}
        // Esc empties the reply first; on an empty one, what holds it decides.
        onEscape={() => (text ? onChange('') : onEscape?.())}
      />
    </div>
  );
}

/**
 * The media saved with a comment or an answer, after its text: shown, opened full screen. The
 * comment's own screenshot first (`screenshot`), so the reviewer sees there is one. `large`: the
 * screenshot (or the recording) takes the whole width, the images follow (comment-item).
 */
export function SavedImages({
  commentId,
  screenshot,
  large,
  onViewer,
  className = 'pt-1 pl-[38px]',
}: {
  commentId: string;
  screenshot?: boolean;
  large?: boolean;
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
  // same, or each thumbnail would load again and flash.
  const ids = [media?.video, media?.shot, ...(media?.images ?? [])].map((m) => m?.id).join();
  /* eslint-disable react-hooks/exhaustive-deps -- the same media, the same files; a new copy of
     the recording would start the playing video again */
  const [video, shot, images] = useMemo(
    () => [media?.video?.file, media?.shot?.file, media?.images.map((m) => m.file) ?? []],
    [ids],
  );
  /* eslint-enable react-hooks/exhaustive-deps */
  // Small: the screenshot is the first image, unless a recording stands for it.
  const files = useMemo(
    () => (large || video || !shot ? images : [shot, ...images]),
    [large, video, shot, images],
  );
  if (!files.length && !video && !(large && shot)) return null;
  if (large)
    return (
      <div className={`flex flex-col gap-1.5 ${className}`}>
        {video ? (
          <VideoThumb video={video} poster={shot} onViewer={onViewer} large />
        ) : (
          shot && <Shot image={shot} onViewer={onViewer} />
        )}
        {!!files.length && <PastedImages images={files} onViewer={onViewer} />}
      </div>
    );
  return (
    <div className={`flex gap-1.5 ${className}`}>
      {video && <VideoThumb video={video} poster={shot} onViewer={onViewer} />}
      {!!files.length && <PastedImages images={files} onViewer={onViewer} />}
    </div>
  );
}

/** A comment's screenshot, whole and at its size; a click shows it full screen. */
function Shot({ image, onViewer }: { image: Blob; onViewer?: (open: boolean) => void }) {
  const url = useMemo(() => URL.createObjectURL(image), [image]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        aria-label="Screenshot: open full screen"
        className="block max-w-full cursor-zoom-in self-start overflow-hidden rounded-lg border border-default"
        onClick={() => (onViewer?.(true), setOpen(true))}
      >
        {/* Whole, at its own size: never wider than the panel, nor taller than 12rem. */}
        <img src={url} alt="" className="block max-h-48 max-w-full object-contain" />
      </button>
      <MediaViewer
        slides={[{ src: url }]}
        index={open ? 0 : undefined}
        onClose={() => (setOpen(false), onViewer?.(false))}
      />
    </>
  );
}

/**
 * MAS-239: a recorded box: the screenshot taken when it was drawn, with a play mark, the size of
 * the images (or the whole width, `large`). A click plays the video full screen.
 */
function VideoThumb({
  video,
  poster,
  large,
  onViewer,
}: {
  video: Blob;
  poster?: Blob;
  large?: boolean;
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
      <Hint plain label="Play the recording">
        <button
          type="button"
          aria-label="Play the recording full screen"
          className={`relative grid flex-none cursor-zoom-in place-items-center overflow-hidden rounded-lg border border-default bg-black ${large ? 'h-48 w-full' : 'size-12'}`}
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
