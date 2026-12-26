// The full-screen viewer for a comment's media (yet-another-react-lightbox): images one after the
// other ("2 of 4", arrows, swipe), and a recorded box's video. One viewer for the comment field,
// the comment card and the side panel's thumbnails.
import { i18n } from '#i18n';
import Lightbox, { type Slide } from 'yet-another-react-lightbox';
import Counter from 'yet-another-react-lightbox/plugins/counter';
import Video from 'yet-another-react-lightbox/plugins/video';
import 'yet-another-react-lightbox/styles.css';
import 'yet-another-react-lightbox/plugins/counter.css';
import './MediaLightbox.css';

/** Open on slide `index`; closed while it is undefined. Loaded by MediaViewer.tsx on first use. */
export default function MediaLightbox({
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
        // "2 of 4" (C: Media viewer); none for a single image.
        counter={{ separator: i18n.t('media.of') }}
        controller={{ closeOnBackdropClick: true }}
        // One image: no arrows to nothing.
        render={many ? undefined : { buttonPrev: () => null, buttonNext: () => null }}
        labels={{
          Previous: i18n.t('media.previous'),
          Next: i18n.t('media.next'),
          Close: i18n.t('card.close'),
        }}
        // On the page's root, not its body: in the card and comment box frames, the body is
        // shifted to keep the card in place behind the viewer, and would hold the viewer to it.
        portal={{ root: document.documentElement }}
      />
    </div>
  );
}
