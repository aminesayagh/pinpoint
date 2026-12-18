// The full-screen viewer for a comment's media (MediaLightbox.tsx), loaded the first time it opens
// (MAS-223): the toolkit, the card and the comment box don't load it until an image is clicked.
// Kept once loaded, so it closes with its own animation.
import { lazy, Suspense, useState, type ComponentProps } from 'react';
import type { Slide } from 'yet-another-react-lightbox';

export type { Slide };

const Lightbox = lazy(() => import('./MediaLightbox'));

/** Open on slide `index`; closed while it is undefined. */
export function MediaViewer(props: ComponentProps<typeof Lightbox>) {
  const [used, setUsed] = useState(false);
  if (props.index !== undefined && !used) setUsed(true);
  return used ? (
    <Suspense fallback={null}>
      <Lightbox {...props} />
    </Suspense>
  ) : null;
}
