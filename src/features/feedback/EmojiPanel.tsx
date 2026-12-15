// The emoji picker of the comment field (MAS-222), in a file of its own: CommentField loads it on
// the first click of its emoji button (MAS-226).
import { EmojiPicker } from 'frimousse';
import { PANEL } from './CommentField';

/**
 * Every emoji, with a search (Frimousse). Its emoji list ships with the extension
 * (/emojibase, see wxt.config.ts), so no download from a public CDN.
 */
export default function EmojiPanel({ onPick }: { onPick: (emoji: string) => void }) {
  return (
    <EmojiPicker.Root
      columns={8}
      // The frame is an extension page: its origin is the extension's.
      emojibaseUrl={`${location.origin}/emojibase`}
      onEmojiSelect={({ emoji }) => onPick(emoji)}
      // Keep the caret in the text: the picker's own search takes the focus only when clicked.
      className={PANEL}
    >
      <EmojiPicker.Search
        placeholder="Search emoji"
        className="z-10 mx-2 mt-2 appearance-none rounded-lg bg-default px-2.5 py-1.5 text-sm outline-none placeholder:text-muted focus:ring-2 focus:ring-[#2563eb]/40"
      />
      <EmojiPicker.Viewport className="relative flex-1 outline-hidden">
        <EmojiPicker.Loading className="absolute inset-0 flex items-center justify-center text-xs text-muted">
          Loading emoji…
        </EmojiPicker.Loading>
        <EmojiPicker.Empty className="absolute inset-0 flex items-center justify-center text-xs text-muted">
          No emoji found.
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
