// Images pasted or dropped into a comment (MAS-79, UC-49, UC-105, UC-57): above the text, three at
// a time with ‹ ›; × removes one at once (nothing is uploaded before sending); a click opens the
// full-screen viewer, which moves from one image to the next ("2 of 4").
import { Hint, IconButton } from '@/components/IconButton';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type DragEvent } from 'react';

export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const SHOWN = 3;

/** The files that can join a comment, and a message for those that can't. */
export function acceptImages(files: File[]) {
  const ok = files.filter((f) => IMAGE_TYPES.includes(f.type) && f.size <= MAX_IMAGE_BYTES);
  const refused = files.length - ok.length;
  const error = refused
    ? `${refused === 1 ? 'One image was' : `${refused} images were`} left out: only PNG, JPEG, GIF or WebP, up to 10 MB each.`
    : undefined;
  return { ok, error };
}

/**
 * The images of a comment being written, and the handlers that add them: `onPaste` for the text
 * box (text still pastes as before), and the drop handlers for the area around it.
 */
export function useImageInput() {
  const [images, setImages] = useState<Blob[]>([]);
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
      Drop the image here
    </div>
  );
}

export function PastedImages({
  images,
  onRemove,
  onViewer,
}: {
  images: Blob[];
  /** Unset: the images are only shown (a saved comment), with no ×. */
  onRemove?: (i: number) => void;
  /** The viewer opened or closed: a small frame needs the whole window while it shows. */
  onViewer?: (open: boolean) => void;
}) {
  const urls = useMemo(() => images.map((i) => URL.createObjectURL(i)), [images]);
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls]);
  const [first, setFirst] = useState(0);
  const [open, setOpen] = useState<number>();
  const viewer = useRef<HTMLDialogElement>(null);
  // A removed image can leave the strip past its end: step back.
  const start = Math.max(0, Math.min(first, images.length - SHOWN));
  useEffect(() => {
    if (open === undefined) return;
    if (viewer.current?.open) return;
    onViewer?.(true);
    // Once the frame has the whole window: the viewer then fills it.
    requestAnimationFrame(() => viewer.current?.showModal());
    // eslint-disable-next-line react-hooks/exhaustive-deps -- opening only, not the handler
  }, [open]);
  if (!images.length) return null;

  const show = (i: number) => setOpen((i + images.length) % images.length);
  return (
    <div className="flex items-center gap-1">
      {images.length > SHOWN && (
        <IconButton
          label="Previous images"
          isDisabled={start === 0}
          onPress={() => setFirst(start - 1)}
        >
          <ChevronLeft size={16} />
        </IconButton>
      )}
      <ul className="flex gap-1.5" aria-label="Pasted images">
        {urls.slice(start, start + SHOWN).map((url, k) => {
          const i = start + k;
          return (
            <li key={url} className="group relative">
              <button
                type="button"
                className="size-12 cursor-zoom-in overflow-hidden rounded-lg border border-default bg-default/30"
                aria-label={`Image ${i + 1} of ${images.length}: open full screen`}
                onClick={() => setOpen(i)}
              >
                <img src={url} alt="" className="size-full object-cover" />
              </button>
              {onRemove && (
                <Hint plain label="Remove image">
                  <button
                    type="button"
                    aria-label={`Remove image ${i + 1}`}
                    className="absolute -top-1.5 -right-1.5 hidden size-5 place-items-center rounded-full bg-foreground text-background shadow group-focus-within:grid group-hover:grid"
                    onClick={() => onRemove(i)}
                  >
                    <X size={12} />
                  </button>
                </Hint>
              )}
            </li>
          );
        })}
      </ul>
      {images.length > SHOWN && (
        <IconButton
          label="Next images"
          isDisabled={start + SHOWN >= images.length}
          onPress={() => setFirst(start + 1)}
        >
          <ChevronRight size={16} />
        </IconButton>
      )}
      <dialog
        ref={viewer}
        className="m-0 h-dvh max-h-none w-dvw max-w-none items-center justify-center gap-3 bg-transparent p-3 text-white open:flex backdrop:bg-black/90"
        onClose={() => {
          setOpen(undefined);
          onViewer?.(false);
        }}
        onClick={(e) => e.target === e.currentTarget && viewer.current?.close()}
        onKeyDown={(e) => {
          // Esc closes the viewer only, not the card or the edit around it.
          if (e.key === 'Escape') e.nativeEvent.stopImmediatePropagation();
          if (e.key === 'ArrowLeft') show((open ?? 0) - 1);
          if (e.key === 'ArrowRight') show((open ?? 0) + 1);
        }}
      >
        {open !== undefined && (
          <>
            {images.length > 1 && (
              <button
                type="button"
                aria-label="Previous image"
                title="Previous image"
                onClick={() => show(open - 1)}
              >
                <ChevronLeft size={28} />
              </button>
            )}
            <figure className="flex max-h-full max-w-full flex-col items-center gap-2">
              <img
                src={urls[open]}
                alt={`Image ${open + 1} of ${images.length}, full screen`}
                className="max-h-[90dvh] max-w-full rounded-lg bg-white shadow-2xl"
              />
              <figcaption className="text-sm">
                {open + 1} of {images.length}
              </figcaption>
            </figure>
            {images.length > 1 && (
              <button
                type="button"
                aria-label="Next image"
                title="Next image"
                onClick={() => show(open + 1)}
              >
                <ChevronRight size={28} />
              </button>
            )}
          </>
        )}
      </dialog>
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
