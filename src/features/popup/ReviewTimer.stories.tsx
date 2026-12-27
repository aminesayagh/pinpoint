// "Popup" (#184): the fifteen variations of the design, then one to try.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useEffect, useState, type ComponentProps } from 'react';
import { expect, fn, userEvent, within } from 'storybook/test';
import { i18n } from '#i18n';
import { Button } from '@/components/ui';
import { Board, type Section } from '../../../.storybook/Board';
import { nurse } from '../../../.storybook/chatFakes';
import { ReviewTimer, type TimerView } from './ReviewTimer';

const told = {
  onStart: fn(),
  onPause: fn(),
  onContinue: fn(),
  onEnd: fn(),
  onOpen: fn(),
  onSettings: fn(),
};
/** Chrome's own window around the popup. */
const Popup = (props: Partial<ComponentProps<typeof ReviewTimer>> & { view: TimerView }) => (
  <div className="w-80 overflow-hidden rounded-field bg-surface shadow-overlay">
    <ReviewTimer {...told} {...props} />
  </div>
);

const min = (...m: number[]) => m.map((n) => n * 60);
const five = min(3.6, 5.2, 8.1, 9.3, 12);
const review = { kind: 'review', seconds: 768, comments: five, status: 'running' } as const;
const story = {
  kind: 'story',
  client: nurse,
  state: 'running',
  step: 2,
  steps: 5,
  name: 'Choose a size',
  found: [2],
} satisfies TimerView;
const v = (code: string, label: string, view: TimerView) => ({
  code,
  label,
  view: <Popup view={view} />,
});

const sections: Section[] = [
  {
    title: 'Before the review',
    rows: [
      [
        v('U01', 'ready', { kind: 'ready' }),
        v('U02', 'Chrome asks', { kind: 'ready', because: 'asking' }),
        v('U03', 'she said no', { kind: 'ready', because: 'refused' }),
        v('U04', 'it failed', { kind: 'ready', because: 'failed' }),
      ],
      [v('U05', "a page where it can't work", { kind: 'ready', because: 'blocked' })],
    ],
  },
  {
    title: 'Her review',
    rows: [
      [
        v('U06', 'just started', { ...review, seconds: 130, comments: [] }),
        v('U07', 'in progress', review),
        v('U08', 'a comment is still open', { ...review, writing: true }),
        v('U09', 'paused', { ...review, status: 'paused' }),
      ],
      [
        v('U10', 'ended', {
          kind: 'review',
          seconds: 1440,
          comments: min(2, 5, 6.5, 9, 13, 15, 19, 22),
          status: 'ended',
        }),
      ],
    ],
  },
  {
    title: "A client's story",
    rows: [
      [
        v('U11', 'in progress', story),
        v('U12', 'paused', { ...story, state: 'paused' }),
        v('U13', 'her turn', {
          ...story,
          state: 'turn',
          step: 5,
          name: 'Reach the payment',
          ask: 'Type the card number on the page.',
          found: [4, 5],
        }),
        v('U14', 'stuck', { ...story, state: 'stuck' }),
      ],
      [v('U15', 'finished', { ...story, state: 'ended', step: 5, found: [2, 3, 3, 4, 5] })],
    ],
  },
];

const meta = {
  title: 'Popup/Review timer',
  component: Board,
  parameters: {
    layout: 'fullscreen',
    // Several popups side by side, each with its own <main>: only here.
    a11y: {
      config: {
        rules: [
          { id: 'landmark-no-duplicate-main', enabled: false },
          { id: 'landmark-unique', enabled: false },
        ],
      },
    },
  },
} satisfies Meta<typeof Board>;
export default meta;
type Story = StoryObj<typeof meta>;

const inside = (code: string) =>
  within(document.querySelector<HTMLElement>(`[data-testid="${code}"]`)!);
const dots = (code: string) =>
  document.querySelectorAll(`[data-testid="${code}"] [data-dot]`).length;

export const AllVariations: Story = {
  args: { sections },
  play: async () => {
    const button = (code: string, name: string) => inside(code).getByRole('button', { name });
    const start = i18n.t('popup.start');
    await userEvent.click(button('U01', start));
    await expect(told.onStart).toHaveBeenCalledOnce();
    // Chrome asks: the button waits. Where it can't work, only the settings are left.
    await expect(button('U02', start)).toBeDisabled();
    await expect(inside('U05').getAllByRole('button')).toHaveLength(1);
    // One dot per comment; nothing stops while one is open on the page.
    await expect([dots('U06'), dots('U07'), dots('U10'), dots('U15')]).toEqual([0, 5, 8, 5]);
    await expect(button('U08', i18n.t('popup.pause'))).toBeDisabled();
    await expect(button('U08', i18n.t('timer.end'))).toBeDisabled();
    await userEvent.click(button('U07', i18n.t('popup.pause')));
    await expect(told.onPause).toHaveBeenCalledOnce();
    await userEvent.click(button('U09', i18n.t('sessions.play')));
    await userEvent.click(button('U14', i18n.t('timer.continue')));
    await expect(told.onContinue).toHaveBeenCalledTimes(2);
    await userEvent.click(button('U07', i18n.t('timer.end')));
    await userEvent.click(button('U11', i18n.t('chat.stop')));
    await expect(told.onEnd).toHaveBeenCalledTimes(2);
    await userEvent.click(button('U10', i18n.t('timer.openComments')));
    await userEvent.click(button('U15', i18n.t('timer.openStory')));
    await expect(told.onOpen).toHaveBeenCalledTimes(2);
  },
};

