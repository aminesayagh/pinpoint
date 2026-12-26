// The toolkit's bar on the reviewed page (design: Toolkit, glass, K01 to K13): the ways to comment, the
// screen sizes, the chat and Done. A box being recorded takes the bar until it is saved. It only
// draws: what happens is given, and told back.
import { i18n } from '#i18n';
import {
  Crop,
  Ellipsis,
  Laptop,
  MapPin,
  Pause,
  Play,
  Smartphone,
  Sparkles,
  SquareDashedMousePointer,
  Tablet,
  Video,
} from 'lucide-react';
import { Fragment, useState, type ReactElement, type ReactNode } from 'react';
import { Hint } from '@/components/IconButton';
import { Show } from '@/components/Show';
import {
  Button,
  SelectionIndicator,
  ToggleButton,
  ToggleButtonGroup,
  Toolbar,
  tv,
} from '@/components/ui';
import { clock } from '@/lib/clock';
import { SCREENS, type CaptureMode, type Screen } from '@/lib/messages';

/** The page at its real size, or shown as on a smaller screen. */
export type Size = Screen | 'laptop';

/**
 * The ways to comment, each with its key (Alt+Shift+key, as SHORTCUTS): a pin is a point of the
 * page, with nothing selected.
 */
export type Tool = CaptureMode | 'pin';

const TOOLS = [
  ['pin', 'toolkit.dropPin', MapPin, 'P'],
  ['element', 'toolkit.selectElement', SquareDashedMousePointer, 'S'],
  ['area', 'toolkit.drawArea', Crop, 'D'],
  ['record', 'toolkit.recordBox', Video, 'R'],
] as const satisfies readonly (readonly [Tool, string, unknown, string])[];
const SIZES = [
  ['laptop', 'toolkit.laptop', 'toolkit.laptopSize', Laptop],
  ['tablet', 'toolkit.tablet', 'toolkit.tabletSizeFull', Tablet],
  ['phone', 'toolkit.phone', 'toolkit.phoneSizeFull', Smartphone],
] as const satisfies readonly (readonly [Size, string, string, unknown])[];
const CHAT = {
  idle: 'toolkit.chat',
  working: 'toolkit.chatWorking',
  answer: 'toolkit.chatAnswer',
} as const;

/** 390 × 844, lighter in the tooltip; the laptop is the window as it is. */
const pixels = (size: Size) =>
  size === 'laptop' ? undefined : `${SCREENS[size].width} × ${SCREENS[size].height}`;

/** From the button to its tooltip: past the bar's own padding and border. */
const TIP_OFFSET = 9;

/**
 * Each button answers the mouse: its icon grows a little on hover, and it springs back from a press. Only the
 * press springs: a color or an icon that overshoots looks like a second animation.
 * Its own size never changes, so nothing moves around it.
 */
const lively = [
  'rounded-full transition-[scale,background-color,color] duration-200 ease-[cubic-bezier(0.34,1.56,0.64,1),ease-out,ease-out]',
  'data-pressed:scale-92 motion-reduce:data-pressed:scale-100',
  '[&_svg]:transition-[scale] [&_svg]:duration-200 [&_svg]:ease-out',
  'motion-safe:data-hovered:[&_svg]:scale-110',
];
const press = tv({ base: lively });
/** Chosen: a soft gray on the glass. */
const toggle = tv({
  base: [lively, 'data-selected:text-foreground'],
  variants: {
    /** The sizes: the gray is one shape, which glides from a size to the next. */
    glides: {
      true: 'data-selected:bg-transparent data-selected:data-hovered:bg-transparent data-selected:data-pressed:bg-transparent',
      false:
        'data-selected:bg-(--chosen) data-selected:data-hovered:bg-(--chosen-hover) data-selected:data-pressed:bg-(--chosen-hover)',
    },
    count: { true: 'gap-1 px-2.5 [&_svg]:mx-0' },
    row: { true: 'w-full justify-start gap-2 px-2.5 [&_svg]:mx-0' },
  },
  defaultVariants: { glides: false },
});
const glide =
  'absolute inset-0 -z-10 rounded-full bg-(--chosen) in-data-hovered:bg-(--chosen-hover) transition-[translate,width,height] duration-300 ease-out-quint motion-reduce:transition-none';
