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
import { ArrowUp, AtSign, Check, ImagePlus, Smile, Sparkles, X } from 'lucide-react';
import { Show } from '@/components/Show';
import { tv } from '@/components/ui';

/** The field: one line, or open into a card; inside the comment card, flat, with no border. */
const fieldClass = tv({
  // The same corners empty and open: the first letter changes only the height.
  base: 'flex min-w-0 rounded-(--pp-radius-field)',
  variants: {
    // One line: 40 high, the send button 4 from the edges, the text 12 from the left.
    open: {
      true: 'relative flex-col',
      // 40 high with or without its send button (the empty reply has none).
      false: 'min-h-(--pp-size-field) items-center gap-small py-tiny pr-tiny pl-medium',
    },
    inCard: { true: 'bg-default', false: 'bg-surface shadow-page' },
    edge: { true: 'border border-border' },
  },
});
/** The emoji list: from the field's left; in a card, narrower, from its right, to stay inside. */
const emojiClass = tv({
  base: 'absolute top-full z-20 mt-small',
  variants: { inCard: { true: 'right-0 origin-top-right', false: 'left-0 origin-top-left' } },
});
/** The open card's text: its media follow inside the same padding. */
const textRowClass = tv({
  base: 'flex px-medium pt-medium',
  variants: { media: { true: '', false: 'pb-medium' } },
});
/** The send button: shown only once there is text to send. */
export const sendClass =
  'grid size-(--pp-size-button) flex-none cursor-pointer place-items-center rounded-full bg-accent text-accent-foreground transition-colors hover:bg-accent-hover';
