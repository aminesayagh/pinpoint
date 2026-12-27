// The chat's field (design: Message field, F01 to F08), always at the bottom of the panel. Its bar
// has three icons: tag a client, stories, add an image. At the right, one round button at most:
// Send once something is written, or Stop while a story runs. "@" opens the list of clients over
// it. A comment opened in a plan is attached above the text: the message is then about it.
import { i18n } from '#i18n';
import { ArrowUp, AtSign, ImagePlus, Route, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { Hint, IconButton } from '@/components/IconButton';
import { useAtList } from '@/features/board/useMentions';
import { sendClass, Tool } from '@/features/feedback/CommentField';
import {
  DropArea,
  IMAGE_TYPES,
  PastedImages,
  type useImageInput,
} from '@/features/feedback/PastedImages';
import { ClientList } from './ClientList';
import { ClientTag, Quote, type Client } from './Message';
import { StoryList, type Story } from './StoryList';

/** Letters without accents or capitals: "etu" finds "Étudiante". */
const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function MessageField({
  text,
  setText,
  images,
  clients,
  tagged,
  onTag,
  onNewClient,
  stories,
  onStory,
  onNewStory,
  asked,
  quote,
  onDetach,
  onSend,
  onStop,
}: {
  text: string;
  setText: (text: string) => void;
  images: ReturnType<typeof useImageInput>;
  /** All the reviewer's clients: "@" lists them. */
  clients: Client[];
  /** The client the message is for. */
  tagged?: Client;
  onTag: (client?: Client) => void;
  onNewClient: () => void;
  /** Those started on the page she sees: the stories icon lists them. */
  stories: Story[];
  /** Shows a story's plan. */
  onStory: (id: string) => void;
  onNewStory: () => void;
  /** Whose question waits for an answer: the empty field says so. */
  asked?: 'ai' | 'client';
  /** The comment attached to the message, and what removes it. */
  quote?: string;
  onDetach?: () => void;
  onSend: () => void;
  /** Set while a story runs. */
  onStop?: () => void;
}) {
  const box = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const whole = useRef<HTMLDivElement>(null);
  const [storiesOpen, setStoriesOpen] = useState(false);
  /** The text without the "@letters" that opened the list. */
  const without = (at: { start: number }, caret: number) =>
    text.slice(0, at.start) + text.slice(caret).replace(/^ /, '');
  const list = useAtList<Client | null>(
    text,
    box,
    // "New client" (null) is always there, the last.
    (query) => [
      ...clients.filter((c) =>
        plain(c.name)
          .split(/\s+/)
          .some((word) => word.startsWith(plain(query))),
      ),
      null,
    ],
    (client, at, caret) => {
      setText(without(at, caret));
      if (client) onTag(client);
      else onNewClient();
      return at.start;
    },
  );
  const hint = quote
    ? i18n.t('chat.askClient')
    : asked === 'ai'
      ? i18n.t('chat.answer')
      : asked === 'client'
        ? i18n.t('chat.writeStory')
        : i18n.t('chat.ask');
  const canSend = !!text.trim() && !list.open;

  /** The @ icon: types "@" at the caret, or takes it back while the list is open. */
  function toggleList() {
    const t = box.current;
    const caret = t?.selectionStart ?? text.length;
    const [next, to] = list.open
      ? [without({ start: caret - list.query!.length - 1 }, caret), caret - list.query!.length - 1]
      : (() => {
          const at = text.slice(0, caret) && !/\s$/.test(text.slice(0, caret)) ? ' @' : '@';
          return [text.slice(0, caret) + at + text.slice(caret), caret + at.length] as const;
        })();
    setText(next);
    requestAnimationFrame(() => {
      t?.focus();
      t?.setSelectionRange(to, to);
      list.track();
    });
  }

  return (
    <div ref={whole} className="relative text-sm" {...images.drop}>
      {list.open && (
        <div className="absolute inset-x-0 bottom-full z-20 mb-small">
          <ClientList
            id={list.id}
            clients={list.found.filter((c) => c !== null)}
            noMatch={!!list.query && list.found.length === 1}
            active={list.active}
            onActive={list.setIndex}
            onPick={(c) => list.pick(c ?? null)}
          />
        </div>
      )}
      <StoryList
        field={whole}
        open={storiesOpen}
        onOpen={setStoriesOpen}
        stories={stories}
        onPick={onStory}
        onNew={onNewStory}
      />
      <div className="flex flex-col rounded-(--pp-radius-field) bg-default">
        {quote && (
          <div className="group relative flex h-(--pp-size-button) items-center gap-small pl-medium pr-medium hover:pr-0 has-focus-visible:pr-0">
            <Quote inField className="flex-1">
              {quote}
            </Quote>
            {/* Out of the line until the mouse or the keyboard is on it: the text keeps its width. */}
            <span className="absolute right-0 opacity-0 group-hover:static group-hover:opacity-100 has-focus-visible:static has-focus-visible:opacity-100">
              <IconButton label={i18n.t('chat.detach')} onPress={onDetach}>
                <X size={16} />
              </IconButton>
            </span>
          </div>
        )}
        <div className="flex flex-col gap-tiny p-medium">
          {tagged && <ClientTag className="bg-surface">{tagged.name}</ClientTag>}
          <textarea
            {...list.textarea}
            rows={1}
            aria-label={hint}
            placeholder={hint}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onPaste={images.onPaste}
            onKeyDown={(e) => {
              if (list.onKeyDown(e) || e.nativeEvent.isComposing) return;
              // Enter sends, Shift+Enter starts a new line.
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                if (canSend) onSend();
              }
              // At the start of the text, Backspace takes the client off, as it would a word.
              const t = e.currentTarget;
              if (e.key === 'Backspace' && tagged && !t.selectionStart && !t.selectionEnd)
                onTag(undefined);
            }}
            className="field-sizing-content max-h-35 min-h-5 w-full resize-none overflow-y-auto border-0 bg-transparent p-0 leading-5 break-words outline-none placeholder:text-muted"
          />
          {images.images.length > 0 && (
            <div className="flex pt-tiny">
              <PastedImages images={images.images} onRemove={images.remove} />
            </div>
          )}
          {images.dragging && <DropArea />}
        </div>
        <div className="flex items-center gap-tiny border-t border-border p-tiny">
          <Tool label={i18n.t('chat.tagClient')} active={list.open && 'white'} onPress={toggleList}>
            <AtSign size={16} />
          </Tool>
          {/* ponytail: a stand-in, until the icons are chosen */}
          <Tool
            label={i18n.t('chat.stories')}
            active={storiesOpen && 'white'}
            onPress={() => {
              // One list at a time: the "@letters" go with theirs.
              const caret = box.current?.selectionStart ?? 0;
              if (list.open) setText(without({ start: caret - list.query!.length - 1 }, caret));
              setStoriesOpen(true);
            }}
          >
            <Route size={16} />
          </Tool>
          <Tool label={i18n.t('field.addImage')} onPress={() => picker.current?.click()}>
            <ImagePlus size={16} />
          </Tool>
          <span className="ml-auto flex h-(--pp-size-button)">
            {canSend ? (
              <Hint plain label={i18n.t('chat.send')}>
                <button
                  type="button"
                  aria-label={i18n.t('chat.send')}
                  onClick={onSend}
                  className={sendClass}
                >
                  <ArrowUp size={16} />
                </button>
              </Hint>
            ) : (
              onStop &&
              !list.open && (
                <Hint plain label={i18n.t('chat.stop')}>
                  <button
                    type="button"
                    aria-label={i18n.t('chat.stop')}
                    onClick={onStop}
                    className="grid size-(--pp-size-button) flex-none cursor-pointer place-items-center rounded-full bg-foreground hover:bg-foreground/85"
                  >
                    <span className="size-2.5 rounded-[2px] bg-background" />
                  </button>
                </Hint>
              )
            )}
          </span>
        </div>
      </div>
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
      {images.error && (
        <p role="alert" className="pt-tiny text-xs text-danger">
          {images.error}
        </p>
      )}
    </div>
  );
}
