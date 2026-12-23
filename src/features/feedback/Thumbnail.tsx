import { i18n } from '#i18n';
import { useEffect, useMemo, useState } from 'react';
import { Show } from '@/components/Show';
import { MediaViewer } from '@/components/MediaViewer';
import { getMedia, MEDIA_TYPE } from '@/lib/db';

/** 48px screenshot preview, the size of the open comment's images; a click shows it full size over the panel (click or Esc closes). */
export function Thumbnail({ image, alt }: { image: Blob; alt: string }) {
  const url = useMemo(() => URL.createObjectURL(image), [image]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        className="size-12 shrink-0 cursor-zoom-in overflow-hidden rounded-lg border border-default bg-default/30"
        aria-label={i18n.t('media.openFull', [alt])}
        onClick={() => setOpen(true)}
      >
        <img src={url} alt={alt} className="size-full object-cover" />
      </button>
      <MediaViewer
        slides={[{ src: url, alt }]}
        index={open ? 0 : undefined}
        onClose={() => setOpen(false)}
      />
    </>
  );
}

/** Thumbnail of a saved comment's screenshot, loaded on demand (the list does not hold blobs). */
export function SavedThumbnail({ commentId, alt }: { commentId: string; alt: string }) {
  // undefined while it loads; null when the comment has no screenshot.
  const [image, setImage] = useState<Blob | null>();
  useEffect(() => {
    let live = true;
    getMedia(commentId, MEDIA_TYPE.element_screenshot).then(
      (m) => live && setImage(m?.file ?? null),
      () => live && setImage(null),
    );
    return () => void (live = false);
  }, [commentId]);
  // A gray square while it loads, then the screenshot fades in; nothing when there is none.
  if (image === null) return null;
  return (
    <Show
      when={image}
      className="shrink-0"
      fallback={<span className="block size-12 rounded-lg bg-default/30" />}
    >
      {(image) => <Thumbnail image={image} alt={alt} />}
    </Show>
  );
}