/** A tool of the field's bar (emoji, mention, image): shaded, or white, while its picker is open. */
const toolClass = tv({
  base: 'grid size-(--pp-size-button) place-items-center rounded-full text-foreground transition-colors hover:bg-default-hover',
  variants: {
    active: { true: 'bg-default-hover', white: 'bg-surface hover:bg-surface', false: '' },
  },
});
import { lazy, Suspense, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { highlightMentions, useMentions } from '@/features/board/useMentions';
import { AI, asksAi, withoutAi, type Member } from '@/features/board/mentions';
import { emoticonAt } from './emoticons';
import { DropArea, IMAGE_TYPES, PastedImages, useImageInput } from './PastedImages';
import type { ViewerSource } from './pageViewer';

// Loaded when the picker first opens (MAS-223); its size held meanwhile, so it doesn't jump.
const EmojiList = lazy(() => import('./EmojiList'));

/**
 * Marks a floating part of a frame (here the emoji picker, the card's menus): the frame's height
 * takes it in (see `frameHeight`).
 */
export const FLOATING = 'dropdown-popover';

const NOBODY: Member[] = [];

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
  edge,
  placeholder = i18n.t('capture.add'),
  onSubmit,
  onEscape,
  onCancel,
  onViewer,
  members: team = NOBODY,
  ai = false,
  error,
  kept,
  video,
  source,
}: {
  text: string;
  setText: (t: string) => void;
  /** Who "@" offers: the team of the comment's own session (UC-80). */
  members?: Member[];
  /** She can ask the AI in it: "@AI", or its icon. */
  ai?: boolean;
  /** Why it isn't saved: under the text, inside the field. */
  error?: string;
  /** new: one line until something is written, then send. edit: the card from the start, × ✓. */
  variant: 'new' | 'edit';
  /** Pasted, dropped and picked images (new comments and replies). */
  images?: ReturnType<typeof useImageInput>;
  /** A comment being edited: its screenshot first and its video last, kept, with no ×. */
  kept?: Blob[];
  video?: { file: Blob; poster?: Blob };
  /** What the viewer over the page reads (from the side panel): see PastedImages. */
  source?: ViewerSource;
  /** Inside the comment card: flat, no shadow of its own. */
  inCard?: boolean;
  /** On a page that isn't dimmed: a white box on a white page needs an edge. */
  edge?: boolean;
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
  const members = useMemo(() => (ai ? [AI, ...team] : team), [ai, team]);
  const mentions = useMentions(members, text, setText, box);
  // Open while an image is dragged over it too: the drop area shows inside, on the bar.
  const media = !!(images?.images.length || kept?.length || video);
  // In the comment card, a refused image is said under the field.
  const problem = inCard ? undefined : (error ?? images?.error);
  const open = variant === 'edit' || !!text || media || !!images?.dragging || !!problem;
  const asked = ai && asksAi(text);
  // "@AI" alone asks nothing.
  const ready = !!(ai ? withoutAi(text) : text).trim();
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

  /** A tag at the caret, apart from the word before it. */
  function tag(s: string) {
    const before = text.slice(0, box.current?.selectionStart ?? text.length);
    insert(before && !/\s$/.test(before) ? ` ${s}` : s);
  }

  const textarea = (
    // The text drawn twice: behind, with mentions in blue; in front, the box itself, its letters
    // transparent, for the caret and the typing. Both keep the scrollbar's room, so that a long
    // text breaks its lines at the same places in the two. A text box can't color part of its text.
    <div className="relative -mr-2 grid min-w-0 flex-1">
      <div
        ref={backdrop}
        aria-hidden
        className="pointer-events-none absolute inset-0 overflow-hidden pr-tiny [scrollbar-gutter:stable] leading-5 break-words whitespace-pre-wrap text-foreground"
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
            if (variant === 'edit' || ready) onSubmit();
          }
        }}
        // One line to start, growing with the text: the browser sizes it (field-sizing).
        className="relative field-sizing-content min-h-5 max-h-35 w-full min-w-0 resize-none overflow-y-auto [scrollbar-gutter:stable] border-0 bg-transparent p-0 pr-tiny leading-5 break-words text-transparent caret-foreground outline-none placeholder:text-muted"
      />
    </div>
  );
  // Only once there is something to send: it comes with the first letter (images alone are not
  // enough). The field keeps its height without it, and the text doesn't move when it comes.
  const sendButton = !ready ? null : (
    // Left of the button: the one-line box's frame has no room above or below it.
    <Hint
      plain
      label={i18n.t('field.saveComment')}
      shortcut={inCard ? undefined : i18n.t('field.saveKeys')}
      placement="left"
    >
      <button
        type="button"
        aria-label={i18n.t('field.saveComment')}
        onClick={onSubmit}
        className={sendClass}
      >
        <ArrowUp size={16} />
      </button>
    </Hint>
  );

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1.5 text-sm" {...images?.drop}>
      {/* The one-line field becomes the card, and back, at once: an animation would slide the
          text and the button between their two places while the reviewer types. */}
      <div className={fieldClass({ open, inCard, edge })}>
        {open ? (
          <>
            <div
              className={textRowClass({
                media: media || !!images?.dragging || !!problem || (asked && !ready),
              })}
            >
              {textarea}
            </div>
            {/* Media after the text (MAS-240), at the bottom of the field, right on its bar. */}
            <Show when={media} className="px-medium pt-small pb-medium">
              {images && (
                <PastedImages
                  images={images.images}
                  kept={kept}
                  video={video}
                  source={source}
                  onRemove={images.remove}
                  onViewer={onViewer}
                />
              )}
            </Show>
            <Show when={images?.dragging} className="px-medium pt-small pb-medium">
              <DropArea />
            </Show>
            <Show
              when={problem}
              as="p"
              role="alert"
              className="px-medium pt-tiny pb-medium text-xs text-danger"
            >
              {problem}
            </Show>
            <Show
              when={asked && !ready && !problem}
              as="p"
              role="status"
              className="px-medium pt-tiny pb-medium text-xs text-muted"
            >
              {i18n.t('field.writeFirst')}
            </Show>
            <div className="flex items-center gap-tiny border-t border-border p-tiny">
              <Tool label={i18n.t('field.emoji')} active={emoji} onPress={() => setEmoji(!emoji)}>
                <Smile size={16} />
              </Tool>
              <Tool label={i18n.t('field.mention')} active={mentioning} onPress={() => tag('@')}>
                <AtSign size={16} />
              </Tool>
              {images && (
                <Tool label={i18n.t('field.addImage')} onPress={() => picker.current?.click()}>
                  <ImagePlus size={16} />
                </Tool>
              )}
              {ai && (
                <Tool
                  label={i18n.t('field.askAi')}
                  active={asked}
                  onPress={() => (asked ? setText(withoutAi(text)) : tag('@AI '))}
                >
                  <Sparkles size={16} />
                </Tool>
              )}
              {variant === 'edit' ? (
                <span className="ml-auto flex gap-tiny">
                  <Hint plain label={i18n.t('common.cancel')}>
                    <button
                      type="button"
                      aria-label={i18n.t('common.cancel')}
                      onClick={onCancel}
                      className="grid size-(--pp-size-button) place-items-center rounded-full border border-border bg-surface text-foreground hover:bg-default"
                    >
                      <X size={16} />
                    </button>
                  </Hint>
                  <Hint plain label={i18n.t('common.save')}>
                    <button
                      type="button"
                      aria-label={i18n.t('common.save')}
                      disabled={!text.trim()}
                      onClick={onSubmit}
                      className="grid size-(--pp-size-button) place-items-center rounded-full bg-accent text-accent-foreground transition-colors hover:bg-accent-hover disabled:bg-default-hover disabled:text-muted"
                    >
                      <Check size={16} />
                    </button>
                  </Hint>
                </span>
              ) : (
                <span className="ml-auto flex h-(--pp-size-button)">{sendButton}</span>
              )}
            </div>
            <Show
              when={mentions.list && !emoji}
              data-slot={FLOATING}
              className="absolute top-full left-0 z-20 mt-small w-60 max-w-full origin-top-left"
            >
              {mentions.list}
            </Show>
            <Show
              when={emoji}
              data-slot={FLOATING}
              className={emojiClass({ inCard })}
              // Esc in the picker (its search) closes the picker only, back to the text.
              onKeyDown={(e) => {
                if (e.key !== 'Escape') return;
                e.stopPropagation();
                e.nativeEvent.stopImmediatePropagation();
                setEmoji(false);
                box.current?.focus();
              }}
            >
              <Suspense
                fallback={
                  <div className="h-[300px] w-[296px] max-w-[calc(100vw-48px)] rounded-xl border border-default bg-surface shadow-page" />
                }
              >
                <EmojiList
                  onPick={(e) => {
                    insert(e);
                    setEmoji(false);
                  }}
                />
              </Suspense>
            </Show>
          </>
        ) : (
          <>
            {/* Only moved, never stretched, while the field shrinks back from the card (as the
                card's text row): without it, the one-line text grows and shrinks with the box. */}
            <div className="flex min-w-0 flex-1">{textarea}</div>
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
      <Show when={inCard && images?.error} as="p" role="alert" className="text-xs text-danger">
        {(error) => error}
      </Show>
    </div>
  );
}

/** A tool of the bar: an icon button, its name for screen readers and as a tooltip. */
export function Tool({
  label,
  active,
  onPress,
  children,
}: {
  label: string;
  active?: boolean | 'white';
  onPress: () => void;
  children: ReactNode;
}) {
  return (
    <Hint plain label={label}>
      <button
        type="button"
        aria-label={label}
        aria-pressed={active === undefined ? undefined : !!active}
        // Keep the focus (and the caret) in the text.
        onMouseDown={(e) => e.preventDefault()}
        onClick={onPress}
        className={toolClass({ active: active ?? false })}
      >
        {children}
      </button>
    </Hint>
  );
}
