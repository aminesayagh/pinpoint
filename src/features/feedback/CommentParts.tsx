import { i18n } from '#i18n';
import type { Member } from '@/features/board/mentions';
// The pieces of an open comment, shared by the comment card on the page (an extension frame) and
// the comment opened in place in the side panel (comment-item, MAS-255): the editor, the reply
// row, and the media saved with a comment. In a frame, `onViewer` lets the frame take the whole
// window while the full-screen viewer shows; the side panel needs none.
import { Hint } from '@/components/IconButton';
import { Avatar } from '@/components/Avatar';
import { Ellipsis } from 'lucide-react';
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
  const video = useMemo(() => kept.video && { file: kept.video, poster: kept.shot }, [kept]);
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
      video={video}
      // Over the page: the screenshot and video read by the comment's id, the images as now.
      source={{ commentId, screenshot, images: imgs.images }}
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
      <span className="flex h-(--pp-size-field) flex-none items-center">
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
  images: imgs,
  onSave,
  onEscape,
  onViewer,
  members,
  ai,
}: {
  user?: User;
  members?: Member[];
  /** She can ask the AI in it. */
  ai?: boolean;
  text: string;
  onChange: (text: string) => void;
  images: ReturnType<typeof useImageInput>;
  onSave: (text: string, images: Blob[]) => Promise<unknown>;
  /** Esc on an empty reply. */
  onEscape?: () => void;
  onViewer?: (open: boolean) => void;
}) {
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
        ai={ai}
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
  const videoItem = useMemo(() => video && { file: video, poster: shot }, [video, shot]);
  if (!files.length && !video) return null;
  return (
    // The video last, as one of the strip's squares: it pages with the images, and is the last of
    // the viewer's series.
    <div className="flex pt-tiny">
      <PastedImages
        images={files}
        video={videoItem}
        source={{ commentId, screenshot }}
        onViewer={onViewer}
      />
    </div>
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
        className="grid size-(--pp-size-button) flex-none place-items-center text-muted"
      >
        <Ellipsis size={16} />
      </span>
    </Hint>
  );
}
