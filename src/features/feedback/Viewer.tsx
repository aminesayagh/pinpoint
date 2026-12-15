// The lightbox behind MediaViewer (components/MediaViewer.tsx), in a file of its own so that it
// loads on the first open only (MAS-226).
import Lightbox, { type Slide } from 'yet-another-react-lightbox';
import Counter from 'yet-another-react-lightbox/plugins/counter';
import Video from 'yet-another-react-lightbox/plugins/video';
import 'yet-another-react-lightbox/styles.css';
import 'yet-another-react-lightbox/plugins/counter.css';

/** The viewer itself: MediaViewer (components/MediaViewer.tsx) loads this file when first opened. */
export default function Viewer({
  slides,
  index,
  onClose,
}: {
  slides: Slide[];
  index?: number;
  onClose: () => void;
}) {
  const many = slides.length > 1;
  return (
    // Esc closes the viewer only, not the card or the comment box around it: the viewer lives in
    // a portal, but its events still come up through here.
    <div onKeyDown={(e) => e.key === 'Escape' && e.stopPropagation()}>
      <Lightbox
        open={index !== undefined}
        index={index ?? 0}
        close={onClose}
        slides={slides}
        plugins={many ? [Counter, Video] : [Video]}
        carousel={{ finite: true }}
        controller={{ closeOnBackdropClick: true }}
        // One image: no arrows to nothing.
        render={many ? undefined : { buttonPrev: () => null, buttonNext: () => null }}
        labels={{ Previous: 'Previous image', Next: 'Next image', Close: 'Close' }}
        // On the page's root, not its body: in the card and comment box frames, the body is
        // shifted to keep the card in place behind the viewer, and would hold the viewer to it.
        portal={{ root: document.documentElement }}
      />
    </div>
  );
}
