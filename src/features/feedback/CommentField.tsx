// The comment field (board: comment-field, MAS-222): one field for a new comment, in the comment
// box on the page and as the reply field of the comment card, and for editing a comment. A new
// comment starts as one line and opens into a card once something is written: the text, then a
// bar with emoji, mention and image, and the send button. Editing is the same card with × and ✓
// instead. Emoji open in a picker of their own, under the bar, over what is below. What appears
// after a change of state comes in smoothly (Motion), unless the reviewer's system asks for less
// motion (MotionConfig in each frame).
import { fromPage, toPage } from '@/lib/framePort';
import { Hint } from '@/components/IconButton';
import { ArrowUp, AtSign, Check, ImagePlus, Smile, X } from 'lucide-react';
import { EmojiPicker } from 'frimousse';
import { AnimatePresence, motion } from 'motion/react';
import { tv } from '@heroui/react';

/** The field: one line, or open into a card; inside the comment card, flat with no shadow. */
const fieldClass = tv({
  base: 'flex min-w-0 border-[1.5px]',
  variants: {
    open: {
      true: 'relative flex-col rounded-2xl border-[#2563eb] bg-white',
      false: 'items-end gap-1.5 rounded-[18px] py-[5px] pr-[5px] pl-3.5',
    },
    inCard: { true: '', false: 'shadow-lg' },
  },
  compoundVariants: [
    { open: false, inCard: true, class: 'border-slate-200 bg-slate-100' },
    { open: false, inCard: false, class: 'border-[#2563eb] bg-white' },
  ],
});
/** The open card's text: less room under it when media follow. */
const textRowClass = tv({
  base: 'flex px-3.5 pt-3',
  variants: { media: { true: 'pb-2', false: 'pb-4' } },
});
/** A tool of the field's bar (emoji, mention, image): shaded while its picker is open. */
const toolClass = tv({
  base: 'grid size-7 place-items-center rounded-md text-slate-600 transition-colors hover:bg-slate-100',
  variants: { active: { true: 'bg-slate-100', false: '' } },
});
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { highlightMentions, useMentions, useTeamMembers } from '@/features/linear/useMentions';
import { emoticonAt } from './emoticons';
import { DropArea, IMAGE_TYPES, PastedImages, useImageInput } from './PastedImages';

/**
 * Marks a floating part of a frame (here the emoji picker, the card's menus): the frame's height
 * takes it in (see `frameHeight`).
 */
export const FLOATING = 'dropdown-popover';

/** A frame's height: its body, or a floating part that reaches past its bottom. */
export function frameHeight(pad: number) {
  const floating = [...document.querySelectorAll(`[data-slot="${FLOATING}"]`)].map(
    (p) => p.getBoundingClientRect().bottom + pad,
  );
  return Math.ceil(Math.max(document.body.offsetHeight, ...floating));
}

/**
 * While the frame covers the whole window for the image viewer, the page script tells it where it
 * stood: the card or box is drawn there, so it doesn't jump to the window's top left.
 */
let viewerOpen = false;
export function followOffset() {
  fromPage((m) => {
    const o = (m as { pinpointOffset?: { x: number; y: number; width: number } })?.pinpointOffset;
    if (!o) return;
    // Only while this frame asked for the window: an answer may come after it closed.
    const moved = viewerOpen && (o.x || o.y);
    document.body.style.translate = moved ? `${o.x}px ${o.y}px` : '';
    // Its usual width, which the full-window frame would otherwise stretch.
    document.body.style.width = moved ? `${o.width}px` : '';
  });
}

/** The image viewer opened or closed: the frame asks the page for the whole window, or back. */
export function viewerFrame(open: boolean) {
  viewerOpen = open;
  toPage(open ? 'full' : 'fit');
}

/**
 * Floating parts (menus, pickers, lists) don't resize the body: `report` runs once when they come
 * and once their opening animation has ended, however many changes come together.
 */
export function watchFloating(report: () => void) {
  let timer = 0;
  const added = new MutationObserver(() => {
    requestAnimationFrame(report);
    clearTimeout(timer);
    timer = window.setTimeout(report, 250);
  });
  added.observe(document.body, { childList: true, subtree: true });
  return () => {
    added.disconnect();
    clearTimeout(timer);
  };
}

/** How things come in and go: a short fade and rise, the same everywhere. */
export const appear = {
  initial: { opacity: 0, y: -4, scale: 0.98 },
  animate: { opacity: 1, y: 0, scale: 1 },
  exit: { opacity: 0, y: -4, scale: 0.98 },
  transition: { duration: 0.16, ease: [0.2, 0.8, 0.2, 1] as const },
};

