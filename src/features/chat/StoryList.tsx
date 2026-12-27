// The stories started on the page she sees (design: List of stories, S01 to S05), opened over the
// message field by its stories icon. A click shows a story's plan, where Run again, Edit and
// Delete are: the list has no action of its own but "New story".
import { i18n } from '#i18n';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { Dropdown, Separator, Tooltip, tv } from '@/components/ui';
import { shortDate } from '@/lib/time';
import { Row } from './ClientList';
import type { Client } from './Message';
import { Mark } from './StoryCard';

export type Story = {
  id: string;
  /** What the client came to do, in one sentence. */
  text: string;
  client: Client;
  /** When it last ran. */
  at: string;
  running?: boolean;
};

const day = (at: string) => {
  const date = new Date(at);
  return date.toDateString() === new Date().toDateString()
    ? i18n.t('story.today')
    : shortDate(date);
};

const itemClass = tv({
  base: 'block shrink-0 rounded-(--pp-radius-field) p-0',
  // Gray, yet still reached by the mouse and the keyboard: its tooltip says why.
  variants: {
    off: { true: 'cursor-default data-focused:bg-transparent data-hovered:bg-transparent' },
  },
});

/** Shown over `target` a moment after `on`: the menu gives its rows no tooltip of their own. */
function Why({
  on,
  target,
  needed = () => true,
  children,
}: {
  on: boolean;
  target: RefObject<HTMLElement | null>;
  needed?: () => boolean;
  children: string;
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!on) return;
    const timer = setTimeout(() => setOpen(needed()), 300);
    return () => (clearTimeout(timer), setOpen(false));
  }, [on]); // eslint-disable-line react-hooks/exhaustive-deps -- measured once, when it shows
  return (
    <Tooltip isOpen={open}>
      <Tooltip.Content triggerRef={target} className="break-words">
        {children}
      </Tooltip.Content>
    </Tooltip>
  );
}

function StoryRow({ story, on }: { story: Story; on: boolean }) {
  const row = useRef<HTMLSpanElement>(null);
  const title = useRef<HTMLSpanElement>(null);
  return (
    <span ref={row} className="block">
      <Row
        picture={story.client}
        title={story.text}
        titleRef={title}
        line={`${story.client.name} · ${day(story.at)}`}
        after={story.running && <Mark state="doing" />}
      />
      <Why
        on={on}
        target={row}
        needed={() => !!title.current && title.current.scrollWidth > title.current.clientWidth}
      >
        {story.text}
      </Why>
    </span>
  );
}

function NewStory({ on, off }: { on: boolean; off: boolean }) {
  const row = useRef<HTMLSpanElement>(null);
  return (
    <span ref={row} className="block">
      <Row title={i18n.t('story.new')} line={i18n.t('story.newHint')} on={on} off={off} />
      {off && (
        <>
          <span className="sr-only">{i18n.t('story.wait')}</span>
          <Why on={on} target={row}>
            {i18n.t('story.wait')}
          </Why>
        </>
      )}
    </span>
  );
}

const NEW = 'new';

export function StoryList({
  field,
  open,
  onOpen,
  stories,
  onPick,
  onNew,
}: {
  /** The message field: the list is over it, as wide. */
  field: RefObject<HTMLElement | null>;
  open: boolean;
  onOpen: (open: boolean) => void;
  /** The last one first. */
  stories: Story[];
  /** Shows the story's plan. */
  onPick: (id: string) => void;
  onNew: () => void;
}) {
  const running = stories.some((s) => s.running);
  return (
    <Dropdown.Popover
      aria-label={i18n.t('chat.stories')}
      triggerRef={field}
      isOpen={open}
      onOpenChange={onOpen}
      placement="top"
      offset={8}
      className="w-(--trigger-width) max-w-none rounded-(--pp-radius-card) p-tiny"
    >
      {stories.length > 0 ? (
        <p className="px-small pt-1.5 pb-2 text-xs text-muted">{i18n.t('story.yours')}</p>
      ) : (
        <p className="p-small pb-3 text-muted">{i18n.t('story.none')}</p>
      )}
      {/* React Aria reads the rows' order from their place on the screen: from "New story", the
          stories go to their end first, or the last one, hidden lower, would seem to be after it. */}
      <div
        role="presentation"
        // Under the stories: the line and "New story", with the space around them.
        className="scroll-box -mx-tiny [--scroll-below:calc(3.75rem+1px)]"
        onKeyDownCapture={(e) => {
          const group = e.currentTarget.querySelector('[role="group"]');
          if (group && !group.contains(document.activeElement))
            group.scrollTop = group.scrollHeight;
        }}
      >
        <Dropdown.Menu
          autoFocus
          aria-label={i18n.t('chat.stories')}
          className="gap-tiny px-0 py-0"
          onClose={() => onOpen(false)}
          onAction={(id) => {
            if (id !== NEW) onPick(String(id));
            else if (!running) onNew();
          }}
        >
          {stories.length > 0 && (
            <Dropdown.Section
              aria-label={i18n.t('story.yours')}
              className="scroller max-h-63 items-stretch gap-tiny overflow-y-auto px-tiny"
            >
              {stories.map((s) => (
                <Dropdown.Item key={s.id} id={s.id} textValue={s.text} className={itemClass()}>
                  {({ isFocused }) => <StoryRow story={s} on={isFocused} />}
                </Dropdown.Item>
              ))}
            </Dropdown.Section>
          )}
          <Separator className="mx-tiny w-auto" />
          <Dropdown.Item
            id={NEW}
            textValue={i18n.t('story.new')}
            shouldCloseOnSelect={!running}
            className={itemClass({ off: running, className: 'mx-tiny w-auto' })}
          >
            {({ isFocused }) => <NewStory on={isFocused} off={running} />}
          </Dropdown.Item>
        </Dropdown.Menu>
      </div>
    </Dropdown.Popover>
  );
}
