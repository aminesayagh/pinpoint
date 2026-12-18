// The comment field (board: comment-field, MAS-222): one field for a new comment, in the comment
// box on the page and as the reply field of the comment card, and for editing a comment. A new
// comment starts as one line and opens into a card once something is written: the text, then a
// bar with emoji, mention and image, and the send button. Editing is the same card with × and ✓
// instead. Emoji open in a picker of their own, under the bar, over what is below. What appears
// after a change of state comes in smoothly (Motion), unless the reviewer's system asks for less
// motion (MotionConfig in each frame).
import { i18n } from '#i18n';
import { fromPage, toPage } from '@/lib/framePort';
import { Hint } from '@/components/IconButton';
import { ArrowUp, AtSign, Check, ImagePlus, Smile, X } from 'lucide-react';
import { EmojiPicker } from 'frimousse';
import { Show } from '@/components/Show';
import { tv } from '@/components/ui';

/** The field: one line, or open into a card; inside the comment card, flat with no shadow. */
const fieldClass = tv({
  // The same corners empty and open: the first letter changes only the height.
  base: 'flex min-w-0 rounded-[18px] border-[1.5px]',
  variants: {
    open: {
      true: 'relative flex-col',
      false: 'items-end gap-1.5 py-[7px] pr-[7px] pl-3.5',
    },
    inCard: { true: '', false: 'shadow-lg' },
  },
  // Inside the comment card, grey whether empty or open: typing changes only the height.
  compoundVariants: [
    { inCard: true, class: 'border-default bg-default' },
    { inCard: false, class: 'border-[#2563eb] bg-surface' },
  ],
});
/** The open card's text: less room under it when media follow. */
const textRowClass = tv({
  base: 'flex px-3.5 pt-3',
  variants: { media: { true: 'pb-2', false: 'pb-4' } },
});
/**
 * The send button. Larger in the one-line field: with 7px around it and the text centered beside
 * it, the text starts 12px from the top, as in the card (pt-3): the first letter doesn't move it.
 */
const sendClass = tv({
  base: 'grid flex-none cursor-pointer place-items-center rounded-full bg-[#2563eb] text-white transition-colors disabled:cursor-default disabled:bg-default disabled:text-muted',
  variants: { open: { true: 'size-[26px]', false: 'size-[30px]' } },
});
/** A tool of the field's bar (emoji, mention, image): shaded while its picker is open. */
const toolClass = tv({
  base: 'grid size-7 place-items-center rounded-md text-muted transition-colors hover:bg-default',
  variants: { active: { true: 'bg-default', false: '' } },
});
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { highlightMentions, useMentions } from '@/features/linear/useMentions';
import type { Member } from '@/features/linear/mentions';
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
    // MAS-223: the frame is kept for the next box or card: it starts without the viewer's offset.
    if (m === 'pinpointReset') {
      viewerOpen = false;
      document.body.style.translate = document.body.style.width = '';
      return;
    }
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