export function CommentField({
  text,
  setText,
  variant,
  images,
  inCard = false,
  placeholder = 'Add a comment',
  onSubmit,
  onEscape,
  onCancel,
  onViewer,
}: {
  text: string;
  setText: (t: string) => void;
  /** new: one line until something is written, then send. edit: the card from the start, × ✓. */
  variant: 'new' | 'edit';
  /** Pasted, dropped and picked images (new comments and replies). */
  images?: ReturnType<typeof useImageInput>;
  /** Inside the comment card: flat, no shadow of its own. */
  inCard?: boolean;
  placeholder?: string;
  onSubmit: () => void;
  onEscape: () => void;
  onCancel?: () => void;
  /** The full-screen image viewer opened or closed: the frame may need the whole window. */
  onViewer?: (open: boolean) => void;
}) {
  const [emoji, setEmoji] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const backdrop = useRef<HTMLDivElement>(null);
  const members = useTeamMembers();
  const mentions = useMentions(members, text, setText, box);
  // Open while an image is dragged over it too: the drop area shows inside, on the bar.
  const open = variant === 'edit' || !!text || !!images?.images.length || !!images?.dragging;
  // One floating list at a time: the mention list coming closes the emoji picker, and while the
  // emoji picker is open the mention list waits (its keys too).
  const mentioning = !!mentions.list;
  const [wasMentioning, setWasMentioning] = useState(mentioning);
  if (mentioning !== wasMentioning) {
    setWasMentioning(mentioning);
    if (mentioning) setEmoji(false);
  }

  // Opening into the card, or back to one line once emptied, draws the text field anew: keep the
  // focus and the caret at the end. Not on the first drawing: an empty field keeps its place.
  const wasOpen = useRef(open);
  useLayoutEffect(() => {
    const changed = wasOpen.current !== open;
    wasOpen.current = open;
    const t = box.current;
    if (!t || document.activeElement === t) return;
    if (!changed && variant === 'new') return;
    t.focus();
    t.setSelectionRange(t.value.length, t.value.length);
  }, [open, variant]);
  // After an emoticon became its emoji: the caret right after it, before the next key lands.
  const caretAfter = useRef<number>(undefined);
  useLayoutEffect(() => {
    if (caretAfter.current === undefined) return;
    box.current?.setSelectionRange(caretAfter.current, caretAfter.current);
    caretAfter.current = undefined;
  }, [text]);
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
        ref={box}
        rows={1}
        aria-label={variant === 'edit' ? 'Edit the comment' : placeholder}
        placeholder={placeholder}
        value={text}
        onChange={(e) => {
          const t = e.target;
          // Only while typing a character: a paste or a deletion leaves emoticons as they are.
          const typed = (e.nativeEvent as InputEvent).inputType === 'insertText';
          const swap = typed ? emoticonAt(t.value, t.selectionStart) : undefined;
          if (!swap) return setText(t.value);
          caretAfter.current = swap.caret;
          setText(swap.text);
        }}
        onPaste={images?.onPaste}
        onScroll={(e) =>
          backdrop.current && (backdrop.current.scrollTop = e.currentTarget.scrollTop)
        }
        onKeyDown={(e) => {
          if ((!emoji && mentions.onKeyDown(e)) || e.nativeEvent.isComposing) return;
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
    // Left of the button: the one-line box's frame has no room above or below it.
    <Hint plain label="Save comment" placement="left">
      <button
        type="button"
        aria-label="Save comment"
        disabled={!text.trim()}
        onClick={onSubmit}
        className="grid size-[26px] flex-none cursor-pointer place-items-center rounded-full bg-[#2563eb] text-white transition-colors disabled:cursor-default disabled:bg-slate-200 disabled:text-slate-400"
      >
        <ArrowUp size={14} strokeWidth={2.5} />
      </button>
    </Hint>
  );

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1.5 text-sm" {...images?.drop}>
      {/* The one-line field opens into the card: Motion carries the change of size. */}
      <motion.div
        layout
        transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
        className={fieldClass({ open, inCard })}
        style={{ borderRadius: open ? 16 : 18 }}
      >
        {open ? (
          <>
            <motion.div
              layout="position"
              className={textRowClass({ media: !!(images?.images.length || images?.dragging) })}
            >
              {textarea}
            </motion.div>
            {/* Media after the text (MAS-240), at the bottom of the field, right on its bar. */}
            <AnimatePresence initial={false}>
              {!!images?.images.length && (
                <motion.div key="images" className="px-3.5 pb-2" {...appear}>
                  <PastedImages
                    images={images.images}
                    onRemove={images.remove}
                    onViewer={onViewer}
                  />
                </motion.div>
              )}
              {images?.dragging && (
                <motion.div key="drop" className="px-3.5 pb-2" {...appear}>
                  <DropArea />
                </motion.div>
              )}
            </AnimatePresence>
            <motion.div
              className="flex items-center gap-1 border-t border-slate-200 px-2 py-1.5"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.18, delay: 0.05 }}
            >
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
                  <Hint plain label="Cancel">
                    <button
                      type="button"
                      aria-label="Cancel"
                      onClick={onCancel}
                      className="grid size-[26px] place-items-center rounded-md border border-slate-300 text-slate-700 hover:bg-slate-100"
                    >
                      <X size={14} />
                    </button>
                  </Hint>
                  <Hint plain label="Save">
                    <button
                      type="button"
                      aria-label="Save"
                      disabled={!text.trim()}
                      onClick={onSubmit}
                      className="grid size-[26px] place-items-center rounded-full bg-[#2563eb] text-white transition-colors disabled:bg-slate-200 disabled:text-slate-400"
                    >
                      <Check size={14} strokeWidth={2.5} />
                    </button>
                  </Hint>
                </span>
              ) : (
                <span className="ml-auto">{sendButton}</span>
              )}
            </motion.div>
            <AnimatePresence>
              {mentions.list && !emoji && (
                <motion.div
                  key="mentions"
                  data-slot={FLOATING}
                  className="absolute top-full left-0 z-20 mt-1 w-72 max-w-full origin-top-left"
                  {...appear}
                >
                  {mentions.list}
                </motion.div>
              )}
              {emoji && (
                <motion.div
                  key="emoji"
                  data-slot={FLOATING}
                  className="absolute top-full left-0 z-20 mt-1 origin-top-left"
                  // Esc in the picker (its search) closes the picker only, back to the text.
                  onKeyDown={(e) => {
                    if (e.key !== 'Escape') return;
                    e.stopPropagation();
                    e.nativeEvent.stopImmediatePropagation();
                    setEmoji(false);
                    box.current?.focus();
                  }}
                  {...appear}
                >
                  <Emoji
                    onPick={(e) => {
                      insert(e);
                      setEmoji(false);
                    }}
                  />
                </motion.div>
              )}
            </AnimatePresence>
          </>
        ) : (
          <>
            <div className="my-[3px] flex min-w-0 flex-1">{textarea}</div>
            {sendButton}
          </>
        )}
      </motion.div>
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
      <AnimatePresence initial={false}>
        {images?.error && (
          <motion.p key="error" role="alert" className="text-xs text-danger" {...appear}>
            {images.error}
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  );
}

