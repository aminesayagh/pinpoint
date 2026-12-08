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
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTeamMembers } from '@/features/linear/useMentions';
import { matching, memberSerializer } from '@/features/linear/mentions';
import { Mention, MentionsInput, type MentionsInputHandle } from 'react-mentions-ts';
import { Avatar } from '@/components/Avatar';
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
  const field = useRef<MentionsInputHandle>(null);
  const members = useTeamMembers();
  const serializer = useMemo(() => memberSerializer(members), [members]);
  // Open while an image is dragged over it too: the drop area shows inside, on the bar.
  const open = variant === 'edit' || !!text || !!images?.images.length || !!images?.dragging;
  const shadow = inCard ? '' : 'shadow-lg';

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
  /** Puts text at the caret, as if typed (an emoji, the @ button's "@", which opens the list). */
  function insert(s: string) {
    box.current?.focus();
    field.current?.insertText(s);
  }

  const textarea = (
    // react-mentions-ts: the text box, the team members' "@username" drawn in blue behind it, and
    // the list of members under "@" (↑ ↓, Enter or Tab picks, Esc closes; the box's own keys wait
    // while it is open). The text stays plain: "@username", as typed.
    <MentionsInput
      ref={field}
      inputRef={(el) => void (box.current = el as HTMLTextAreaElement | null)}
      value={text}
      onMentionsChange={({ value, trigger }) => {
        // Only while typing a character: a paste or a deletion leaves emoticons as they are.
        const typed =
          trigger.type === 'input' &&
          (trigger.nativeEvent as InputEvent | undefined)?.inputType === 'insertText';
        const swap = typed
          ? emoticonAt(value, box.current?.selectionStart ?? value.length)
          : undefined;
        if (!swap) return setText(value);
        caretAfter.current = swap.caret;
        setText(swap.text);
      }}
      autoResize
      rows={1}
      aria-label={variant === 'edit' ? 'Edit the comment' : placeholder}
      placeholder={placeholder}
      a11ySuggestionsListLabel="Team members"
      onPaste={images?.onPaste}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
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
      className="min-w-0 flex-1"
      classNames={{
        control: 'relative min-w-0 flex-1',
        highlighter: 'leading-5 break-words whitespace-pre-wrap text-slate-900',
        input:
          'max-h-[140px] w-full min-w-0 resize-none overflow-y-auto border-0 bg-transparent p-0 leading-5 break-words text-transparent caret-slate-900 outline-none placeholder:text-slate-400',
      }}
      // Under the field, measured with the frame like the emoji picker.
      customSuggestionsContainer={(list) => (
        <div
          data-slot={FLOATING}
          className="w-72 max-w-full rounded-xl border border-default bg-surface p-1 text-sm shadow-lg"
        >
          {list}
        </div>
      )}
    >
      <Mention
        trigger="@"
        markup={serializer}
        appendSpaceOnAdd
        data={(query) =>
          matching(members, query).map((m) => ({
            id: m.displayName,
            display: `@${m.displayName}`,
            name: m.name,
            avatarUrl: m.avatarUrl,
          }))
        }
        className="rounded bg-[#2563eb]/10 text-[#2563eb]"
        renderSuggestion={(m, _query, _display, _i, focused) => (
          <span
            className={`flex items-center gap-2 rounded-lg px-2 py-1.5 ${focused ? 'bg-default/60' : ''}`}
          >
            <Avatar name={String(m.name)} url={m.avatarUrl as string | undefined} size={22} />
            <span className="truncate text-foreground">{String(m.name)}</span>
            <span className="truncate text-xs text-muted">@{m.id}</span>
          </span>
        )}
      />
    </MentionsInput>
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
        className={
          open
            ? `relative flex min-w-0 flex-col rounded-2xl border-[1.5px] border-[#2563eb] bg-white ${shadow}`
            : `flex min-w-0 items-end gap-1.5 rounded-[18px] border-[1.5px] ${inCard ? 'border-slate-200 bg-slate-100' : `border-[#2563eb] bg-white ${shadow}`} py-[5px] pr-[5px] pl-3.5`
        }
        style={{ borderRadius: open ? 16 : 18 }}
      >
        {open ? (
          <>
            <motion.div
              layout="position"
              className={`flex px-3.5 pt-3 ${images?.images.length || images?.dragging ? 'pb-2' : 'pb-4'}`}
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
        className={`grid size-7 place-items-center rounded-md text-slate-600 transition-colors hover:bg-slate-100 ${active ? 'bg-slate-100' : ''}`}
      >
        {children}
      </button>
    </Hint>
  );
}