/** The bar, what opens from it and its messages; on the other side when the bar is at the top. */
const box = tv({
  base: 'relative flex w-max items-center gap-2 text-sm',
  variants: { up: { true: 'flex-col', false: 'flex-col-reverse' } },
});
/** A piece of glass, each on its own: a group of buttons, the menu, a message, a tooltip. */
const glass = tv({
  base: 'glass',
  variants: {
    page: { light: '', dark: 'glass-dark' },
    is: {
      buttons: 'flex h-10 items-center gap-0.5 rounded-full p-0.75',
      menu: 'glass-thick w-48 self-end rounded-[20px] p-0.75',
      words: 'glass-thick rounded-[18px] px-3 py-2',
      tip: 'glass-thick rounded-full px-3 py-1.5',
    },
  },
});
const dot = tv({
  base: 'size-2 rounded-full bg-current',
  variants: { paused: { true: 'opacity-40', false: 'animate-pulse motion-reduce:animate-none' } },
});
/** The one blue button, at the end: as high as the glass. */
const main = tv({ base: [lively, 'h-10 px-4 shadow-[0_6px_28px_oklch(0_0_0/0.14)]'] });

export function ToolkitBar({
  counts,
  size,
  tool,
  video,
  chat = 'idle',
  narrow = false,
  writing = false,
  error,
  up = true,
  page = 'light',
  onTool,
  onSize,
  onChat,
  onDone,
  onVideo,
}: {
  /** The comments made at each size. */
  counts: Record<Size, number>;
  size: Size;
  /** The way chosen, until its comment is placed or thrown away. */
  tool?: Tool;
  /** A box being recorded. */
  video?: { seconds: number; paused: boolean };
  chat?: keyof typeof CHAT;
  /** No room for the sizes: they go behind ⋯. */
  narrow?: boolean;
  /** A comment is still open on the page: Done says to finish it first. */
  writing?: boolean;
  error?: string;
  /** What opens goes above the bar; below it when the bar is at the top of the window. */
  up?: boolean;
  /** The visited page behind the bar: the glass is dark on a dark one. */
  page?: 'light' | 'dark';
  /** Undefined: the chosen tool pressed again, nothing to place any more. */
  onTool: (tool?: Tool) => void;
  onSize: (size: Size) => void;
  onChat: () => void;
  onDone: () => void;
  onVideo: (action: 'pause' | 'resume' | 'save') => void;
}) {
  const [open, setOpen] = useState(false);
  const [asked, setAsked] = useState(false);
  // The comment is finished: why Done waited no longer holds. No more ⋯, nothing open from it.
  if (asked && !writing) setAsked(false);
  if (open && (!narrow || video)) setOpen(false);
  const buttons = glass({ page, is: 'buttons' });
  const tip = (label: string, child: ReactElement, detail?: string) => (
    <Hint
      label={label}
      shortcut={detail}
      placement={up ? 'top' : 'bottom'}
      offset={TIP_OFFSET}
      className={glass({ page, is: 'tip' })}
    >
      {child}
    </Hint>
  );

  /** One size chosen at a time: in the bar, icons with a tooltip; from ⋯, rows with their name. */
  const sizes = (row: boolean) => (
    <ToggleButtonGroup
      aria-label={i18n.t('toolkit.screenSize')}
      isDetached
      size="sm"
      orientation={row ? 'vertical' : 'horizontal'}
      selectionMode="single"
      disallowEmptySelection
      selectedKeys={[size]}
      onSelectionChange={(keys) => onSize([...keys][0] as Size)}
      className={row ? 'w-full flex-col gap-0.5' : 'gap-0.5'}
    >
      {SIZES.map(([id, name, full, Icon]) => {
        const n = counts[id];
        const label = i18n.t(full);
        const button = (content: ReactNode) => (
          <ToggleButton
            key={id}
            id={id}
            variant="ghost"
            isIconOnly={!row && !n}
            aria-label={n ? `${label}, ${i18n.t('toolkit.commentCount', n)}` : label}
            className={toggle({ glides: true, row, count: !row && n > 0 })}
            onPress={() => setOpen(false)}
          >
            <SelectionIndicator className={glide} />
            <Icon />
            {content}
          </ToggleButton>
        );
        const number = n > 0 && <span className="text-xs tabular-nums">{n}</span>;
        return row ? (
          button(
            <span className="flex flex-1 items-baseline justify-between gap-2 font-normal">
              {i18n.t(name)}
              {number}
            </span>,
          )
        ) : (
          <Fragment key={id}>{tip(i18n.t(name), button(number), pixels(id))}</Fragment>
        );
      })}
    </ToggleButtonGroup>
  );

  return (
    <div
      className={box({ up })}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !open) return;
        setOpen(false);
        e.currentTarget.querySelector<HTMLElement>('[aria-expanded]')?.focus();
      }}
    >
      <Show when={open} className={glass({ page, is: 'menu' })}>
        {sizes(true)}
      </Show>
      <Show when={error} as="p" role="alert" className={glass({ page, is: 'words' })}>
        {(error) => <span className="text-danger">{error}</span>}
      </Show>
      <Show
        when={asked}
        as="p"
        role="status"
        className={glass({ page, is: 'words', className: 'self-end' })}
      >
        {i18n.t('timer.finish')}
      </Show>
      {/* Each piece comes and goes by itself: a fade around the glass would stop its blur. */}
      <Toolbar aria-label={i18n.t('toolkit.name')} className="gap-2">
        <Show when={video} layout="position" pop className={buttons}>
          {(video) => (
            <>
              <span className="flex h-8 items-center gap-2 px-2.5 font-medium">
                <span aria-hidden className={dot({ paused: video.paused })} />
                <span role="timer" aria-label={i18n.t('toolkit.recTime')} className="tabular-nums">
                  {clock(video.seconds)}
                </span>
              </span>
              {tip(
                i18n.t(video.paused ? 'toolkit.recResume' : 'toolkit.recPause'),
                <Button
                  isIconOnly
                  size="sm"
                  variant="ghost"
                  className={press()}
                  aria-label={i18n.t(video.paused ? 'toolkit.recResume' : 'toolkit.recPause')}
                  onPress={() => onVideo(video.paused ? 'resume' : 'pause')}
                >
                  {video.paused ? <Play /> : <Pause />}
                </Button>,
              )}
            </>
          )}
        </Show>
        <Show when={video} layout="position" pop>
          {tip(
            i18n.t('toolkit.recSave'),
            <Button size="sm" className={main()} onPress={() => onVideo('save')}>
              {i18n.t('common.save')}
            </Button>,
          )}
        </Show>
        <Show when={!video} layout="position" pop className={buttons}>
          {TOOLS.map(([id, label, Icon, key]) => (
            <Fragment key={id}>
              {tip(
                i18n.t(label),
                <ToggleButton
                  isIconOnly
                  size="sm"
                  variant="ghost"
                  aria-label={i18n.t(label)}
                  aria-keyshortcuts={`Alt+Shift+${key}`}
                  isSelected={tool === id}
                  onChange={(on) => onTool(on ? id : undefined)}
                  className={toggle()}
                >
                  <Icon />
                </ToggleButton>,
                `Alt+Shift+${key}`,
              )}
            </Fragment>
          ))}
        </Show>
        <Show when={!video && !narrow} layout="position" pop className={buttons}>
          {sizes(false)}
        </Show>
        <Show when={!video} layout="position" pop className={buttons}>
          <span className="relative flex">
            {tip(
              i18n.t(CHAT[chat]),
              <Button
                isIconOnly
                size="sm"
                variant="ghost"
                className={press()}
                aria-label={i18n.t(CHAT[chat])}
                onPress={onChat}
              >
                <Sparkles />
              </Button>,
            )}
            {chat === 'working' && (
              <svg
                aria-hidden
                viewBox="0 0 32 32"
                className="pointer-events-none absolute inset-0 animate-spin fill-none stroke-accent stroke-2 motion-reduce:animate-none"
              >
                <path d="M16 3 A13 13 0 1 1 3 16" strokeLinecap="round" />
              </svg>
            )}
            {chat === 'answer' && (
              <span
                aria-hidden
                className="pointer-events-none absolute top-0.5 right-0.5 size-2.25 rounded-full bg-accent"
              />
            )}
          </span>
        </Show>
        <Show when={!video} layout="position" pop>
          {tip(
            i18n.t('toolkit.done'),
            <Button
              size="sm"
              className={main()}
              onPress={() => (writing ? setAsked(true) : onDone())}
            >
              {i18n.t('toolkit.doneLabel')}
            </Button>,
          )}
        </Show>
        <Show when={!video && narrow} layout="position" pop className={buttons}>
          {tip(
            i18n.t('toolkit.screenSize'),
            <ToggleButton
              isIconOnly
              size="sm"
              variant="ghost"
              aria-label={i18n.t('toolkit.screenSize')}
              aria-expanded={open}
              isSelected={open}
              onChange={setOpen}
              className={toggle()}
            >
              <Ellipsis />
            </ToggleButton>,
          )}
        </Show>
      </Toolbar>
    </div>
  );
}
