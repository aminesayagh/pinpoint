// Images pasted or dropped into a comment (MAS-79, UC-49, UC-105, UC-57): after the text, four at
import { i18n } from '#i18n';
import { For, Show } from '@/components/Show';
// most, or three between ‹ ›; × removes one at once (nothing is uploaded before sending); a click opens the
// full-screen viewer, which moves from one image to the next ("2 of 4").
import { Hint, IconButton } from '@/components/IconButton';
import { MediaViewer } from '@/components/MediaViewer';
import { ChevronLeft, ChevronRight, Play, X } from 'lucide-react';
import type { Slide } from 'yet-another-react-lightbox';
import { PageViewerContext, type ViewerSource } from './pageViewer';
import {
  useContext,
  useEffect,
  useMemo,
  useState,
  type ClipboardEvent,
  type DragEvent,
} from 'react';

export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

/** The files that can join a comment, and a message for those that can't. */
export function acceptImages(files: File[]) {
  const ok = files.filter((f) => IMAGE_TYPES.includes(f.type) && f.size <= MAX_IMAGE_BYTES);
  const refused = files.length - ok.length;
  const error = refused ? i18n.t('images.refused', refused) : undefined;
  return { ok, error };
}

/**
 * The images of a comment being written, and the handlers that add them: `onPaste` for the text
 * box (text still pastes as before), and the drop handlers for the area around it.
 */
export function useImageInput(initial: Blob[] = []) {
  const [images, setImages] = useState(initial);
  const [error, setError] = useState<string>();
  const [dragging, setDragging] = useState(false);
  const add = (files: File[]) => {
    const { ok, error } = acceptImages(files);
    setError(error);
    if (ok.length) setImages((list) => [...list, ...ok]);
  };
  const hasFiles = (e: DragEvent) => e.dataTransfer.types.includes('Files');
  return {
    images,
    error,
    dragging,
    /** From a file picker (the image button). */
    add,
    /** Editing a saved comment: start from its images. */
    reset: (list: Blob[]) => setImages(list),
    /** After saving: the next comment starts without images. */
    clear: () => (setImages([]), setError(undefined)),
    remove: (i: number) => setImages((list) => list.filter((_, j) => j !== i)),
    onPaste: (e: ClipboardEvent) => {
      const files = [...e.clipboardData.files].filter((f) => f.type.startsWith('image/'));
      if (!files.length) return; // text: the box pastes it as usual
      e.preventDefault();
      add(files);
    },
    drop: {
      onDragOver: (e: DragEvent) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        setDragging(true);
      },
      onDragLeave: (e: DragEvent) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
      },
      onDrop: (e: DragEvent) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        setDragging(false);
        add([...e.dataTransfer.files]);
      },
    },
  };
}

/** Shown over the area while an image is dragged onto it. */
export function DropArea() {
  return (
    <div className="flex h-16 items-center justify-center rounded-xl border-2 border-dashed border-accent bg-accent/5 text-sm text-accent">
      {i18n.t('images.drop')}
    </div>
  );
}

/** A stable key per image: the same Blob keeps it while others are pasted or removed. */
const keys = new WeakMap<Blob, number>();
let nextKey = 0;
const keyOf = (b: Blob) => keys.get(b) ?? (keys.set(b, ++nextKey), nextKey);

/** Up to four fit with no arrow; past four, three show between the arrows (C62, C64, C65). */
const FIT = 4;
const NONE: Blob[] = [];
/** The video's square, in the strip's list. */
const VIDEO = 'video';
const BETWEEN = 3;

