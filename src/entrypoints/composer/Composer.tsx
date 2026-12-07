// The comment box itself, in an extension frame on the reviewed page (MAS-75). Keys typed here
// never reach the page, so no site can take the focus or react to them. It sends the text to the
// side panel, and tells the page script (composer.ts) its height and when to close. "@" lists the
// team's members to mention (MAS-201); images are pasted, dropped or picked (MAS-79).
// One line to start; once something is written it opens into a card: the text, then a bar with
// emoji, mention and image, and the send button.
import { ArrowUp, AtSign, ImagePlus, Smile } from 'lucide-react';
import { Button } from '@heroui/react';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { FromPage } from '@/lib/messages';
import { highlightMentions, useMentions, useTeamMembers } from '@/features/linear/useMentions';
import {
  DropArea,
  IMAGE_TYPES,
  PastedImages,
  toDataUrl,
  useImageInput,
} from '@/features/feedback/PastedImages';

const toPage = (m: { size: number } | 'close') => parent.postMessage({ pinpoint: m }, '*');
const send = async (m: FromPage) => {
  await browser.runtime.sendMessage(m).catch(() => {});
  toPage('close');
};

// ponytail: a short set for reviews, no search; a full picker if reviewers ask for more.
const EMOJI = [
  '👍',
  '👎',
  '✅',
  '❌',
  '⚠️',
  '🐛',
  '💡',
  '❓',
  '👀',
  '🎨',
  '✏️',
  '🔍',
  '📱',
  '💻',
  '⏱️',
  '🚀',
  '🙂',
  '😕',
  '😍',
  '🔥',
  '🙏',
  '⭐',
  '➕',
  '➖',
];

