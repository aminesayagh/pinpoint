// "Activity": the two variations of the design, on its own year, then a quiet and an empty one.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, screen, userEvent, waitFor, within } from 'storybook/test';
import { ActivityCard } from './ActivityCard';

// The design's year, a letter or a digit a day (h is 17), from Monday 29 December 2025.
const YEAR =
  '101100011110001110000011100020003003200000233220023230002002010333030143420003024001245501100035114426001335051030076116373711565631145436106575511668362267373116857321684761244668128589611a858822a5758019580822867b6128559712865bb0197567319aa9a12c690812b86092167a6d3266b6710ba596025d8da236c69b1266ab9228ebbc12ea9be326af8f23e6d8c327be7g34g6agg23bda9a32efdbg320ghge44';
const comments = [...YEAR].map((c) => parseInt(c, 18));
const counts = {
  comments,
  issues: comments.map((n) => Math.floor(n / 3)),
  stories: comments.map((n, i) => (i % 3 ? 0 : Math.ceil(n / 5))),
};

const meta = {
  title: 'Dashboard/Activity',
  component: ActivityCard,
  args: { counts, today: new Date(2026, 11, 27) },
  decorators: [
    (Story) => (
      <div className="w-252">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ActivityCard>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Move the mouse over the days, or press Tab then the arrows. The tabs change what is counted. */
export const Year: Story = { name: 'H01 The year' };

export const OnADay: Story = {
  name: 'H02 The mouse on a day',
  play: async ({ canvasElement }) => {
    const year = within(canvasElement).getByRole('slider');
    const { left, top } = year.children[48 * 7 + 1]!.getBoundingClientRect(); // Tuesday 1 December
    await userEvent.pointer({ target: year, coords: { clientX: left + 4, clientY: top + 4 } });
    await waitFor(() => expect(screen.getByRole('tooltip')).toHaveTextContent('6 comments · '));
    await expect(year).toHaveAttribute('aria-valuetext', '6 comments, Tuesday, December 1');
    // Its black dot is over the day: no other one has moved.
    const now = year.children[48 * 7 + 1]!.getBoundingClientRect();
    await expect([now.left, now.top]).toEqual([left, top]);
    await expect(year.scrollWidth).toBe(year.clientWidth);
  },
};

export const IssuesSent: Story = {
  name: 'Issues sent chosen',
  play: async ({ canvasElement }) => {
    const card = within(canvasElement);
    await expect(card.getByText('1,714')).toBeVisible();
    await userEvent.click(card.getByRole('radio', { name: 'Issues sent' }));
    await expect(card.getByText('issues sent in 12 months')).toBeVisible();
  },
};

/** The arrows go from day to day: up and down in the week, left and right between weeks. */
export const Keyboard: Story = {
  play: async ({ canvasElement }) => {
    const year = within(canvasElement).getByRole('slider');
    await userEvent.tab();
    await userEvent.tab();
    await expect(year).toHaveFocus();
    await expect(year).toHaveAttribute('aria-valuetext', '4 comments, Sunday, December 27');
    await userEvent.keyboard('{ArrowUp}{ArrowUp}{ArrowLeft}{ArrowRight}{ArrowRight}');
    await expect(year).toHaveAttribute('aria-valuetext', '14 comments, Friday, December 25');
  },
};

/** A new product owner, on a Wednesday: three days only, and the week isn't over. */
export const JustStarted: Story = {
  name: 'Just started',
  args: {
    counts: { comments: [1, 0, 3], issues: [], stories: [] },
    today: new Date(2026, 11, 30),
  },
};
