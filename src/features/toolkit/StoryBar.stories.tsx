import { i18n } from '#i18n';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useEffect, useState, type ComponentProps } from 'react';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { Button } from '@/components/ui';
import { Board, type Section } from '../../../.storybook/Board';
import { nurse } from '../../../.storybook/chatFakes';
import { ShopPage } from '../../../.storybook/ShopPage';
import { StoryBar, type Story as Run } from './StoryBar';

type Props = ComponentProps<typeof StoryBar>;
const onAct = fn();

function Page({ page = 'light', up = true, ...props }: Partial<Props> & Pick<Props, 'story'>) {
  return (
    <ShopPage page={page} up={up}>
      <StoryBar client={nurse} onAct={onAct} {...props} up={up} page={page} />
    </ShopPage>
  );
}

const STEP = 'Fill in my details';
const LONG = 'Choose the delivery to a pickup point near my office';
const at = (status: 'running' | 'paused' | 'clicked' | 'failed', step = STEP, done = 3): Run => ({
  status,
  step,
  done,
  steps: 5,
});
const over = (problems: number): Run => ({
  status: 'over',
  reached: 'I got to the payment page.',
  problems,
});
const v = (code: string, label: string, story: Run, more?: Partial<Props>) => ({
  code,
  label,
  view: <Page story={story} {...more} />,
});

/** The design's board, "Toolkit, a story", in its order. */
const sections: Section[] = [
  {
    title: 'While it runs',
    rows: [
      [
        v('X01', 'the story starts', { status: 'running', done: 0, steps: 0 }),
        v('X02', 'a step is running', at('running')),
        v('X03', 'a long name, the mouse is on it', at('running', LONG, 2)),
      ],
    ],
  },
  {
    title: 'It waits',
    rows: [
      [
        v('X04', 'she paused it', at('paused')),
        v('X05', 'she clicked on the page', at('clicked')),
        v('X06', 'it failed', at('failed')),
      ],
    ],
  },
  {
    title: 'It ends',
    rows: [[v('X07', 'it is over', over(4)), v('X08', 'over, with no problem', over(0))]],
  },
  {
    title: 'On a dark page',
    rows: [
      [
        v('X02 dark', 'a step is running', at('running'), { page: 'dark' }),
        v('X05 dark', 'she clicked on the page', at('clicked'), { page: 'dark' }),
        v('X06 dark', 'it failed', at('failed'), { page: 'dark' }),
        v('X07 dark', 'it is over', over(4), { page: 'dark' }),
      ],
    ],
  },
];

const meta = {
  title: 'Page/Toolkit bar, a story',
  component: Board,
  parameters: { layout: 'fullscreen' },
  args: { width: 546 },
} satisfies Meta<typeof Board>;
export default meta;
type Story = StoryObj<typeof meta>;

const inside = (code: string) =>
  within(document.querySelector<HTMLElement>(`[data-testid="${code}"]`)!);

export const AllVariations: Story = {
  args: { sections },
  play: async () => {
    onAct.mockClear();
    const press = (code: string, name: string) =>
      userEvent.click(inside(code).getByRole('button', { name }));
    // The page is blurred behind each piece of glass: nothing around it fades (opacity under 1).
    for (const piece of document.querySelectorAll('.glass')) {
      await expect(getComputedStyle(piece).backdropFilter).toContain('blur');
      for (let e = piece.parentElement; e; e = e.parentElement)
        await expect(getComputedStyle(e).opacity).toBe('1');
    }
    await press('X02', i18n.t('toolkit.chat'));
    await press('X02', i18n.t('timer.pause'));
    await press('X04', i18n.t('timer.continue'));
    await press('X04', i18n.t('chat.stop'));
    await press('X06', i18n.t('chat.tryAgain'));
    await press('X07', i18n.t('toolkit.see'));
    await expect(onAct.mock.calls.flat()).toEqual([
      'chat',
      'pause',
      'resume',
      'stop',
      'retry',
      'see',
    ]);
    // After a failure, nothing to pause; once over, only See.
    await expect(inside('X06').getAllByRole('button')).toHaveLength(3);
    await expect(inside('X07').getAllByRole('button')).toHaveLength(1);
    await expect(inside('X02').getByRole('progressbar')).toHaveAttribute(
      'aria-valuetext',
      i18n.t('timer.steps', [3, 5]),
    );
    // Only a name that is cut has a tooltip, left open as drawn; the keyboard reaches it too.
    await expect(inside('X02').getByRole('progressbar')).not.toHaveAttribute('tabindex');
    const long = inside('X03').getByRole('progressbar');
    await expect(long).toHaveAttribute('tabindex', '0');
    // Scrolled sideways: the tooltip once became a column of letters there.
    long.scrollIntoView({ block: 'center', inline: 'end' });
    await userEvent.hover(long);
    await waitFor(() => expect(document.querySelector('[role=tooltip]')).toHaveTextContent(LONG));
    const tip = document.querySelector<HTMLElement>('[role=tooltip]')!;
    await waitFor(() => expect(tip.style.left).not.toBe(''));
    await Promise.all(tip.getAnimations().map((a) => a.finished));
    await expect(tip.offsetHeight).toBeLessThan(40);
  },
};