export function Composer() {
  const [text, setText] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [emoji, setEmoji] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const members = useTeamMembers();
  const mentions = useMentions(members, text, setText, box);
  const backdrop = useRef<HTMLDivElement>(null);
  const imgs = useImageInput(); // UC-49: images pasted, dropped or picked, above the text
  const open = !!text || imgs.images.length > 0;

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
  // Opening into the card draws the text field anew: keep the focus and the caret at the end.
  useLayoutEffect(() => {
    const t = box.current;
    if (!t || document.activeElement === t) return;
    t.focus();
    t.setSelectionRange(t.value.length, t.value.length);
  }, [box, open]);
  // One line to start, growing with the text.
  useLayoutEffect(() => {
    const t = box.current;
    if (!t) return;
    t.style.height = '20px';
    t.style.height = `${t.scrollHeight}px`;
  }, [box, text, confirming, open]);

  /** Puts text at the caret, as if typed. */
  function insert(s: string) {
    const t = box.current;
    const at = t?.selectionStart ?? text.length;
    const end = t?.selectionEnd ?? at;
    setText(text.slice(0, at) + s + text.slice(end));
    requestAnimationFrame(() => {
      t?.focus();
      t?.setSelectionRange(at + s.length, at + s.length);
      mentions.track();
    });
  }

  const submit = () =>
    text.trim() &&
    void Promise.all(imgs.images.map(toDataUrl)).then((images) =>
      send({ type: 'pinpoint:compose-save', text: text.trim(), images }),
    );
  /** UC-78: cancelling asks first once something is written; nothing to lose, nothing to ask. */
  const cancel = () =>
    open ? setConfirming(true) : void send({ type: 'pinpoint:compose-cancel' });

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

  const textarea = (
    // The text drawn twice: behind, with mentions in blue; in front, the box itself, its letters
    // transparent, for the caret and the typing. A text box can't color part of its text.
    <div className="relative grid min-w-0 flex-1">
      <div
        ref={backdrop}
        aria-hidden
        className="pointer-events-none absolute inset-0 overflow-hidden leading-5 break-words whitespace-pre-wrap text-slate-900"
      >
        {highlightMentions(text, members)}
      </div>
      <textarea
        {...mentions.textarea}
        rows={1}
        aria-label="Comment"
        placeholder="Add a comment"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onPaste={imgs.onPaste}
        onScroll={(e) =>
          backdrop.current && (backdrop.current.scrollTop = e.currentTarget.scrollTop)
        }
        onKeyDown={(e) => {
          if (mentions.onKeyDown(e) || e.nativeEvent.isComposing) return;
          if (e.key === 'Escape') cancel(); // Esc may close an IME candidate first
          // Enter saves, Shift+Enter starts a new line.
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            submit();
          }
        }}
        className="relative h-5 max-h-[140px] w-full min-w-0 resize-none overflow-y-auto border-0 bg-transparent p-0 leading-5 break-words text-transparent caret-slate-900 outline-none placeholder:text-slate-400"
      />
    </div>
  );
  const sendButton = (
    <button
      type="button"
      aria-label="Save comment"
      disabled={!text.trim()}
      onClick={submit}
      className="grid size-[26px] flex-none cursor-pointer place-items-center rounded-full bg-[#2563eb] text-white disabled:cursor-default disabled:bg-slate-200 disabled:text-slate-400"
    >
      <ArrowUp size={14} strokeWidth={2.5} />
    </button>
  );

  return (
    <div className="flex flex-col gap-1.5 text-sm" {...imgs.drop}>
      <div className="flex items-start gap-2">
        <div className="pp-pop mt-1.5 size-6 flex-none rounded-[50%_50%_50%_0] bg-[#2563eb] shadow-md" />
        {open ? (
          <div className="flex min-w-0 flex-1 flex-col rounded-2xl border-[1.5px] border-[#2563eb] bg-white shadow-lg">
            {imgs.images.length > 0 && (
              <div className="px-3.5 pt-3">
                <PastedImages images={imgs.images} onRemove={imgs.remove} />
              </div>
            )}
            <div className="flex px-3.5 pt-3 pb-4">{textarea}</div>
            <div className="flex items-center gap-1 border-t border-slate-200 px-2 py-1.5">
              <Tool label="Emoji" active={emoji} onPress={() => setEmoji(!emoji)}>
                <Smile size={16} />
              </Tool>
              <Tool
                label="Mention someone"
                onPress={() => insert(text && !/\s$/.test(text) ? ' @' : '@')}
              >
                <AtSign size={16} />
              </Tool>
              <Tool label="Add an image" onPress={() => picker.current?.click()}>
                <ImagePlus size={16} />
              </Tool>
              <span className="ml-auto">{sendButton}</span>
            </div>
            {emoji && (
              <div
                role="listbox"
                aria-label="Emoji"
                className="grid grid-cols-8 gap-0.5 border-t border-slate-200 p-1.5"
              >
                {EMOJI.map((e) => (
                  <button
                    key={e}
                    type="button"
                    role="option"
                    aria-selected={false}
                    className="grid h-7 place-items-center rounded-md text-base hover:bg-slate-100"
                    onMouseDown={(ev) => ev.preventDefault()}
                    onClick={() => (insert(e), setEmoji(false))}
                  >
                    {e}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="flex min-w-0 flex-1 items-end gap-1.5 rounded-[18px] border-[1.5px] border-[#2563eb] bg-white py-[5px] pr-[5px] pl-3.5 shadow-lg">
            <div className="my-[3px] flex min-w-0 flex-1">{textarea}</div>
            {sendButton}
          </div>
        )}
      </div>
      <input
        ref={picker}
        type="file"
        accept={IMAGE_TYPES.join(',')}
        multiple
        hidden
        onChange={(e) => {
          imgs.add([...(e.target.files ?? [])]);
          e.target.value = '';
          box.current?.focus();
        }}
      />
      {imgs.dragging && (
        <div className="ml-8">
          <DropArea />
        </div>
      )}
      {mentions.list && <div className="ml-8">{mentions.list}</div>}
      {imgs.error && (
        <p role="alert" className="ml-[34px] text-xs text-danger">
          {imgs.error}
        </p>
      )}
    </div>
  );
}

/** A tool of the bar: an icon button, its name for screen readers and as a tooltip. */
function Tool({
  label,
  active,
  onPress,
  children,
}: {
  label: string;
  active?: boolean;
  onPress: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      // Keep the focus (and the caret) in the text.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onPress}
      className={`grid size-7 place-items-center rounded-md text-slate-600 hover:bg-slate-100 ${active ? 'bg-slate-100' : ''}`}
    >
      {children}
    </button>
  );
}
