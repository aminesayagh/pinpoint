// The comment field (board: comment-field, MAS-222): one field for a new comment, in the comment
// box on the page, and for editing a comment, in the comment card. A new comment starts as one
// line and opens into a card once something is written: the text, then a bar with emoji, mention
// and image, and the send button. Editing is the same card with × and ✓ instead. Emoji open in a
// dropdown of their own, under the bar, over what is below.
import { ArrowUp, AtSign, Check, ImagePlus, Smile, X } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { highlightMentions, useMentions, useTeamMembers } from '@/features/linear/useMentions';
import { DropArea, IMAGE_TYPES, PastedImages, useImageInput } from './PastedImages';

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

/**
 * Marks a floating part of a frame (here the emoji dropdown, the card's menus): the frame's
 * height takes it in (see `frameHeight`).
 */
export const FLOATING = 'dropdown-popover';

/** A frame's height: its body, or a floating part that reaches past its bottom. */
export function frameHeight(pad: number) {
  const floating = [...document.querySelectorAll(`[data-slot="${FLOATING}"]`)].map(
    (p) => p.getBoundingClientRect().bottom + pad,
  );
  return Math.ceil(Math.max(document.body.offsetHeight, ...floating));
}

export function CommentField({
  text,
  setText,
  variant,
  images,
  onSubmit,
  onEscape,
  onCancel,
}: {
  text: string;
  setText: (t: string) => void;
  /** new: one line until something is written, then send. edit: the card from the start, × ✓. */
  variant: 'new' | 'edit';
  /** Pasted, dropped and picked images (new comments only). */
  images?: ReturnType<typeof useImageInput>;
  onSubmit: () => void;
  onEscape: () => void;
  onCancel?: () => void;
}) {
  const [emoji, setEmoji] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const backdrop = useRef<HTMLDivElement>(null);
  const members = useTeamMembers();
  const mentions = useMentions(members, text, setText, box);
  const open = variant === 'edit' || !!text || !!images?.images.length;

  // Opening into the card draws the text field anew: keep the focus and the caret at the end.
  useLayoutEffect(() => {
    const t = box.current;
    if (!t || document.activeElement === t) return;
    t.focus();
    t.setSelectionRange(t.value.length, t.value.length);
  }, [open]);
  // One line to start, growing with the text.
  useLayoutEffect(() => {
    const t = box.current;
    if (!t) return;
    t.style.height = '20px';
    t.style.height = `${t.scrollHeight}px`;
  }, [text, open]);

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
        aria-label={variant === 'edit' ? 'Edit the comment' : 'Comment'}
        placeholder="Add a comment"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onPaste={images?.onPaste}
        onScroll={(e) =>
          backdrop.current && (backdrop.current.scrollTop = e.currentTarget.scrollTop)
        }
        onKeyDown={(e) => {
          if (mentions.onKeyDown(e) || e.nativeEvent.isComposing) return;
          if (e.key === 'Escape') {
            e.stopPropagation(); // the field's own Esc, not the card's
            if (emoji) setEmoji(false);
            else onEscape();
          }
          // Enter saves, Shift+Enter starts a new line.
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            onSubmit();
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
      onClick={onSubmit}
      className="grid size-[26px] flex-none cursor-pointer place-items-center rounded-full bg-[#2563eb] text-white disabled:cursor-default disabled:bg-slate-200 disabled:text-slate-400"
    >
      <ArrowUp size={14} strokeWidth={2.5} />
    </button>
  );

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1.5 text-sm" {...images?.drop}>
      {open ? (
        <div className="relative flex min-w-0 flex-col rounded-2xl border-[1.5px] border-[#2563eb] bg-white shadow-lg">
          {!!images?.images.length && (
            <div className="px-3.5 pt-3">
              <PastedImages images={images.images} onRemove={images.remove} />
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
            {images && (
              <Tool label="Add an image" onPress={() => picker.current?.click()}>
                <ImagePlus size={16} />
              </Tool>
            )}
            {variant === 'edit' ? (
              <span className="ml-auto flex gap-1.5">
                <button
                  type="button"
                  aria-label="Cancel"
                  title="Cancel"
                  onClick={onCancel}
                  className="grid size-[26px] place-items-center rounded-md border border-slate-300 text-slate-700 hover:bg-slate-100"
                >
                  <X size={14} />
                </button>
                <button
                  type="button"
                  aria-label="Save"
                  title="Save"
                  disabled={!text.trim()}
                  onClick={onSubmit}
                  className="grid size-[26px] place-items-center rounded-full bg-[#2563eb] text-white disabled:bg-slate-200 disabled:text-slate-400"
                >
                  <Check size={14} strokeWidth={2.5} />
                </button>
              </span>
            ) : (
              <span className="ml-auto">{sendButton}</span>
            )}
          </div>
          {emoji && (
            <div
              role="listbox"
              aria-label="Emoji"
              data-slot={FLOATING}
              className="absolute top-full left-0 z-20 mt-1 grid w-72 grid-cols-8 gap-0.5 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg"
            >
              {EMOJI.map((e) => (
                <button
                  key={e}
                  type="button"
                  role="option"
                  aria-selected={false}
                  className="grid h-8 place-items-center rounded-md text-base hover:bg-slate-100"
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
        <div className="flex min-w-0 items-end gap-1.5 rounded-[18px] border-[1.5px] border-[#2563eb] bg-white py-[5px] pr-[5px] pl-3.5 shadow-lg">
          <div className="my-[3px] flex min-w-0 flex-1">{textarea}</div>
          {sendButton}
        </div>
      )}
      {images && (
        <input
          ref={picker}
          type="file"
          accept={IMAGE_TYPES.join(',')}
          multiple
          hidden
          onChange={(e) => {
            images.add([...(e.target.files ?? [])]);
            e.target.value = '';
            box.current?.focus();
          }}
        />
      )}
      {images?.dragging && <DropArea />}
      {mentions.list}
      {images?.error && (
        <p role="alert" className="text-xs text-danger">
          {images.error}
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
