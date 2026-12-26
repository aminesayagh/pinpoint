// The popup of Pinpoint's icon (design: Popup, U01 to U15): a timer of the review. It starts,
// pauses and ends it, and shows how long it took and each comment on the way. While a client does
// a story, the same dial shows its steps. It only draws: what happens is given, and told back.
import { i18n } from '#i18n';
import { ChevronRight, Pause, Play, Settings, Square } from 'lucide-react';
import logo from '@/assets/logo.svg';
import { Avatar } from '@/components/Avatar';
import { IconButton } from '@/components/IconButton';
import { tv } from '@/components/ui';
import type { Client } from '@/features/chat/Message';
import { Dial, type DialLook } from './Dial';

export type TimerView =
  | {
      kind: 'ready';
      /** Why it hasn't started: Chrome is asking, she said no, it failed, or it can't here. */
      because?: 'asking' | 'refused' | 'failed' | 'blocked';
    }
  | {
      kind: 'review';
      /** How long she has reviewed, pauses left out. */
      seconds: number;
      /** When each comment was added, on the same clock. */
      comments: number[];
      status: 'running' | 'paused' | 'ended';
      /** A comment is still open on the page: nothing can stop before it's finished. */
      writing?: boolean;
    }
  | {
      kind: 'story';
      client: Pick<Client, 'name' | 'picture'>;
      state: 'running' | 'paused' | 'turn' | 'stuck' | 'ended';
      /** The step in progress, from 1, how many there are, and its name. */
      step: number;
      steps: number;
      name: string;
      /** Her turn: what she must do on the page. */
      ask?: string;
      /** The step in which each problem was found, in order. */
      found: number[];
    };

/** 0:07, 12:48, 1:02:05. */
export function clock(seconds: number) {
  const s = Math.floor(seconds);
  const two = (n: number) => String(n).padStart(2, '0');
  const [h, m] = [Math.floor(s / 3600), Math.floor(s / 60) % 60];
  return `${h ? `${h}:${two(m)}` : m}:${two(s % 60)}`;
}

/** The problems of a step share the way to it. The first step has no way before it: a short one. */
export function spread(found: number[]) {
  return found.map((step, i) => {
    const same = found.filter((s) => s === step).length;
    const rank = found.slice(0, i).filter((s) => s === step).length + 1;
    return step - (step === 1 ? 0.2 : 1) * (1 - rank / (same + 1));
  });
}

type Main = 'start' | 'pause' | 'continue' | 'open';
type Shown = {
  big: string;
  /** One line, or a strong one and a gray one. */
  words: string[];
  look: DialLook;
  now: number;
  dots?: number[];
  main?: Main;
  /** The small button that ends. */
  end?: boolean;
  /** Both buttons wait. */
  wait?: boolean;
  tone?: 'quiet' | 'error';
};

const WHY = {
  asking: 'timer.asking',
  refused: 'timer.refused',
  failed: 'timer.failed',
  blocked: 'timer.blocked',
} as const;

function shown(v: TimerView): Shown {
  if (v.kind === 'ready')
    return {
      big: clock(0),
      words: [i18n.t(v.because ? WHY[v.because] : 'timer.ready')],
      look: 'ready',
      now: 0,
      main: v.because === 'blocked' ? undefined : 'start',
      wait: v.because === 'asking',
      tone: v.because === 'failed' ? 'error' : v.because === 'blocked' ? 'quiet' : undefined,
    };
  if (v.kind === 'review') {
    const { length } = v.comments;
    const count = length ? i18n.t('common.comments', length) : i18n.t('timer.none');
    const minutes = Math.max(1, Math.round(v.seconds / 60));
    const at = { now: v.seconds / 60, dots: v.comments.map((s) => s / 60) };
    if (v.status === 'ended')
      return {
        // Nothing to praise without a comment: the time stays.
        big: length ? i18n.t('timer.nice') : clock(v.seconds),
        words: [length ? i18n.t('timer.result', [count, minutes]) : i18n.t('timer.noneAtAll')],
        look: 'full',
        main: 'open',
        ...at,
      };
    const paused = v.status === 'paused';
    return {
      big: clock(v.seconds),
      words: [
        v.writing ? i18n.t('timer.finish') : paused ? i18n.t('timer.paused', [count]) : count,
      ],
      look: paused ? 'paused' : 'running',
      main: paused ? 'continue' : 'pause',
      end: true,
      wait: v.writing,
      ...at,
    };
  }
  const running = v.state === 'running';
  const line = {
    running: v.name,
    paused: i18n.t('timer.pausedAt', [v.name]),
    turn: v.ask ?? v.name,
    stuck: i18n.t('timer.stuckAt', [v.name]),
    ended: v.found.length ? i18n.t('timer.found', v.found.length) : i18n.t('timer.foundNone'),
  }[v.state];
  return {
    big: i18n.t('timer.steps', [v.step, v.steps]),
    words: [v.state === 'turn' ? i18n.t('timer.turn') : v.client.name, line],
    look:
      ({ running: 'running', stuck: 'failed', ended: 'full' } as const)[
        v.state as 'running' | 'stuck' | 'ended'
      ] ?? 'paused',
    now: v.step,
    dots: spread(v.found),
    main: v.state === 'ended' ? 'open' : running ? 'pause' : 'continue',
    end: v.state !== 'ended',
  };
}

