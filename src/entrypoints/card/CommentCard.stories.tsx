// The comment card (#179): a saved comment, opened from its pin on the page. It reads and writes
// the comment in the local database itself: each story makes one first.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, mocked, userEvent, waitFor, within } from 'storybook/test';
import { i18n } from '#i18n';
import { useTeamMembers } from '@/features/board/useMentions';
import {
  AGENT,
  SCREEN,
  addAiAnswer,
  addChatMessage,
  addComment,
  claimComment,
  db,
  getComment,
  validateComment,
} from '@/lib/db';
import { connect, members, picture, seedSession } from '../../../.storybook/fakes';
import { CommentCard } from './CommentCard';

/** The comment the story made, for its render and its play. */
let id = '';
const seed =
  (...args: Parameters<typeof seedSession>) =>
  async () => {
    await connect();
    id = (await seedSession(...args)).comments[0]!.id;
  };

const meta = {
  title: 'Page/Comment card',
  component: CommentCard,
  args: { id: '' },
  // As in its frame on the page.
  decorators: [(Story) => <div className="w-[360px]">{Story()}</div>],
  render: (args) => <CommentCard {...args} id={id} />,
  beforeEach: () => {
    mocked(useTeamMembers).mockReturnValue(members);
  },
} satisfies Meta<typeof CommentCard>;
export default meta;
type Story = StoryObj<typeof meta>;

const card = (canvas: ReturnType<typeof within>) =>
  canvas.findByRole('dialog', { name: i18n.t('card.comment') });
/** Thumbnails: "<what>: open full screen", in either language. */
const thumbnails = (canvas: ReturnType<typeof within>) => {
  // Read at play time: the toolbar's language is set by then, not when this file loads.
  const fullScreen = i18n.t('media.openFull', ['']).trim();
  return canvas.findAllByRole('button', { name: (n: string) => n.endsWith(fullScreen) });
};

export const TextOnly: Story = {
  beforeEach: seed([{ text: 'The total price is wrong after the coupon' }]),
  play: async ({ canvas }) => {
    await expect(await card(canvas)).toHaveTextContent('The total price is wrong after the coupon');
    await expect(canvas.getByRole('combobox', { name: i18n.t('field.reply') })).toBeVisible();
  },
};

/** MAS-240: the media under the text, the comment's screenshot first, then its images. */
export const WithMedia: Story = {
  beforeEach: async () =>
    seed([
      {
        text: 'The banner covers the menu on tablet',
        shot: await picture('oklch(0.5461 0.2152 262.88)'),
        images: [
          await picture('oklch(0.6271 0.1699 149.21)'),
          await picture('oklch(0.5771 0.2152 27.33)'),
        ],
      },
    ])(),
  play: async ({ canvas }) => {
    await expect(await thumbnails(canvas)).toHaveLength(3);
  },
};

/** A thumbnail opens the picture full screen. */
export const OpenImage: Story = {
  beforeEach: WithMedia.beforeEach,
  play: async ({ canvas }) => {
    const [first] = await thumbnails(canvas);
    await userEvent.click(first!);
    await waitFor(() => expect(document.querySelector('.yarl__root')).not.toBeNull());
  },
};

/** UC-15: answers under the comment, oldest first. */
export const WithAnswers: Story = {
  beforeEach: seed([
    {
      text: 'The footer link is broken',
      answers: ['Only on the French page', 'Fixed in the English one already'],
    },
  ]),
  play: async ({ canvas }) => {
    const text = (await card(canvas)).textContent!;
    await expect(text.indexOf('Only on the French page')).toBeLessThan(
      text.indexOf('Fixed in the English one already'),
    );
  },
};

/** Answering adds it under the comment, and the reply field is empty for the next one. */
export const Reply: Story = {
  beforeEach: seed([{ text: 'The footer link is broken' }]),
  play: async ({ canvas }) => {
    const reply = await canvas.findByRole('combobox', { name: i18n.t('field.reply') });
    await userEvent.type(reply, 'Also on mobile{Enter}');
    await expect(await canvas.findByText('Also on mobile')).toBeVisible();
    await waitFor(() => expect(reply).toHaveValue(''));
  },
};