export function PastedImages({
  images: added,
  kept = NONE,
  video,
  source,
  onRemove,
  onViewer,
}: {
  images: Blob[];
  /** Shown before the images, with no ×: a comment's screenshot while it is edited. */
  kept?: Blob[];
  /** A recorded comment's video: the last square, the last of the series, with no ×. */
  video?: { file: Blob; poster?: Blob };
  /**
   * What the viewer over the page shows (from the side panel): a saved comment is read there by
   * its id. Unset: these images, not saved yet.
   */
  source?: ViewerSource;
  /** Unset: the images are only shown (a saved comment), with no ×. Its index is in `images`. */
  onRemove?: (i: number) => void;
  /** The viewer opened or closed: a small frame needs the whole window while it shows. */
  onViewer?: (open: boolean) => void;
}) {
  const images = useMemo(() => [...kept, ...added], [kept, added]);
  // Keyed by the image itself: its URL is made again whenever the list changes.
  const urls = useMemo(() => images.map((i) => URL.createObjectURL(i)), [images]);
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls]);
  const videoUrls = useMemo(
    () =>
      video && {
        src: URL.createObjectURL(video.file),
        poster: video.poster && URL.createObjectURL(video.poster),
      },
    [video],
  );
  useEffect(
    () => () => {
      if (!videoUrls) return;
      URL.revokeObjectURL(videoUrls.src);
      if (videoUrls.poster) URL.revokeObjectURL(videoUrls.poster);
    },
    [videoUrls],
  );
  // The last square shown. At the start, the first four and the right arrow; then three between
  // the arrows; at the end, the left arrow and the last three. An arrow with nothing on its side
  // isn't there, and the right one keeps its place.
  const [last, setLast] = useState(FIT - 1);
  const [open, setOpenState] = useState<number>();
  // The frame takes the whole window while the viewer shows, and gives it back after.
  const setOpen = (i: number | undefined) => {
    onViewer?.(i !== undefined);
    setOpenState(i);
  };
  // In the side panel: over the reviewed page when it can, or else here.
  const overPage = useContext(PageViewerContext);
  const show = async (n: number, square: HTMLElement) => {
    if (overPage && (await overPage(source ?? { images }, n, square))) return;
    setOpen(n);
  };
  // One series, as the strip: the images, then the video (it plays when reached).
  const slides = useMemo<Slide[]>(
    () => [
      ...urls.map((src) => ({ src })),
      ...(videoUrls
        ? [
            {
              type: 'video' as const,
              sources: [{ src: videoUrls.src, type: 'video/webm' }],
              poster: videoUrls.poster,
              autoPlay: true,
              controls: true,
            },
          ]
        : []),
    ],
    [urls, videoUrls],
  );
  const count = slides.length;
  if (!count) return null;
  const paged = count > FIT;
  // A removed image can leave the strip past its end: step back.
  const end = Math.max(FIT - 1, Math.min(last, count - 1));
  const atStart = !paged || end === FIT - 1;
  const atEnd = paged && end === count - 1;
  const from = !paged ? 0 : atStart ? 0 : end - (BETWEEN - 1);
  const shown = Array.from({ length: (paged ? end + 1 : count) - from }, (_, k) => from + k);
  const square =
    'relative grid size-(--pp-size-image) flex-none cursor-zoom-in place-items-center overflow-hidden rounded-small border border-border';

  return (
    <div className="flex items-center gap-small">
      <Show when={paged && !atStart} as="span" className="mr-small flex">
        <IconButton
          label={i18n.t('images.previous')}
          className="size-(--pp-size-button)"
          onPress={() => setLast(end - 1)}
        >
          <ChevronLeft size={16} />
        </IconButton>
      </Show>
      <ul className="flex gap-small" aria-label={i18n.t('images.pasted')}>
        {/* Each square comes and goes on its own (pasted, removed, the strip moved). */}
        <For
          each={shown.map((n) => images[n] ?? VIDEO)}
          by={(x) => (x instanceof Blob ? keyOf(x) : -1)}
          as="li"
          layout="position"
          className="group relative flex"
        >
          {(item) => {
            if (!(item instanceof Blob))
              return (
                // MAS-239: the screenshot taken when the box was drawn, with a play mark.
                <Hint plain label={i18n.t('field.play')}>
                  <button
                    type="button"
                    aria-label={i18n.t('field.playFull')}
                    className={`${square} bg-default`}
                    onClick={(e) => void show(images.length, e.currentTarget)}
                  >
                    {videoUrls?.poster && (
                      <img
                        src={videoUrls.poster}
                        alt=""
                        className="absolute inset-0 size-full object-cover"
                      />
                    )}
                    {/* Black in both themes: a white one is lost on the picture of a white page. */}
                    <span className="relative grid size-6 place-items-center rounded-full bg-foreground text-surface scheme-light">
                      <Play size={12} fill="currentColor" />
                    </span>
                  </button>
                </Hint>
              );
            const i = images.indexOf(item);
            const url = urls[i]!;
            return (
              <>
                <button
                  type="button"
                  className={`${square} bg-default`}
                  aria-label={i18n.t('images.open', [i + 1, count])}
                  onClick={(e) => void show(i, e.currentTarget)}
                >
                  <img src={url} alt="" className="size-full object-cover" />
                </button>
                {onRemove && i >= kept.length && (
                  <Hint plain label={i18n.t('images.remove')}>
                    <button
                      type="button"
                      aria-label={i18n.t('images.removeN', [i + 1])}
                      className="absolute -top-1.5 -right-1.5 hidden size-5 place-items-center rounded-full bg-foreground text-background group-focus-within:grid group-hover:grid"
                      onClick={() => onRemove(i - kept.length)}
                    >
                      <X size={12} />
                    </button>
                  </Hint>
                )}
              </>
            );
          }}
        </For>
      </ul>
      <Show when={paged && !atEnd} as="span" className={atStart ? 'flex' : 'ml-small flex'}>
        <IconButton
          label={i18n.t('images.next')}
          className="size-(--pp-size-button)"
          onPress={() => setLast(end + 1)}
        >
          <ChevronRight size={16} />
        </IconButton>
      </Show>
      <MediaViewer slides={slides} index={open} onClose={() => setOpen(undefined)} />
    </div>
  );
}

/** Data URLs cross extension messages, which carry JSON only. */
export const toDataUrl = (b: Blob) =>
  new Promise<string>((done, fail) => {
    const r = new FileReader();
    r.onload = () => done(r.result as string);
    r.onerror = () => fail(r.error);
    r.readAsDataURL(b);
  });
export const fromDataUrl = async (url: string) => (await fetch(url)).blob();