export function CommentField({
  text,
  setText,
  variant,
  images,
  inCard = false,
  placeholder = i18n.t('capture.add'),
  onSubmit,
  onEscape,
  onCancel,
  onViewer,
  members = [],
}: {
  text: string;
  setText: (t: string) => void;
  /** Who "@" offers: the team of the comment's own session (UC-80). */
  members?: Member[];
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
        className="pointer-events-none absolute inset-0 overflow-hidden leading-5 break-words whitespace-pre-wrap text-foreground"
      >
        {highlightMentions(text, members)}
      </div>
      <textarea
        {...mentions.textarea}
        ref={box}
        rows={1}
        aria-label={variant === 'edit' ? i18n.t('field.edit') : placeholder}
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
        // One line to start, growing with the text: the browser sizes it (field-sizing).
        className="relative field-sizing-content min-h-5 max-h-[140px] w-full min-w-0 resize-none overflow-y-auto border-0 bg-transparent p-0 leading-5 break-words text-transparent caret-foreground outline-none placeholder:text-muted"
      />
    </div>
  );
  const sendButton = (
    // Left of the button: the one-line box's frame has no room above or below it.
    <Hint plain label={i18n.t('field.saveComment')} placement="left">
      <button
        type="button"
        aria-label={i18n.t('field.saveComment')}
        disabled={!text.trim()}
        onClick={onSubmit}
        className={sendClass({ open })}
      >
        <ArrowUp size={14} strokeWidth={2.5} />
      </button>
    </Hint>
  );

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1.5 text-sm" {...images?.drop}>
      {/* The one-line field becomes the card, and back, at once: an animation would slide the
          text and the button between their two places while the reviewer types. */}
      <div className={fieldClass({ open, inCard })}>
        {open ? (
          <>
            <div className={textRowClass({ media: !!(images?.images.length || images?.dragging) })}>
              {textarea}
            </div>
            {/* Media after the text (MAS-240), at the bottom of the field, right on its bar. */}
            <Show when={!!images?.images.length} className="px-3.5 pb-2">
              {images && (
                <PastedImages images={images.images} onRemove={images.remove} onViewer={onViewer} />
              )}
            </Show>
            <Show when={images?.dragging} className="px-3.5 pb-2">
              <DropArea />
            </Show>
            <div className="flex items-center gap-1 border-t border-default px-2 py-1.5">
              <Tool label={i18n.t('field.emoji')} active={emoji} onPress={() => setEmoji(!emoji)}>
                <Smile size={16} />
              </Tool>
              <Tool
                label={i18n.t('field.mention')}
                onPress={() => insert(text && !/\s$/.test(text) ? ' @' : '@')}
              >
                <AtSign size={16} />
              </Tool>
              {images && (
                <Tool label={i18n.t('field.addImage')} onPress={() => picker.current?.click()}>
                  <ImagePlus size={16} />
                </Tool>
              )}
              {variant === 'edit' ? (
                <span className="ml-auto flex gap-1.5">
                  <Hint plain label={i18n.t('common.cancel')}>
                    <button
                      type="button"
                      aria-label={i18n.t('common.cancel')}
                      onClick={onCancel}
                      className="grid size-[26px] place-items-center rounded-md border border-default text-foreground hover:bg-default"
                    >
                      <X size={14} />
                    </button>
                  </Hint>
                  <Hint plain label={i18n.t('common.save')}>
                    <button
                      type="button"
                      aria-label={i18n.t('common.save')}
                      disabled={!text.trim()}
                      onClick={onSubmit}
                      className="grid size-[26px] place-items-center rounded-full bg-[#2563eb] text-white transition-colors disabled:bg-default disabled:text-muted"
                    >
                      <Check size={14} strokeWidth={2.5} />
                    </button>
                  </Hint>
                </span>
              ) : (
                <span className="ml-auto">{sendButton}</span>
              )}
            </div>
            <Show
              when={mentions.list && !emoji}
              data-slot={FLOATING}
              className="absolute top-full left-0 z-20 mt-1 w-72 max-w-full origin-top-left"
            >
              {mentions.list}
            </Show>
            <Show
              when={emoji}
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
            >
              <Emoji
                onPick={(e) => {
                  insert(e);
                  setEmoji(false);
                }}
              />
            </Show>
          </>
        ) : (
          <>
            {/* Only moved, never stretched, while the field shrinks back from the card (as the
                card's text row): without it, the one-line text grows and shrinks with the box. */}
            <div className="my-[5px] flex min-w-0 flex-1">{textarea}</div>
            {sendButton}
          </>
        )}
      </div>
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
      <Show when={images?.error} as="p" role="alert" className="text-xs text-danger">
        {(error) => error}
      </Show>
    </div>
  );
}

/**
 * Every emoji, with a search (Frimousse). Its emoji list ships with the extension
 * (/emojibase, see wxt.config.ts), so no download from a public CDN.
 */
function Emoji({ onPick }: { onPick: (emoji: string) => void }) {
  return (
    <EmojiPicker.Root
      columns={8}
      // The frame is an extension page: its origin is the extension's.
      emojibaseUrl={`${location.origin}/emojibase`}
      onEmojiSelect={({ emoji }) => onPick(emoji)}
      // Keep the caret in the text: the picker's own search takes the focus only when clicked.
      className="isolate flex h-[300px] w-[296px] max-w-[calc(100vw-48px)] flex-col rounded-xl border border-default bg-surface shadow-lg"
    >
      <EmojiPicker.Search
        placeholder={i18n.t('field.searchEmoji')}
        className="z-10 mx-2 mt-2 appearance-none rounded-lg bg-default px-2.5 py-1.5 text-sm outline-none placeholder:text-muted focus:ring-2 focus:ring-[#2563eb]/40"
      />
      <EmojiPicker.Viewport className="relative flex-1 outline-hidden">
        <EmojiPicker.Loading className="absolute inset-0 flex items-center justify-center text-xs text-muted">
          {i18n.t('field.loadingEmoji')}
        </EmojiPicker.Loading>
        <EmojiPicker.Empty className="absolute inset-0 flex items-center justify-center text-xs text-muted">
          {i18n.t('field.noEmoji')}
        </EmojiPicker.Empty>
        <EmojiPicker.List
          className="pb-1.5 select-none"
          components={{
            CategoryHeader: ({ category, ...props }) => (
              <div
                className="bg-surface px-3 pt-3 pb-1.5 text-xs font-medium text-muted"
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
                className="flex size-8 items-center justify-center rounded-md text-lg data-[active]:bg-default"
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
