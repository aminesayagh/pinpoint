// The toolkit's bar while a client runs a story (design: Toolkit, a story, X01 to X08; Toolkit, her
// turn, Z01 to Z06): the tools
// go away, it shows the step the client is doing and how far the story is. It only draws: what
// happens is given, and told back.
import { i18n } from '#i18n';
import { Pause, Play, Sparkles, Square } from 'lucide-react';
import { useState, type ReactElement } from 'react';
import { Avatar } from '@/components/Avatar';
import { Hint } from '@/components/IconButton';
import { Match, Show, Switch } from '@/components/Show';
import { Button, Toolbar, tv } from '@/components/ui';
import { box, glass, main, press, tipOn, type Ground } from './glass';

/**
 * Why the client stops and asks her: something only she should do. `button` is its name on the page.
 * `card`, `signIn`: her private information. `unchanged`: she said it's done, but the page is the same.
 */
export type Turn =
  | { ask: 'card' | 'signIn' }
  | {
      ask: 'pay';
      button: string;
      /** As written on the page, when it can be read. */ amount?: string;
    }
  | { ask: 'order' | 'unchanged' | 'noOtherWay'; button: string };
export type Story =
  | {
      /** `clicked`: she clicked on the page, so the client waits until her mouse leaves it. */
      status: 'running' | 'paused' | 'clicked' | 'failed';
      /** What the client is doing; nothing while they write their plan. */
      step?: string;
      done: number;
      steps: number;
    }
  | { status: 'turn'; turn: Turn; done: number; steps: number }
  | {
      status: 'over';
      /** Where the client got to, in their words. */
      reached: string;
      problems: number;
    };
export type StoryAction = 'chat' | 'pause' | 'resume' | 'stop' | 'retry' | 'see' | 'otherWay';

function ask(turn: Turn) {
  switch (turn.ask) {
    case 'card':
      return i18n.t('turn.card');
    case 'signIn':
      return i18n.t('turn.signIn');
    case 'pay':
      return turn.amount
        ? i18n.t('turn.payAmount', [turn.button, turn.amount])
        : i18n.t('turn.pay', [turn.button]);
    case 'order':
      return i18n.t('turn.order', [turn.button]);
    case 'unchanged':
      return i18n.t('turn.unchanged', [turn.button]);
    case 'noOtherWay':
      return i18n.t('turn.noOtherWay', [turn.button]);
  }
}

/** The client's picture hops once when her turn comes: she may be looking at the page. */
const picture = tv({
  variants: { calls: { true: 'motion-safe:animate-[hop_600ms_ease-out]' } },
});

/** Before the plan is written, how many steps it has isn't known: an empty line of this many. */
const UNKNOWN = 5;

const part = tv({
  base: 'h-1 flex-1 overflow-hidden rounded-full bg-current/15',
  variants: {
    // The part being done breathes while the client works.
    now: { true: 'animate-pulse bg-current/50 motion-reduce:animate-none' },
  },
});
/** A part fills from the left once its step is done; gray while the story waits. */
const fill = tv({
  base: 'block size-full origin-left rounded-full transition-[scale,background-color] duration-500 ease-out-quint motion-reduce:transition-none',
  variants: {
    done: { true: 'scale-x-100', false: 'scale-x-0' },
    waits: { true: 'bg-current/40', false: 'bg-current' },
  },
});

/** The step's name over the progress; a name too long is cut, and whole in the tooltip. */
function Progress({
  story,
  tip,
}: {
  story: Exclude<Story, { status: 'over' }>;
  tip: ReturnType<typeof tipOn>;
}) {
  const [cut, setCut] = useState(false);
  const name =
    story.status === 'turn' ? i18n.t('timer.turn') : (story.step ?? i18n.t('toolkit.writePlan'));
  const running = story.status === 'running';
  const progress = (
    <div
      role="progressbar"
      aria-label={name}
      aria-valuemin={0}
      aria-valuemax={story.steps || UNKNOWN}
      aria-valuenow={story.done}
      aria-valuetext={story.steps ? i18n.t('timer.steps', [story.done, story.steps]) : undefined}
      tabIndex={cut ? 0 : undefined}
      className="flex flex-col gap-1 rounded-small outline-none focus-visible:ring-2 focus-visible:ring-focus"
    >
      <span
        key={name}
        ref={(el) => {
          if (el) setCut(el.scrollWidth > el.clientWidth);
        }}
        className="truncate leading-4.5 font-medium"
      >
        {name}
      </span>
      <span className="flex gap-0.75">
        {Array.from({ length: story.steps || UNKNOWN }, (_, i) => (
          <span
            key={i}
            className={part({
              now: story.status === 'running' && !!story.step && i === story.done,
            })}
          >
            <span className={fill({ done: i < story.done, waits: !running })} />
          </span>
        ))}
      </span>
    </div>
  );
  return cut ? (
    <Hint plain label={name} {...tip}>
      {progress}
    </Hint>
  ) : (
    progress
  );
}

