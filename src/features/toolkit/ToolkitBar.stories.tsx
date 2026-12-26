// "Toolkit" (#184): the thirteen variations of the design, then one to try.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useEffect, useState, type ComponentProps } from 'react';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { i18n } from '#i18n';
import { Button, tv } from '@/components/ui';
import { Board, type Section } from '../../../.storybook/Board';
import { cursorArt, cursorOf } from '@/features/selection/cursors';
import { ToolkitBar } from './ToolkitBar';

type Props = ComponentProps<typeof ToolkitBar>;
const told = { onTool: fn(), onSize: fn(), onChat: fn(), onDone: fn(), onVideo: fn() };
const ground = tv({
  base: 'relative isolate flex h-65 justify-center overflow-hidden rounded-field border border-border py-6',
  variants: {
    up: { true: 'items-end', false: 'items-start' },
    page: { light: 'bg-white text-neutral-900', dark: 'bg-neutral-950 text-white' },
  },
});
/** An invented shop, so that the glass has something behind it: white, or dark. */
function Page({ page = 'light', up = true, ...props }: Partial<Props>) {
  return (
    <div className={ground({ page, up })} style={{ cursor: props.tool && cursorOf(props.tool) }}>
      <div aria-hidden className="absolute inset-0 -z-10 flex flex-col px-6 pt-5 text-sm">
        <span className="text-3xl font-bold">Autumn collection</span>
        <span className="mt-1">New arrivals, in stores and online from Monday.</span>
        <div className="mt-4 grid grid-cols-4 gap-2 font-semibold">
          {['Scarf', 'Coat', 'Bag', 'Boots'].map((name, n) => (
            <span key={name} className="flex flex-col gap-2">
              <span
                className="h-28 rounded-lg"
                style={{ background: `oklch(0.68 0.18 ${70 + n * 90})` }}
              />
              {name} · 45 €
            </span>
          ))}
        </div>
      </div>
      <div className="cursor-default">
        <ToolkitBar
          counts={{ laptop: 2, tablet: 1, phone: 1 }}
          size="laptop"
          {...told}
          {...props}
          up={up}
          page={page}
        />
      </div>
    </div>
  );
}
const v = (code: string, label: string, props: Partial<Props> = {}) => ({
  code,
  label,
  view: <Page {...props} />,
});
const none = { laptop: 0, tablet: 0, phone: 0 };

const sections: Section[] = [
  {
    title: 'Every day',
    rows: [
      [
        v('K01', 'in progress'),
        v('K02', 'no comment yet', { counts: none }),
        v('K03', 'tablet size', { size: 'tablet' }),
        v('K13', 'the mouse is on a tool'),
      ],
    ],
  },
  {
    title: 'Commenting',
    rows: [
      [
        v('K04', 'she comments', { tool: 'pin' }),
        v('K05', 'a video is recording', { video: { seconds: 12, paused: false } }),
        v('K06', 'the video is paused', { video: { seconds: 12, paused: true } }),
      ],
    ],
  },
  {
    title: 'The chat',
    rows: [
      [
        v('K07', 'the AI is working', { chat: 'working' }),
        v('K08', 'an answer arrived', { chat: 'answer' }),
      ],
    ],
  },
  {
    title: 'Limits',
    rows: [
      [
        v('K09', 'not enough room', { narrow: true }),
        v('K10', 'the sizes are open', { narrow: true }),
        v('K11', 'a comment is still open', { writing: true }),
        v('K12', 'something failed', { error: i18n.t('toolkit.sizeFailed') }),
      ],
    ],
  },
  {
    title: 'On a dark page',
    rows: [
      [
        v('K01 dark', 'in progress', { page: 'dark' }),
        v('K05 dark', 'a video is recording', {
          page: 'dark',
          video: { seconds: 12, paused: false },
        }),
        v('K10 dark', 'the sizes are open', { page: 'dark', narrow: true }),
        v('K12 dark', 'something failed', { page: 'dark', error: i18n.t('toolkit.sizeFailed') }),
      ],
    ],
  },
];