const ICON = { start: Play, continue: Play, pause: Pause, open: ChevronRight };
/** Blue: go. Black beside a blue dial. */
const round = tv({
  base: 'absolute top-26 left-1/2 size-16 -translate-x-1/2 rounded-full [&_svg]:mx-0 [&_svg]:size-6',
  variants: {
    main: {
      start: '[&_svg]:fill-current',
      continue: '[&_svg]:fill-current',
      pause: '[&_svg]:fill-current',
      open: '',
    },
    black: {
      true: 'bg-foreground text-background data-hovered:bg-foreground/85 data-pressed:bg-foreground/85',
    },
  },
});
const big = tv({
  base: 'text-center text-[2.5rem]/12 font-semibold tracking-tight tabular-nums',
  variants: { quiet: { true: 'text-muted' } },
});
const words = tv({
  base: 'break-words',
  variants: {
    strong: { true: 'font-semibold' },
    gray: { true: 'text-muted' },
    error: { true: 'text-danger' },
  },
});

export function ReviewTimer({
  view,
  onStart,
  onPause,
  onContinue,
  onEnd,
  onOpen,
  onSettings,
}: {
  view: TimerView;
  onStart: () => void;
  onPause: () => void;
  onContinue: () => void;
  onEnd: () => void;
  /** Ended: opens the comments, or the story, in the side panel. */
  onOpen: () => void;
  onSettings: () => void;
}) {
  const v = shown(view);
  const story = view.kind === 'story' ? view : undefined;
  const label = story
    ? ({ pause: 'timer.pause', continue: 'timer.continue', open: 'timer.openStory' } as const)
    : ({ pause: 'popup.pause', continue: 'sessions.play', open: 'timer.openComments' } as const);
  const press = { start: onStart, pause: onPause, continue: onContinue, open: onOpen };
  const Icon = v.main && ICON[v.main];

  return (
    <main className="flex flex-col text-sm">
      <header className="flex items-center gap-small pt-medium pr-medium pb-tiny pl-large">
        <img src={logo} alt="" className="size-5" />
        <h1 className="flex-1 font-semibold">Pinpoint</h1>
        <IconButton label={i18n.t('common.settings')} onPress={onSettings}>
          <Settings />
        </IconButton>
      </header>
      <p className={big({ quiet: v.tone === 'quiet' })}>{v.big}</p>
      <div className="relative">
        {/* Another dial, not the same one turned: minutes become steps. */}
        <Dial key={view.kind} look={v.look} now={v.now} dots={v.dots} steps={story?.steps} />
        {story && v.look !== 'full' && (
          <span className="absolute top-7.75 left-1/2 -translate-x-1/2 rounded-full ring-4 ring-surface">
            <Avatar name={story.client.name} url={story.client.picture} />
          </span>
        )}
        {v.main && Icon && (
          <IconButton
            label={i18n.t(v.main === 'start' ? 'popup.start' : label[v.main])}
            variant="primary"
            isDisabled={v.wait}
            onPress={press[v.main]}
            className={round({ main: v.main, black: v.main === 'pause' || v.main === 'open' })}
          >
            <Icon />
          </IconButton>
        )}
        {v.end && (
          <IconButton
            label={i18n.t(story ? 'chat.stop' : 'timer.end')}
            variant="tertiary"
            isDisabled={v.wait}
            onPress={onEnd}
            className="absolute top-29 left-52 size-10 rounded-full [&_svg]:mx-0 [&_svg]:fill-current"
          >
            <Square />
          </IconButton>
        )}
      </div>
      <div
        role={v.tone === 'error' ? 'alert' : 'status'}
        className="min-h-17 px-6 pt-small pb-large text-center"
      >
        {v.words.map((text, i) => (
          <p
            key={i}
            className={words({
              strong: !i && v.words.length > 1,
              gray: i > 0,
              error: v.tone === 'error',
            })}
          >
            {text}
          </p>
        ))}
      </div>
    </main>
  );
}