/** What the drawing doesn't show: one step, many steps, long words, and the bar at the page's top. */
export const Extremes: Story = {
  args: {
    sections: [
      {
        title: 'Extremes',
        rows: [
          [
            v('one', 'step', { status: 'running', step: STEP, done: 0, steps: 1 }),
            v('many', 'steps', { status: 'running', step: STEP, done: 11, steps: 20 }),
            v('words', 'a long end', { status: 'over', reached: LONG, problems: 128 }),
            v('top', 'the bar at the top of the window', at('clicked'), { up: false }),
          ],
        ],
      },
    ],
  },
  play: async () => {
    // The capsule keeps its width, whatever is in it.
    const widths = ['one', 'many', 'words'].map(
      (code) => inside(code).getByRole('toolbar').firstElementChild!.getBoundingClientRect().width,
    );
    await expect(new Set(widths).size).toBe(1);
    const top = inside('top');
    await expect(top.getByRole('status').getBoundingClientRect().top).toBeGreaterThan(
      top.getByRole('toolbar').getBoundingClientRect().bottom,
    );
  },
};

const PLAN = ['Find a warm coat', 'Choose my size', LONG, STEP, 'Read the confirmation'];

/** A whole story, played by itself: a step every 2 seconds. */
function Live() {
  const [run, setRun] = useState<Run>({ status: 'running', done: 0, steps: 0 });
  const [page, setPage] = useState<'light' | 'dark'>('light');
  const [says, setSays] = useState('The client writes their plan.');
  const restart = () => {
    setRun({ status: 'running', done: 0, steps: 0 });
    setSays('The client writes their plan.');
  };
  useEffect(() => {
    if (run.status !== 'running') return;
    const t = setTimeout(() => {
      const done = run.steps ? run.done + 1 : 0;
      setRun(
        done === PLAN.length
          ? over(4)
          : { status: 'running', step: PLAN[done], done, steps: PLAN.length },
      );
      setSays(done === PLAN.length ? 'The story is over.' : 'The client is on the page.');
    }, 2000);
    return () => clearTimeout(t);
  }, [run]);
  const become = (status: 'running' | 'paused' | 'clicked' | 'failed') =>
    setRun((r) => (r.status === 'over' ? r : { ...r, status }));
  return (
    <div className="flex flex-col gap-6 bg-background p-10 text-sm text-foreground">
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" variant="tertiary" onPress={() => become('clicked')}>
          Click on the page
        </Button>
        <Button
          size="sm"
          variant="tertiary"
          onPress={() => run.status === 'clicked' && become('running')}
        >
          Leave the page
        </Button>
        <Button size="sm" variant="tertiary" onPress={() => become('failed')}>
          The AI doesn&apos;t answer
        </Button>
        <Button size="sm" variant="tertiary" onPress={restart}>
          Start again
        </Button>
        <Button
          size="sm"
          variant="tertiary"
          onPress={() => setPage(page === 'dark' ? 'light' : 'dark')}
        >
          Light or dark page
        </Button>
        <p className="text-muted">{says}</p>
      </div>
      <div className="w-130">
        <Page
          story={run}
          page={page}
          onAct={(action) => {
            if (action === 'pause') become('paused');
            if (action === 'resume' || action === 'retry') become('running');
            if (action === 'stop' || action === 'see') {
              restart();
              setSays('The normal toolkit is back. Here, the story starts again.');
            }
            if (action === 'chat') setSays('The chat opens, with the whole plan.');
          }}
        />
      </div>
    </div>
  );
}
export const TryIt: Story = {
  args: { sections: [] },
  render: () => <Live />,
  play: async ({ canvas }) => {
    await canvas.findByRole('progressbar', { name: PLAN[0] }, { timeout: 4000 });
    await userEvent.click(canvas.getByRole('button', { name: i18n.t('timer.pause') }));
    await userEvent.click(await canvas.findByRole('button', { name: i18n.t('timer.continue') }));
    await canvas.findByRole('button', { name: i18n.t('timer.pause') });
  },
};
