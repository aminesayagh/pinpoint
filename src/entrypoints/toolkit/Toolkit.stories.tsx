// The toolkit (#180): the bar Pinpoint puts on the reviewed page, against a fake background (its
// tab, sizes, side panel) and a fake page script (selection, pins).
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { i18n } from '#i18n';
import { listSessions, SESSION_STATUS } from '@/lib/db';
import { MSG } from '@/lib/messageNames';
import { recBox, views } from '@/lib/store';
import {
  fakeBackgroundRequests,
  fakePage,
  reviewedTab,
  seedSession,
} from '../../../.storybook/fakes';
import { Toolkit } from './Toolkit';

/** What the story set up, for its play. */
let tab = { id: 0, windowId: 0 };
let background: ReturnType<typeof fakeBackgroundRequests> = [];
let page: ReturnType<typeof fakePage> = [];
const start = async (comments: Parameters<typeof seedSession>[0], screen?: 'tablet') => {
  tab = await reviewedTab();
  if (screen) await views.setValue({ [tab.id]: { screen } });
  background = fakeBackgroundRequests({
    whoami: () => tab,
    view: () => undefined,
    openPanel: () => undefined,
  });
  page = fakePage();
  await seedSession(comments);
};
const twoComments = [{ text: 'The total price is wrong' }, { text: 'The footer link is broken' }];

const meta = {
  title: 'Page/Toolkit',
  component: Toolkit,
  // The frame on the page is as tall as the bar and its list.
  decorators: [(Story) => <div className="h-[420px]">{Story()}</div>],
  // Each story's comments, and the size chosen, in its parameters.
  beforeEach: ({ parameters }) => start(parameters.comments ?? twoComments, parameters.screen),
} satisfies Meta<typeof Toolkit>;
export default meta;
type Story = StoryObj<typeof meta>;

const bar = (canvas: ReturnType<typeof within>) =>
  canvas.findByRole('toolbar', { name: i18n.t('toolkit.name') });
const button = (canvas: ReturnType<typeof within>, label: string) =>
  canvas.findByRole('button', { name: (n: string) => n.startsWith(label) });
/** The screen sizes: one chosen at a time (radios). */
const size = (canvas: ReturnType<typeof within>, label: string) =>
  canvas.findByRole('radio', { name: (n: string) => n.startsWith(label) });

/** A session in progress: the tools, the sizes (laptop chosen), the comments and Done. */
export const InSession: Story = {
  play: async ({ canvas }) => {
    await expect(await bar(canvas)).toBeVisible();
    console.log(
      'NAMES',
      canvas
        .getAllByRole('button')
        .map((b) => `${b.getAttribute('aria-label')}|${b.textContent}`)
        .join(' ; '),
      canvas
        .queryAllByRole('radio')
        .map((b) => b.getAttribute('aria-label'))
        .join(';'),
    );
    for (const tool of ['selectElement', 'drawArea', 'recordBox'] as const)
      await expect(await button(canvas, i18n.t(`toolkit.${tool}`))).toBeVisible();
    await expect(await size(canvas, i18n.t('toolkit.laptopSize'))).toBeChecked();
  },
};

/** The tablet size chosen: its button is the chosen one. */
export const TabletSize: Story = {
  parameters: { screen: 'tablet' },
  play: async ({ canvas }) => {
    await expect(await size(canvas, i18n.t('toolkit.tabletSizeFull'))).toBeChecked();
  },
};

/** Choosing a size asks the background to show the page at that size. */
export const ChooseSize: Story = {
  play: async ({ canvas }) => {
    await userEvent.click(await size(canvas, i18n.t('toolkit.phoneSizeFull')));
    await waitFor(() =>
      expect(background).toContainEqual({ type: 'view', data: { screen: 'phone' } }),
    );
  },
};

/** The element tool asks the page to select an element; the rectangle tool, to draw one. */
export const SelectOnThePage: Story = {
  play: async ({ canvas }) => {
    await userEvent.click(await button(canvas, i18n.t('toolkit.selectElement')));
    await waitFor(() => expect(page).toContainEqual({ type: MSG.selectStart, mode: 'element' }));
  },
};

export const DrawOnThePage: Story = {
  play: async ({ canvas }) => {
    await userEvent.click(await button(canvas, i18n.t('toolkit.drawArea')));
    await waitFor(() => expect(page).toContainEqual({ type: MSG.selectStart, mode: 'area' }));
  },
};

/** The comments, by the size they were made at; one of them opens its pin on the page. */
export const CommentList: Story = {
  parameters: {
    comments: [
      { text: 'The total price is wrong' },
      { text: 'The banner covers the menu', screen: 'tablet' },
    ],
  },
  play: async ({ canvas }) => {
    await userEvent.click(await button(canvas, i18n.t('toolkit.comments')));
    const list = await canvas.findByRole('listbox', { name: i18n.t('toolkit.comments') });
    await expect(within(list).getAllByRole('option')).toHaveLength(2);
    await userEvent.click(within(list).getByRole('option', { name: /total price/ }));
    await waitFor(() => expect(page.some((m) => m.type === MSG.reveal)).toBe(true));
  },
};

export const NoCommentsYet: Story = {
  parameters: { comments: [] },
  play: async ({ canvas }) => {
    await userEvent.click(await button(canvas, i18n.t('toolkit.comments')));
    await expect(await canvas.findByText(i18n.t('toolkit.noComments'))).toBeVisible();
  },
};

/** MAS-239: a box being recorded: its time, Pause and Save take the bar. */
export const RecordingABox: Story = {
  play: async ({ canvas }) => {
    await bar(canvas);
    await recBox(tab.id).setValue({ paused: false, elapsed: 12_000, at: Date.now() });
    await expect(await canvas.findByLabelText(i18n.t('toolkit.recTime'))).toHaveTextContent(
      /00:1\d/,
    );
    await expect(await button(canvas, i18n.t('toolkit.recPause'))).toBeVisible();
    await expect(await canvas.findByRole('button', { name: i18n.t('common.save') })).toBeVisible();
  },
};

/** MAS-253: Done opens the side panel on the session, then ends it. */
export const Done: Story = {
  play: async ({ canvas }) => {
    await userEvent.click(await canvas.findByRole('button', { name: i18n.t('toolkit.doneLabel') }));
    await waitFor(() => expect(background.map((r) => r.type)).toContain('openPanel'));
    await waitFor(async () => expect((await listSessions())[0]?.status).toBe(SESSION_STATUS.ended));
  },
};
