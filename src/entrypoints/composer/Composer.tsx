// The comment box itself, in an extension frame on the reviewed page (MAS-75). Keys typed here
// never reach the page, so no site can take the focus or react to them. It sends the text to the
// side panel, and tells the page script (composer.ts) its height and when to close. "@" lists the
// team's members to mention (MAS-201).
import { ArrowUp } from 'lucide-react';
import { Button } from '@heroui/react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { FromPage } from '@/lib/messages';
import { useMentions, useTeamMembers } from '@/features/linear/useMentions';
import { DropArea, PastedImages, toDataUrl, useImageInput } from '@/features/feedback/PastedImages';

const toPage = (m: { size: number } | 'close') => parent.postMessage({ pinpoint: m }, '*');
const send = async (m: FromPage) => {
  await browser.runtime.sendMessage(m).catch(() => {});
  toPage('close');
};

export function Composer() {
  const [text, setText] = useState('');
  const [confirming, setConfirming] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const mentions = useMentions(useTeamMembers(), text, setText, box);
  // UC-49: images pasted or dropped, above the text.
  const imgs = useImageInput();

  useEffect(() => {
    const resize = new ResizeObserver(() => toPage({ size: document.body.offsetHeight }));
    resize.observe(document.body);
    return () => resize.disconnect();
  }, []);
  // The page focuses the frame once it loads: hand it on to the text.
  useEffect(() => {
    const focus = () => box.current?.focus();
    focus();
    window.addEventListener('focus', focus);
    return () => window.removeEventListener('focus', focus);
  }, [box, confirming]);
  // One line to start, growing with the text.
  useLayoutEffect(() => {
    const t = box.current;
    if (!t) return;
    t.style.height = '20px';
    t.style.height = `${t.scrollHeight}px`;
  }, [box, text, confirming]);

  const submit = () =>
    text.trim() &&
    void Promise.all(imgs.images.map(toDataUrl)).then((images) =>
      send({ type: 'pinpoint:compose-save', text: text.trim(), images }),
    );
  /** UC-78: cancelling asks first once something is written; nothing to lose, nothing to ask. */
  const cancel = () =>
    text.trim() || imgs.images.length
      ? setConfirming(true)
      : void send({ type: 'pinpoint:compose-cancel' });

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
            Discard this comment?
          </strong>
          What you wrote is lost.
        </p>
        <div className="flex gap-1.5">
          <Button size="sm" variant="secondary" autoFocus onPress={() => setConfirming(false)}>
            Keep writing
          </Button>
          <Button size="sm" onPress={() => void send({ type: 'pinpoint:compose-cancel' })}>
            Discard
          </Button>
        </div>
      </div>
    );

  return (
    <div className="flex flex-col gap-1.5 text-sm" {...imgs.drop}>
      {imgs.dragging && (
        <div className="ml-8">
          <DropArea />
        </div>
      )}
      {imgs.images.length > 0 && (
        <div className="ml-8">
          <PastedImages images={imgs.images} onRemove={imgs.remove} />
        </div>
      )}
      <div className="flex items-start gap-2">
        <div className="pp-pop mt-1.5 size-6 flex-none rounded-[50%_50%_50%_0] bg-[#2563eb] shadow-md" />
        <div className="flex min-w-0 flex-1 items-end gap-1.5 rounded-[18px] border-[1.5px] border-[#2563eb] bg-white py-[5px] pr-[5px] pl-3.5 shadow-lg">
          <textarea
            {...mentions.textarea}
            rows={1}
            aria-label="Comment"
            placeholder="Add a comment"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onPaste={imgs.onPaste}
            onKeyDown={(e) => {
              if (mentions.onKeyDown(e) || e.nativeEvent.isComposing) return;
              if (e.key === 'Escape') cancel(); // Esc may close an IME candidate first
              // Enter saves, Shift+Enter starts a new line.
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                submit();
              }
            }}
            className="my-[3px] h-5 max-h-[140px] min-w-0 flex-1 resize-none overflow-y-auto border-0 bg-transparent p-0 leading-5 text-slate-900 outline-none placeholder:text-slate-400"
          />
          <button
            type="button"
            aria-label="Save comment"
            disabled={!text.trim()}
            onClick={submit}
            className="grid size-[26px] flex-none cursor-pointer place-items-center rounded-full bg-[#2563eb] text-white disabled:cursor-default disabled:bg-slate-200 disabled:text-slate-400"
          >
            <ArrowUp size={14} strokeWidth={2.5} />
          </button>
        </div>
      </div>
      {mentions.list && <div className="ml-8">{mentions.list}</div>}
      {imgs.error && (
        <p role="alert" className="ml-[34px] text-xs text-danger">
          {imgs.error}
        </p>
      )}
      {text && !mentions.list && (
        <p className="ml-[34px] text-xs text-slate-500">
          Enter saves · Shift+Enter adds a line · Esc cancels
        </p>
      )}
    </div>
  );
}