const meta = {
  title: 'Page/Toolkit bar',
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
    const press = (code: string, name: string) =>
      userEvent.click(inside(code).getByRole('button', { name }));
    const size = (code: string, key: 'laptopSize' | 'tabletSizeFull' | 'phoneSizeFull') =>
      inside(code).getByRole('radio', { name: (n) => n.startsWith(i18n.t(`toolkit.${key}`)) });
    // The page is blurred behind each piece of glass: nothing around it fades (opacity under 1).
    for (const piece of document.querySelectorAll('.glass')) {
      await expect(getComputedStyle(piece).backdropFilter).toContain('blur');
      for (let e = piece.parentElement; e; e = e.parentElement)
        await expect(getComputedStyle(e).opacity).toBe('1');
    }
    // The tools: chosen, then pressed again to give up.
    await press('K01', i18n.t('toolkit.drawArea'));
    await expect(told.onTool).toHaveBeenLastCalledWith('area');
    await press('K04', i18n.t('toolkit.dropPin'));
    await expect(told.onTool).toHaveBeenLastCalledWith(undefined);
    // The sizes: one chosen at a time, in the bar or from ⋯, which closes on a choice.
    await expect(size('K03', 'tabletSizeFull')).toBeChecked();
    await userEvent.click(size('K01', 'phoneSizeFull'));
    await expect(told.onSize).toHaveBeenLastCalledWith('phone');
    await expect(inside('K09').queryAllByRole('radio')).toHaveLength(0);
    await press('K10', i18n.t('toolkit.screenSize'));
    await userEvent.click(size('K10', 'tabletSizeFull'));
    await expect(told.onSize).toHaveBeenLastCalledWith('tablet');
    // The video: paused, continued, saved. It takes the whole bar.
    await expect(inside('K05').getAllByRole('button')).toHaveLength(2);
    await press('K05', i18n.t('toolkit.recPause'));
    await press('K06', i18n.t('toolkit.recResume'));
    await press('K06', i18n.t('common.save'));
    await expect(told.onVideo.mock.calls.flat()).toEqual(['pause', 'resume', 'save']);
    await press('K08', i18n.t('toolkit.chatAnswer'));
    await expect(told.onChat).toHaveBeenCalledOnce();
    // Done ends the review, unless a comment is still open.
    await press('K01', i18n.t('toolkit.doneLabel'));
    await expect(told.onDone).toHaveBeenCalledOnce();
    await press('K11', i18n.t('toolkit.doneLabel'));
    await expect(told.onDone).toHaveBeenCalledOnce();
    await inside('K11').findByText(i18n.t('timer.finish'));
    // Left open, as drawn.
    await press('K10 dark', i18n.t('toolkit.screenSize'));
    const more = inside('K10').getByRole('button', { name: i18n.t('toolkit.screenSize') });
    await expect(more).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(more);
    await expect(await inside('K10').findAllByRole('radio')).toHaveLength(3);
    // The tooltips: the name, then a size's pixels or a tool's keys, lighter.
    document.querySelector('[data-testid="K13"]')!.scrollIntoView({ block: 'center' });
    await userEvent.hover(size('K13', 'phoneSizeFull'));
    await waitFor(() =>
      expect(document.querySelector('[role=tooltip]')).toHaveTextContent(
        `${i18n.t('toolkit.phone')} · 390 × 844`,
      ),
    );
    await userEvent.hover(inside('K13').getByRole('button', { name: i18n.t('toolkit.dropPin') }));
    await waitFor(() =>
      expect(document.querySelector('[role=tooltip]')).toHaveTextContent(
        `${i18n.t('toolkit.dropPin')} · Alt+Shift+P`,
      ),
    );
  },
};

/** What the drawing doesn't show: many comments, a long video, and the bar at the page's top. */
export const Extremes: Story = {
  args: {
    sections: [
      {
        title: 'Extremes',
        rows: [
          [
            v('many', 'comments', { counts: { laptop: 128, tablet: 40, phone: 99 } }),
            v('long', 'video', { video: { seconds: 3725, paused: false } }),
            v('top', 'the bar at the top of the window', { narrow: true, up: false }),
          ],
        ],
      },
    ],
  },
  play: async () => {
    const more = inside('top').getByRole('button', { name: i18n.t('toolkit.screenSize') });
    await userEvent.click(more);
    const row = (await inside('top').findAllByRole('radio'))[0]!;
    await expect(row.getBoundingClientRect().top).toBeGreaterThan(
      more.getBoundingClientRect().bottom,
    );
    // Esc closes it and gives the focus back to ⋯.
    await userEvent.keyboard('{Escape}');
    await expect(more).toHaveFocus();
  },
};