/** UC-32: ⋯ then Edit; Enter saves the new text in the database. */
export const Edit: Story = {
  beforeEach: seed([{ text: 'The price is wrong' }]),
  play: async ({ canvas }) => {
    await userEvent.click(await canvas.findByRole('button', { name: i18n.t('common.more') }));
    await userEvent.click(
      await within(document.body).findByRole('menuitem', { name: i18n.t('comment.edit') }),
    );
    const field = await canvas.findByRole('combobox', { name: i18n.t('field.edit') });
    await userEvent.clear(field);
    await userEvent.type(field, 'The price is wrong after the coupon{Enter}');
    await expect(await canvas.findByText('The price is wrong after the coupon')).toBeVisible();
    await expect((await getComment(id))?.content.text).toBe('The price is wrong after the coupon');
  },
};

/** UC-33: Delete asks in the menu ("Are you sure?"), then deletes the comment. */
export const Delete: Story = {
  beforeEach: seed([{ text: 'Not a problem after all' }]),
  play: async ({ canvas }) => {
    await userEvent.click(await canvas.findByRole('button', { name: i18n.t('common.more') }));
    const menu = within(document.body);
    await userEvent.click(await menu.findByRole('menuitem', { name: i18n.t('common.delete') }));
    // The second press confirms. A quick second click counts as a double click, which never
    // deletes (useConfirmDelete): confirm with the keyboard, as a reviewer can.
    (await menu.findByRole('menuitem', { name: i18n.t('common.sure') })).focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(async () => expect(await getComment(id)).toBeUndefined());
  },
};

/** Requested from Linear, not confirmed yet: no menu, no reply; it says so. */
export const WaitingToBeSent: Story = {
  beforeEach: async () => {
    await seed([{ text: 'The checkout button is grey' }])();
    await claimComment(id, () => 'Checkout · The checkout button is grey');
  },
  play: async ({ canvas }) => {
    await expect(await card(canvas)).toHaveTextContent(i18n.t('list.unconfirmed'));
    await expect(canvas.queryByRole('button', { name: i18n.t('common.more') })).toBeNull();
  },
};

/** Sent: a link to its issue, nothing left to change here. */
export const Sent: Story = {
  beforeEach: async () => {
    await seed([{ text: 'The checkout button is grey' }])();
    const { issue } = await claimComment(id, () => 'Checkout · The checkout button is grey');
    await (
      await db()
    ).put('issues', {
      ...issue,
      external_id: 'SHOP-42',
      url: 'https://linear.app/shop/issue/SHOP-42',
    });
  },
  play: async ({ canvas }) => {
    // "Sent · SHOP-42" in place of the time, and the issue behind the icon at the right.
    await canvas.findByText(i18n.t('comment.sentAs', ['SHOP-42']));
    await canvas.findByRole('button', { name: i18n.t('comment.openIssue') });
    await expect(canvas.queryByRole('combobox', { name: i18n.t('field.reply') })).toBeNull();
  },
};

/** A comment Prices wrote, validated: the agent's icon and name, and no Edit in its menu. */
export const WrittenByAnAgent: Story = {
  beforeEach: async () => {
    await connect();
    const { session } = await seedSession();
    const m = await addChatMessage({
      session_id: session.id,
      page_url: 'https://shop.example/checkout',
      screen: SCREEN.laptop,
    });
    const a = await addAiAnswer({ chat_message_id: m.id, agent: AGENT.prices });
    const c = await addComment({
      page_url: 'https://shop.example/checkout',
      metadata: { viewport_width: 1280, viewport_height: 800 },
      session_id: session.id,
      ai_answer_id: a.id,
      content: { text: 'The delivery fee appears only on the last step.' },
    });
    id = (await validateComment(c.id)).id;
  },
  play: async ({ canvas }) => {
    await canvas.findByText(i18n.t('agents.prices'));
    await userEvent.click(await canvas.findByRole('button', { name: i18n.t('common.more') }));
    const body = within(document.body);
    await body.findByRole('menuitem', { name: i18n.t('common.delete') });
    await expect(body.queryByRole('menuitem', { name: i18n.t('comment.edit') })).toBeNull();
  },
};
