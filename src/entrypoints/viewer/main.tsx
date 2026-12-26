// The viewer opened from the side panel over the reviewed page (features/selection/viewer.ts): a
// comment's media as one series, read here from the extension by the comment's id.
import '@/lib/theme'; // light or dark, as the browser is set
import '@/lib/scan'; // before React: see the file
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Slide } from 'yet-another-react-lightbox';
import '@/assets/tailwind.css';
import MediaLightbox from '@/components/MediaLightbox';
import { fromDataUrl } from '@/features/feedback/PastedImages';
import { getMedia, listCommentImages, MEDIA_TYPE } from '@/lib/db';
import { toPage, useOpened } from '@/lib/framePort';
import { readViewerOpen, type ViewerOpen } from '@/lib/messages';
import { seriesOf } from '@/lib/series';

/** The slides of an opening, and the URLs to give back once they are no longer shown. */
async function slidesOf(o: ViewerOpen) {
  const id = o.commentId;
  const file = async (type: (typeof MEDIA_TYPE)[keyof typeof MEDIA_TYPE]) =>
    id && o.screenshot ? (await getMedia(id, type))?.file : undefined;
  const [shot, video, images] = await Promise.all([
    file(MEDIA_TYPE.element_screenshot),
    file(MEDIA_TYPE.video),
    o.images
      ? Promise.all(o.images.map(fromDataUrl))
      : id
        ? listCommentImages(id).then((m) => m.map((x) => x.file))
        : [],
  ]);
  const urls: string[] = [];
  const url = (b: Blob) => (urls.push(URL.createObjectURL(b)), urls.at(-1)!);
  const slides = seriesOf({ shot, images, video }).map<Slide>((item) =>
    item.kind === 'image'
      ? { src: url(item.file) }
      : {
          type: 'video',
          sources: [{ src: url(item.file), type: 'video/webm' }],
          poster: item.poster && url(item.poster),
          autoPlay: true,
          controls: true,
        },
  );
  return { slides, urls };
}

function Viewer() {
  const opened = useOpened<unknown>();
  const [shown, setShown] = useState<{ slides: Slide[]; index: number; gen: number }>();
  useEffect(() => {
    const o = readViewerOpen(opened?.data);
    if (!opened || !o) return;
    let live = true;
    let urls: string[] = [];
    void slidesOf(o).then(
      (s) => {
        urls = s.urls;
        if (!live) return urls.forEach((u) => URL.revokeObjectURL(u));
        // Nothing to show (the comment deleted meanwhile): closed at once.
        if (!s.slides.length) return toPage('close');
        setShown({
          slides: s.slides,
          index: Math.min(o.index, s.slides.length - 1),
          gen: opened.gen,
        });
      },
      () => toPage('close'),
    );
    return () => {
      live = false;
      urls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [opened]);
  // Shown only while its opening is the latest: closed (reset), nothing shows.
  return shown && shown.gen === opened?.gen ? (
    // A new opening starts the viewer again, on its own slide.
    <MediaLightbox
      key={shown.gen}
      slides={shown.slides}
      index={shown.index}
      onClose={() => toPage('close')}
    />
  ) : null;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Viewer />
  </StrictMode>,
);
