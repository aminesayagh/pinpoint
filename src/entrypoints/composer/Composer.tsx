import { i18n } from '#i18n';
import { useTeamMembers } from '@/features/linear/useMentions';
// The comment box itself, in an extension frame on the reviewed page (MAS-75). Keys typed here
import { Show } from '@/components/Show';
// never reach the page, so no site can take the focus or react to them. It sends the text to the
// side panel, and tells the page script (composer.ts) its height and when to close. The field is
// the shared comment-field (MAS-222): mentions (MAS-201), images (MAS-79), emoji.
import { fromPage, toPage } from '@/lib/framePort';
import { Button } from '@heroui/react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { listen, toExtension, type FromPage } from '@/lib/messages';
import { toBackground } from '@/lib/background';
import {
  CommentField,
  frameHeight,
  viewerFrame,
  watchFloating,
} from '@/features/feedback/CommentField';
import { toDataUrl, useImageInput } from '@/features/feedback/PastedImages';
import { MSG } from '@/lib/messageNames';

const PAD = 28; // the body's bottom padding, kept under the emoji dropdown
const report = () => toPage({ size: frameHeight(PAD) });
const RECORDED = new URLSearchParams(location.search).has('recorded');
/**
 * Images travel to the side panel inside one message, which Chrome caps: past this together, the
 * comment would be dropped without a word.
 */
const MAX_IMAGES_BYTES = 25 * 1024 * 1024;
const send = async (m: FromPage) => {
  await toExtension(m);
  toPage('close');
};

export function Composer() {
  const [text, setText] = useState('');
  const [confirming, setConfirming] = useState(false);
  const members = useTeamMembers(); // a new comment goes to the session in progress
  const imgs = useImageInput(); // UC-49: images pasted, dropped or picked, above the text
  const [error, setError] = useState<string>();
  const sending = useRef(false); // a second Enter while the images are read saves nothing twice
  // The side panel keeps the session open only while something is written (MAS-259).
  // A recorded box (opened without handles: composer.ts) counts as written: its video is lost
  // if the box closes.
  const written = RECORDED || !!text.trim() || imgs.images.length > 0;
  useEffect(() => {
    void toExtension({ type: MSG.composeWritten, written });
  }, [written]);
  // MAS-263: Done asks directly, since the news above takes a few milliseconds. Only its own tab's
  // toolkit: every tab's frames hear the question.
  // Kept right after each render, before the next key or press can come.
  const held = useRef(written);
  useLayoutEffect(() => {
    held.current = written;
  });
  useEffect(() => {
    let tab: number | undefined;
    void toBackground('whoami').then(
      (t) => (tab = t?.id),
      () => {},
    );
    return listen<FromPage>((m, sender, reply) => {
      if (m.type !== MSG.composeHolds || tab === undefined || sender.tab?.id !== tab) return;
      reply(held.current);
    });
  }, []);

  // The emoji dropdown floats past the body: measure after each change, not only on resizes.
  useLayoutEffect(report);
  useEffect(() => {
    const resize = new ResizeObserver(report);
    resize.observe(document.body);
    // The emoji picker floats past the body: measure when it comes, and once it has opened.
    const stopFloating = watchFloating(report);
    // The page focuses the frame once it loads: hand it on to the text.
    const focus = () => document.querySelector('textarea')?.focus();
    focus();
    window.addEventListener('focus', focus);
    return () => {
      resize.disconnect();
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
        setError(
          typeof saved === 'string'
            ? i18n.t('composer.saveFailed', [saved])
            : i18n.t('composer.noAnswer'),
        );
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
    const leave = () => {
      if (!latest.current.written) void send({ type: MSG.composeCancel });
    };
    window.addEventListener('blur', leave);
    return () => {
      stop();
      window.removeEventListener('blur', leave);
    };
  }, []);

  if (confirming)
    return (
      <div
        role="alertdialog"
        aria-labelledby="discard-title"
        className="ml-8 flex flex-col gap-2.5 rounded-xl border border-default bg-surface px-3.5 py-3 text-sm shadow-lg"
        onKeyDown={(e) => e.key === 'Escape' && setConfirming(false)}
      >
        <p className="text-muted">
          <strong id="discard-title" className="mb-1 block text-[15px] text-foreground">
            {i18n.t('composer.discardTitle')}
          </strong>
          {i18n.t('composer.discardHint')}
        </p>
        <div className="flex gap-1.5">
          <Button size="sm" variant="secondary" autoFocus onPress={() => setConfirming(false)}>
            {i18n.t('composer.keep')}
          </Button>
          <Button size="sm" onPress={() => void send({ type: MSG.composeCancel })}>
            {i18n.t('composer.discard')}
          </Button>
        </div>
      </div>
    );

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-start gap-2">
        <div className="pp-pop mt-1.5 size-6 flex-none rounded-[50%_50%_50%_0] bg-[#2563eb] shadow-md" />
        <CommentField
          variant="new"
          text={text}
          setText={setText}
          images={imgs}
          members={members}
          onSubmit={submit}
          onEscape={cancel}
          onViewer={viewerFrame}
        />
      </div>
      <Show when={error} as="p" role="alert" className="ml-8 text-xs text-danger">
        {error}
      </Show>
    </div>
  );
}
