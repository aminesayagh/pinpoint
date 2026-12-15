// The full-screen viewer for a comment's media (yet-another-react-lightbox): images one after the
// other ("2 / 4", arrows, swipe), and a recorded box's video. One viewer for the comment field,
// the comment card and the side panel's thumbnails.
import { lazy, Suspense, useState } from 'react';
import type { Slide } from 'yet-another-react-lightbox';

export type { Slide };

// The lightbox and its styles load on the first open, not with every card and comment box (MAS-226).
const Viewer = lazy(() => import('@/features/feedback/Viewer'));

/** Open on slide `index`; closed while it is undefined. */
export function MediaViewer(props: { slides: Slide[]; index?: number; onClose: () => void }) {
  // Kept once opened, so the viewer plays its closing animation.
  const [opened, setOpened] = useState(false);
  if (props.index !== undefined && !opened) setOpened(true);
  return (
    <Show when={opened}>
      <Suspense>
        <Viewer {...props} />
      </Suspense>
    </Show>
  );
}