/** What the drawing doesn't show: two hours, a hundred comments, long words, no comment at all. */
export const Extremes: Story = {
  args: {
    sections: [
      {
        title: 'Extremes',
        rows: [
          [
            v('two hours', 'and 100 comments', {
              ...review,
              seconds: 7325,
              comments: Array.from({ length: 100 }, (_, i) => i * 73),
            }),
            v('ended', 'the same, ended', {
              kind: 'review',
              status: 'ended',
              seconds: 7325,
              comments: Array.from({ length: 100 }, (_, i) => i * 73),
            }),
            v('long words', 'a step and a client', {
              ...story,
              state: 'stuck',
              client: { ...nurse, name: 'Parent buying for three children before school starts' },
              name: 'Choose the relay point that is the closest to the school',
            }),
            v('no comment', 'ended', { ...review, status: 'ended', comments: [], seconds: 190 }),
          ],
        ],
      },
    ],
  },
  play: async () => {
    await expect(inside('two hours').getByText('2:02:05')).toBeVisible();
    await expect(inside('no comment').queryByText(i18n.t('timer.nice'))).toBeNull();
  },
};

const STEPS = [
  'Open the running shoes',
  'Choose a size',
  'Add to the cart',
  'Fill in my details',
  'Reach the payment',
];
/** One minute of the review lasts two seconds here; a client's step, three. */
function Live() {
  const [view, setView] = useState<TimerView>({ kind: 'ready' });
  const [before, setBefore] = useState<TimerView>(); // her review, while a client plays
  const reviewing = view.kind === 'review' && view.status === 'running';
  const playing = view.kind === 'story' && view.state === 'running';
  useEffect(() => {
    if (!reviewing) return;
    const t = setInterval(
      () => setView((w) => (w.kind === 'review' ? { ...w, seconds: w.seconds + 3 } : w)),
      100,
    );
    return () => clearInterval(t);
  }, [reviewing]);
  useEffect(() => {
    if (!playing) return;
    const t = setInterval(
      () =>
        setView((w) => {
          if (w.kind !== 'story') return w;
          const found = w.step > 1 ? [...w.found, w.step] : w.found;
          if (w.step === w.steps) return { ...w, state: 'ended', found };
          return { ...w, step: w.step + 1, name: STEPS[w.step]!, found };
        }),
      3000,
    );
    return () => clearInterval(t);
  }, [playing]);

  const change = (more: object) => setView((w) => ({ ...w, ...more }) as TimerView);
  const isStory = view.kind === 'story';
  return (
    <div className="flex items-start gap-8 bg-background p-10 text-sm">
      <Popup
        view={view}
        onStart={() => setView({ kind: 'review', status: 'running', seconds: 0, comments: [] })}
        onPause={() => change(isStory ? { state: 'paused' } : { status: 'paused' })}
        onContinue={() => change(isStory ? { state: 'running' } : { status: 'running' })}
        onEnd={() => (isStory ? before && setView(before) : change({ status: 'ended' }))}
        onOpen={() => setView(isStory && before ? before : { kind: 'ready' })}
      />
      <div className="flex w-60 flex-col items-start gap-3">
        <p className="text-muted">
          What happens around the popup. Here, one minute lasts two seconds.
        </p>
        <Button
          size="sm"
          variant="tertiary"
          isDisabled={!reviewing}
          onPress={() =>
            setView((w) =>
              w.kind === 'review' ? { ...w, comments: [...w.comments, w.seconds] } : w,
            )
          }
        >
          Add a comment
        </Button>
        <Button
          size="sm"
          variant="tertiary"
          isDisabled={!reviewing}
          onPress={() => {
            setBefore(view);
            setView({ ...story, step: 1, name: STEPS[0]!, found: [] });
          }}
        >
          A client does a story
        </Button>
      </div>
    </div>
  );
}
export const TryIt: Story = {
  // Its clock runs: never the same picture twice.
  parameters: { lookCheck: 'off' },
  args: { sections: [] },
  render: () => <Live />,
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole('button', { name: i18n.t('popup.start') }));
    await canvas.findByRole('button', { name: i18n.t('popup.pause') });
    await userEvent.click(canvas.getByRole('button', { name: 'Add a comment' }));
    await canvas.findByText(i18n.t('common.comments', 1));
  },
};