/** What the page and the extension do around the bar, faked. */
function Live() {
  const [s, set] = useState<
    Pick<Props, 'counts' | 'size' | 'tool' | 'video' | 'chat' | 'narrow' | 'page'>
  >({
    counts: none,
    size: 'laptop',
  });
  const [ended, setEnded] = useState(false);
  const change = (more: Partial<typeof s>) => set((w) => ({ ...w, ...more }));
  const add = { counts: { ...s.counts, [s.size]: s.counts[s.size] + 1 }, tool: undefined };
  const recording = !!s.video && !s.video.paused;
  useEffect(() => {
    if (!recording) return;
    const t = setInterval(
      () =>
        set((w) => (w.video ? { ...w, video: { ...w.video, seconds: w.video.seconds + 1 } } : w)),
      1000,
    );
    return () => clearInterval(t);
  }, [recording]);
  useEffect(() => {
    if (s.chat !== 'working') return;
    const t = setTimeout(() => set((w) => ({ ...w, chat: 'answer' })), 4000);
    return () => clearTimeout(t);
  }, [s.chat]);
  const say = ended
    ? 'The review is over: the side panel opens.'
    : s.video
      ? 'The box is being recorded.'
      : s.tool
        ? 'The page waits for her click. Done waits too.'
        : 'Choose a tool, a size, or the chat.';
  return (
    <div className="flex flex-col gap-6 bg-background p-10 text-sm text-foreground">
      <div className="flex flex-wrap items-center gap-3">
        <Button
          size="sm"
          variant="tertiary"
          onPress={() =>
            s.tool &&
            change(
              s.tool === 'record' ? { tool: undefined, video: { seconds: 0, paused: false } } : add,
            )
          }
        >
          Click on the page
        </Button>
        <Button size="sm" variant="tertiary" onPress={() => change({ chat: 'working' })}>
          Ask the AI
        </Button>
        <Button size="sm" variant="tertiary" onPress={() => change({ narrow: !s.narrow })}>
          Narrow or wide page
        </Button>
        <Button
          size="sm"
          variant="tertiary"
          onPress={() => change({ page: s.page === 'dark' ? 'light' : 'dark' })}
        >
          Light or dark page
        </Button>
        <p className="text-muted">{say}</p>
      </div>
      <div className="w-130">
        <Page
          {...s}
          writing={!!s.tool}
          onTool={(tool) => (setEnded(false), change({ tool }))}
          onSize={(size) => change({ size })}
          onChat={() => change({ chat: 'idle' })}
          onDone={() => setEnded(true)}
          onVideo={(a) =>
            a === 'save'
              ? change({ ...add, video: undefined })
              : change({ video: { seconds: s.video?.seconds ?? 0, paused: a === 'pause' } })
          }
        />
      </div>
    </div>
  );
}
export const TryIt: Story = {
  args: { sections: [] },
  render: () => <Live />,
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole('button', { name: i18n.t('toolkit.dropPin') }));
    await userEvent.click(canvas.getByRole('button', { name: 'Click on the page' }));
    await canvas.findByRole('radio', {
      name: (n) => n.endsWith(i18n.t('toolkit.commentCount', 1)),
    });
    // Over once the bar has finished growing for the number: Motion's own animation, not CSS's.
    let width = 0;
    await waitFor(
      () => {
        const before = width;
        width = canvas.getByRole('toolbar').parentElement!.getBoundingClientRect().width;
        return expect(width).toBe(before);
      },
      { interval: 100 },
    );
  },
};

const CURSORS = [
  ['Q01', 'pin', 'a pin on a place'],
  ['Q02', 'element', 'an element'],
  ['Q03', 'area', 'an area'],
  ['Q04', 'record', 'a video'],
] as const;
/** The cursors (design: Comment cursors), drawn still; move over a page to hold the real one. */
export const Cursors: Story = {
  args: { sections: [] },
  render: () => (
    <Board
      width={546}
      sections={(['light', 'dark'] as const).map((page) => ({
        title: page === 'light' ? 'On the page' : 'On a dark page',
        rows: [
          CURSORS.map(([code, tool, label]) => {
            const { src, x, y } = cursorArt(tool);
            return {
              code: page === 'light' ? code : `${code} dark`,
              label,
              view: (
                <div className="relative">
                  <Page tool={tool} page={page} />
                  <img
                    src={src}
                    alt=""
                    className="pointer-events-none absolute"
                    style={{ left: 330 - x, top: 120 - y }}
                  />
                </div>
              ),
            };
          }),
        ],
      }))}
    />
  ),
  play: async ({ canvasElement }) => {
    // The pictures show, and their blue is the design's.
    const blue = getComputedStyle(canvasElement).getPropertyValue('--pp-color-action').trim();
    for (const img of canvasElement.querySelectorAll('img')) {
      await waitFor(() => expect(img.naturalWidth).toBeGreaterThan(0));
      // All but the area's, a plain cross.
      if (!img.src.includes(cursorArt('area').src))
        await expect(decodeURIComponent(img.src)).toContain(blue);
      const over = getComputedStyle(img.previousElementSibling!).cursor;
      await expect(over).toMatch(/^url\(.+\) \d+ \d+, (crosshair|pointer)$/);
    }
  },
};
