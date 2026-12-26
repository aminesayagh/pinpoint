import { i18n } from '#i18n';
import { useTeamMembers } from '@/features/board/useMentions';
// The comment box itself, in an extension frame on the reviewed page (MAS-75). Keys typed here
// never reach the page, so no site can take the focus or react to them. It sends the text to the
// side panel, and tells the page script (composer.ts) its height and when to close. The field is
// the shared comment-field (MAS-222): mentions (MAS-201), images (MAS-79), emoji.
import { fromPage, toPage } from '@/lib/framePort';
import { Button, tv } from '@/components/ui';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { toExtension, type FromPage, MAX_IMAGES_BYTES } from '@/lib/messages';
import {
  CommentField,
  frameHeight,
  viewerFrame,
  watchFloating,
} from '@/features/feedback/CommentField';
import { toDataUrl, useImageInput } from '@/features/feedback/PastedImages';
import { MSG } from '@/lib/messageNames';
import { useResizeObserver } from '@react-aria/utils';

const BODY = { current: document.body };
const PAD = 28; // the body's bottom padding, kept under the emoji dropdown
const report = () => toPage({ size: frameHeight(PAD) });
/** The question that takes the box's place. */
const askClass = tv({
  base: 'flex flex-1 flex-col gap-medium rounded-field bg-surface p-small text-sm shadow-page',
  variants: { drop: { true: 'ml-8' } },
});
const send = async (m: FromPage) => {
  await toExtension(m);
  toPage('close');
};

/**
 * `recorded`: a recorded box (opened without handles: composer.ts). `video` and `ai` wait for the
 * page script and the backend: only the stories give them. `drop`: the mark beside the box, until
 * the page draws the numbered pin.
 */
export function Composer({
  recorded,
  video,
  ai,
  drop = true,
}: {
  recorded: boolean;
  video?: { file: Blob; poster?: Blob };
  ai?: boolean;
  drop?: boolean;
}) {
  const [text, setText] = useState('');
  const [confirming, setConfirming] = useState(false);
  const members = useTeamMembers(); // a new comment goes to the session in progress
  const imgs = useImageInput(); // UC-49: images pasted, dropped or picked, above the text
  const [failed, setFailed] = useState<{ why: string; text: string; images: Blob[] }>();
  // Gone as soon as she changes something: it was about what she had then.
  const error = failed?.text === text && failed.images === imgs.images ? failed.why : undefined;
  const setError = (why: string) => setFailed({ why, text, images: imgs.images });
  const sending = useRef(false); // a second Enter while the images are read saves nothing twice
  // The side panel keeps the session open only while something is written (MAS-259).
  // A recorded box (opened without handles: composer.ts) counts as written: its video is lost
  // if the box closes.
  const written = recorded || !!text.trim() || imgs.images.length > 0;
  useEffect(() => {
    void toExtension({ type: MSG.composeWritten, written });
  }, [written]);

  // The emoji dropdown floats past the body: measure after each change, not only on resizes.
  useLayoutEffect(report);
  // Each change of the body's size (React Aria's observer).
  useResizeObserver({ ref: BODY, onResize: report });
  useEffect(() => {
    // The emoji picker floats past the body: measure when it comes, and once it has opened.
    const stopFloating = watchFloating(report);
    // The page focuses the frame once it loads: hand it on to the text.
    const focus = () => document.querySelector('textarea')?.focus();
    focus();
    window.addEventListener('focus', focus);
    return () => {
      stopFloating();
      window.removeEventListener('focus', focus);
    };
  }, [confirming]);

  const submit = () => {
    if (!text.trim() || sending.current) return;
    if (imgs.images.reduce((n, b) => n + b.size, 0) > MAX_IMAGES_BYTES)
      return setError(i18n.t('composer.tooLarge'));
    sending.current = true;
    void Promise.all(imgs.images.map(toDataUrl)).then(
      async (images) => {
        // Closed only once the toolkit says the comment is stored: on a failure, or no answer
        // (the toolkit reloaded), the box stays open with everything written, and says why.
        const saved = await toExtension({ type: MSG.composeSave, text: text.trim(), images });
        if (saved === true) return toPage('close');
        sending.current = false;
        // The reason is for us, not for her.
        console.warn('Pinpoint: comment not saved:', saved ?? 'no answer');
        setError(i18n.t('composer.notSaved'));
      },
      () => {
        sending.current = false;
        setError(i18n.t('composer.unreadable'));
      },
    );
  };
  /** UC-78: cancelling asks first once something is written; nothing to lose, nothing to ask. */
  const cancel = () => (written ? setConfirming(true) : void send({ type: MSG.composeCancel }));
  // Escape pressed on the page (composer.ts passes it on): as inside the box; on the question,
  // it goes back to writing. An empty box also closes once the focus leaves it (a click on the
  // page, the side panel, the toolkit): nothing is lost. A written one stays.
  const latest = useRef({ cancel, written, confirming });
  useLayoutEffect(() => {
    latest.current = { cancel, written, confirming };
  });
  useEffect(() => {
    const stop = fromPage((m) => {
      if (m !== 'escape') return;
      if (latest.current.confirming) setConfirming(false);
      else latest.current.cancel();
    });
    // MAS-223: a moment later, and only if still open: the page hiding this box (closed, or
    // replaced by a new one) blurs it too, and its "empty" message arrives just after; a cancel
    // then would cancel the next box.
    let later = 0;
    const leave = () => {
      clearTimeout(later);
      later = window.setTimeout(() => {
        if (!latest.current.written && !document.hasFocus()) void send({ type: MSG.composeCancel });
      }, 150);
    };
    window.addEventListener('blur', leave);
    return () => {
      stop();
      clearTimeout(later);
      window.removeEventListener('blur', leave);
    };
  }, []);

  if (confirming)
    return (
      <div
        role="alertdialog"
        aria-labelledby="discard-title"
        className={askClass({ drop })}
        onKeyDown={(e) => e.key === 'Escape' && setConfirming(false)}
      >
        <p className="px-tiny pt-tiny text-muted">
          <strong id="discard-title" className="block font-semibold text-foreground">
            {i18n.t('composer.discardTitle')}
          </strong>
          {i18n.t('composer.discardHint')}
        </p>
        <div className="flex justify-end gap-small">
          <Button size="sm" variant="tertiary" autoFocus onPress={() => setConfirming(false)}>
            {i18n.t('composer.keep')}
          </Button>
          <Button size="sm" variant="danger" onPress={() => void send({ type: MSG.composeCancel })}>
            {i18n.t('composer.discard')}
          </Button>
        </div>
      </div>
    );

  return (
    <div className="flex items-start gap-2">
      {drop && (
        <div className="pp-pop mt-1.5 size-6 flex-none rounded-[50%_50%_50%_0] bg-accent shadow-page" />
      )}
      <CommentField
        variant="new"
        text={text}
        setText={setText}
        images={imgs}
        members={members}
        ai={ai}
        video={video}
        error={error}
        onSubmit={submit}
        onEscape={cancel}
        onViewer={viewerFrame}
      />
    </div>
  );
}