/**
 * Every emoji, with a search (Frimousse). Its emoji list comes from a public CDN the first time it
 * opens; until then it says so.
 */
function Emoji({ onPick }: { onPick: (emoji: string) => void }) {
  return (
    <EmojiPicker.Root
      columns={8}
      onEmojiSelect={({ emoji }) => onPick(emoji)}
      // Keep the caret in the text: the picker's own search takes the focus only when clicked.
      className="isolate flex h-[300px] w-[296px] max-w-[calc(100vw-48px)] flex-col rounded-xl border border-slate-200 bg-white shadow-lg"
    >
      <EmojiPicker.Search
        placeholder="Search emoji"
        className="z-10 mx-2 mt-2 appearance-none rounded-lg bg-slate-100 px-2.5 py-1.5 text-sm outline-none placeholder:text-slate-400 focus:ring-2 focus:ring-[#2563eb]/40"
      />
      <EmojiPicker.Viewport className="relative flex-1 outline-hidden">
        <EmojiPicker.Loading className="absolute inset-0 flex items-center justify-center text-xs text-slate-400">
          Loading emoji…
        </EmojiPicker.Loading>
        <EmojiPicker.Empty className="absolute inset-0 flex items-center justify-center text-xs text-slate-400">
          No emoji found.
        </EmojiPicker.Empty>
        <EmojiPicker.List
          className="pb-1.5 select-none"
          components={{
            CategoryHeader: ({ category, ...props }) => (
              <div
                className="bg-white px-3 pt-3 pb-1.5 text-xs font-medium text-slate-500"
                {...props}
              >
                {category.label}
              </div>
            ),
            Row: ({ children, ...props }) => (
              <div className="scroll-my-1.5 px-1.5" {...props}>
                {children}
              </div>
            ),
            Emoji: ({ emoji, ...props }) => (
              <button
                className="flex size-8 items-center justify-center rounded-md text-lg data-[active]:bg-slate-100"
                onMouseDown={(e) => e.preventDefault()}
                {...props}
              >
                {emoji.emoji}
              </button>
            ),
          }}
        />
      </EmojiPicker.Viewport>
    </EmojiPicker.Root>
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
    <Hint plain label={label}>
      <button
        type="button"
        aria-label={label}
        aria-pressed={active}
        // Keep the focus (and the caret) in the text.
        onMouseDown={(e) => e.preventDefault()}
        onClick={onPress}
        className={toolClass({ active: !!active })}
      >
        {children}
      </button>
    </Hint>
  );
}