export function StoryBar({
  client,
  story,
  up = true,
  page = 'light',
  onAct,
}: {
  client: { name: string; picture?: string };
  story: Story;
  /** What opens goes above the bar; below it when the bar is at the top of the window. */
  up?: boolean;
  page?: Ground;
  onAct: (action: StoryAction) => void;
}) {
  const { status } = story;
  const over = status === 'over';
  const turn = story.status === 'turn' && story.turn;
  const waits = status === 'paused' || status === 'clicked';
  const tip = tipOn(page, up);
  const icon = (label: string, action: StoryAction, child: ReactElement) => (
    <Hint label={label} {...tip}>
      <Button
        isIconOnly
        size="sm"
        variant="ghost"
        className={press()}
        aria-label={label}
        onPress={() => onAct(action)}
      >
        {child}
      </Button>
    </Hint>
  );
  return (
    <div className={box({ up })}>
      <Show
        when={status === 'clicked'}
        as="p"
        role="status"
        className={glass({ page, is: 'words', className: 'whitespace-pre-line' })}
      >
        {i18n.t('toolkit.clicked')}
      </Show>
      <Show when={status === 'failed'} as="p" role="alert" className={glass({ page, is: 'words' })}>
        <span className="text-danger">{i18n.t('toolkit.cantGoOn')}</span>
      </Show>
      <Show
        when={turn}
        role="alert"
        className={glass({ page, is: 'words', className: 'whitespace-pre-line' })}
      >
        {(turn) => (
          <>
            <p>{ask(turn)}</p>
            {turn.ask === 'order' && (
              <Button
                size="sm"
                variant="ghost"
                className={press({
                  className:
                    'mt-2 -mr-1 ml-auto flex bg-(--chosen) px-3 data-hovered:bg-(--chosen-hover)',
                })}
                onPress={() => onAct('otherWay')}
              >
                {i18n.t('turn.otherWay')}
              </Button>
            )}
          </>
        )}
      </Show>
      {/* Each piece comes and goes by itself: a fade around the glass would stop its blur. */}
      <Toolbar aria-label={i18n.t('toolkit.name')} className="gap-2">
        <div className={glass({ page, is: 'buttons', className: 'gap-2 pr-4 pl-1.25' })}>
          <span className={picture({ calls: !!turn })}>
            <Avatar name={client.name} url={client.picture} />
          </span>
          {/* Always as wide: the buttons don't move when the step's name changes. */}
          <Switch className="w-46">
            <Match when={story.status === 'over' && story}>
              {(end) => (
                <div role="status" className="flex flex-col text-xs">
                  <span className="truncate font-medium">{end.reached}</span>
                  <span className="truncate text-muted">
                    {end.problems ? i18n.t('timer.found', end.problems) : i18n.t('timer.foundNone')}
                  </span>
                </div>
              )}
            </Match>
            <Match when={story.status !== 'over' && story}>
              {(now) => <Progress story={now} tip={tip} />}
            </Match>
          </Switch>
        </div>
        <Show when={!over} layout="position" pop className={glass({ page, is: 'buttons' })}>
          {icon(i18n.t('toolkit.chat'), 'chat', <Sparkles />)}
          {status !== 'failed' &&
            !turn &&
            (waits
              ? icon(i18n.t('timer.continue'), 'resume', <Play fill="currentColor" />)
              : icon(i18n.t('timer.pause'), 'pause', <Pause fill="currentColor" />))}
          {icon(i18n.t('chat.stop'), 'stop', <Square className="size-3.5!" fill="currentColor" />)}
        </Show>
        <Show when={status === 'failed'} layout="position" pop>
          <Button size="sm" className={main()} onPress={() => onAct('retry')}>
            {i18n.t('chat.tryAgain')}
          </Button>
        </Show>
        <Show when={turn} layout="position" pop>
          <Button size="sm" className={main()} onPress={() => onAct('resume')}>
            {i18n.t('timer.continue')}
          </Button>
        </Show>
        <Show when={over} layout="position" pop>
          <Hint label={i18n.t('timer.openStory')} {...tip}>
            <Button size="sm" className={main()} onPress={() => onAct('see')}>
              {i18n.t('toolkit.see')}
            </Button>
          </Hint>
        </Show>
      </Toolbar>
    </div>
  );
}
