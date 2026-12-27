// The Comments tab (#184): the reviewer's comments, an agent's validated one, and the AI drafts
// at the bottom (board: comment-list, comment-list.only-drafts, ended-session.only-drafts).
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { i18n } from '#i18n';
import {
  AGENT,
  AI_ANSWER_STATUS,
  SCREEN,
  addAiAnswer,
  addChatMessage,
  addComment,
  claimComment,
  confirmIssue,
  listComments,
  listDrafts,
  setAiAnswer,
  validateComment,
} from '@/lib/db';
import { useLive } from '@/lib/useLive';
import { connect, seedSession } from '../../../.storybook/fakes';
import { FeedbackList } from './FeedbackList';

const url = 'https://shop.example/checkout';
const page = {
  page_url: url,
  page_title: 'Checkout',
  metadata: { viewport_width: 1280, viewport_height: 800 },
};
const fee = 'The delivery fee appears only on the last step.';
const returns = '"Free returns" has no condition next to it.';

let sessionId = '';

/** The reviewer's comments (`mine`), and Prices' answer with its drafts, `validated` first. */
async function seed({ mine = 1, drafts = 2, validated = 0 }) {
  await connect();
  const { session } = await seedSession(
    Array.from({ length: mine }, (_, i) => ({
      text: `The size list hides the last size (${i + 1})`,
    })),
  );
  sessionId = session.id;
  const m = await addChatMessage({ session_id: sessionId, page_url: url, screen: SCREEN.laptop });
  const a = await addAiAnswer({ chat_message_id: m.id, agent: AGENT.prices });
  const made = [];
  for (const text of [fee, returns].slice(0, drafts)) {
    // Listed by their time: two in the same millisecond would come in any order.
    await new Promise((ok) => setTimeout(ok, 5));
    made.push(
      await addComment({ ...page, session_id: sessionId, ai_answer_id: a.id, content: { text } }),
    );
  }
  await setAiAnswer(a.id, { status: AI_ANSWER_STATUS.answered });
  for (const c of made.slice(0, validated)) await validateComment(c.id);
}

/** The list as the session view gives it, read live; `ended`: with the checkboxes. */
function Tab({ ended }: { ended: boolean }) {
  const items = useLive(() => listComments(sessionId), sessionId).value;
  const drafts = useLive(() => listDrafts(sessionId), sessionId).value;
  const [checked, setChecked] = useState(new Set<string>());
  if (!items) return null;
  return (
    <FeedbackList
      items={items}
      drafts={drafts}
      pins="none"
      select={ended ? { checked, onChange: setChecked } : undefined}
    />
  );
}

const meta = {
  title: 'Side panel/Comments',
  component: Tab,
  args: { ended: false },
  parameters: { seed: {} },
  // As wide as the side panel, with its margin (<main> in App.tsx).
  decorators: [(Story) => <div className="w-[360px] p-medium">{Story()}</div>],
  beforeEach: ({ parameters }) => seed(parameters.seed as Parameters<typeof seed>[0]),
} satisfies Meta<typeof Tab>;
export default meta;
type Story = StoryObj<typeof meta>;

const validateOf = (text: string) => i18n.t('list.validateIt', [text]);

/** comment-list: the reviewer's comment, then the group Drafts at the bottom. */
export const WithDrafts: Story = {
  play: async ({ canvas }) => {
    await canvas.findByText(i18n.t('list.drafts'));
    await canvas.findByRole('button', { name: validateOf(fee) });
    await canvas.findByRole('button', { name: validateOf(returns) });
    // A draft has no number.
    await expect(canvas.queryByText('#2')).toBeNull();
  },
};

/** comment-list.only-drafts: nothing validated yet, only the group Drafts. */
export const OnlyDrafts: Story = {
  parameters: { seed: { mine: 0 } },
  play: async ({ canvas }) => {
    await canvas.findByText(i18n.t('list.drafts'));
    await expect(canvas.queryByText(i18n.t('list.empty'))).toBeNull();
  },
};

/** A draft opens to be read: its whole text, its check, and nothing else (no menu, no reply). */
export const OpenDraft: Story = {
  play: async ({ canvas }) => {
    // The draft's own row: the one with its check.
    const check = await canvas.findByRole('button', { name: validateOf(fee) });
    const row = check.closest<HTMLElement>('li')!;
    await userEvent.click(
      await within(row).findByRole('button', { name: i18n.t('list.open', [fee]) }),
    );
    await canvas.findByRole('button', { name: i18n.t('comment.closeIt') });
    await canvas.findByRole('button', { name: validateOf(fee) });
    await expect(canvas.getAllByRole('button', { name: i18n.t('common.more') })).toHaveLength(1);
    await expect(canvas.queryByPlaceholderText(i18n.t('field.reply'))).toBeNull();
  },
};

/** A draft whose whole text fits, with nothing else to show, doesn't open; one that is cut does. */
export const WholeDraft: Story = {
  play: async ({ canvas }) => {
    await canvas.findByRole('button', { name: i18n.t('list.open', [fee]) });
    await expect(canvas.queryByRole('button', { name: i18n.t('list.open', [returns]) })).toBeNull();
    await userEvent.click(canvas.getByText(returns));
    await expect(canvas.queryByRole('button', { name: i18n.t('comment.closeIt') })).toBeNull();
  },
};

/** With the keyboard, Space takes a comment, the arrows move it, Space again saves its place. */
export const MoveWithTheKeyboard: Story = {
  parameters: { seed: { mine: 3, drafts: 0 } },
  play: async ({ canvas }) => {
    const text = (n: number) => `The size list hides the last size (${n})`;
    const row = async (n: number) => (await canvas.findByText(text(n))).closest('li')!;
    const order = async () =>
      (await listComments(sessionId))
        .toSorted((a, b) => a.sequence_number - b.sequence_number)
        .map((c) => c.content.text);

    const shown = () => canvas.getAllByRole('listitem').map((li) => li.textContent);
    const second = async (n: number) =>
      waitFor(() => expect(shown()[1]).toContain(text(n)), { timeout: 3000 });
    /** Takes the first comment and moves it down: each key once the one before shows. */
    const moveDown = async (n: number) => {
      const li = await row(n);
      li.focus();
      await userEvent.keyboard(' ');
      await waitFor(() => expect(li).toHaveAttribute('data-moving'));
      // Motion moves it once it has measured the list, a few frames after it shows.
      await new Promise((ok) => setTimeout(ok, 300));
      await userEvent.keyboard('{ArrowDown}');
      await second(n);
    };

    await moveDown(1);
    await userEvent.keyboard(' ');
    await waitFor(async () => expect(await order()).toEqual([text(2), text(1), text(3)]));
    // Saved: the comment keeps the keyboard.
    await expect(await row(1)).toHaveFocus();

    // Esc puts it back where it was taken, and saves nothing.
    await moveDown(2);
    await userEvent.keyboard('{Escape}');
    await second(1);
    await expect(await order()).toEqual([text(2), text(1), text(3)]);
  },
};

/** With a sent comment first, the keyboard still reaches the drafts, and loses its place nowhere. */
export const ReachDraftsAfterASentOne: Story = {
  parameters: { seed: { mine: 3, drafts: 0 } },
  play: async ({ canvas }) => {
    const text = (n: number) => `The size list hides the last size (${n})`;
    await canvas.findByText(text(1));
    const [first] = (await listComments(sessionId)).toSorted(
      (a, b) => a.sequence_number - b.sequence_number,
    );
    await claimComment(first!.id, () => text(1));
    await confirmIssue(first!.id, 'WEB-51', 'https://linear.app/shop/issue/WEB-51');
    const row = (n: number) => canvas.getByText(text(n)).closest('li')!;
    // Sent: it has no handle any more.
    const handle = i18n.t('list.reorder', [text(1)]);
    await waitFor(() => expect(row(1).querySelector(`[aria-label="${handle}"]`)).toBeNull());
    // Motion moves the keyboard once it has measured the list, a few frames after it shows.
    await new Promise((ok) => setTimeout(ok, 300));

    await userEvent.tab();
    await expect(row(1)).toHaveFocus();
    // A sent comment can't be taken.
    await userEvent.keyboard(' ');
    await expect(row(1)).not.toHaveAttribute('data-moving');
    await userEvent.keyboard('{ArrowDown}');
    await expect(row(2)).toHaveFocus();
    // Tab goes on to the card's own buttons, not to the handle, which is the mouse's.
    await userEvent.tab();
    await expect(document.activeElement).toHaveAccessibleName(i18n.t('common.more'));
  },
};

/** An open comment closes with a click on its top line, but not while a reply is being written. */
export const CloseFromTopLine: Story = {
  parameters: { seed: { mine: 1, drafts: 0 } },
  play: async ({ canvas }) => {
    const mine = 'The size list hides the last size (1)';
    await userEvent.click(await canvas.findByRole('button', { name: i18n.t('list.open', [mine]) }));
    const reply = await canvas.findByRole('textbox', { name: i18n.t('field.reply') });
    await userEvent.type(reply, 'Same');
    const time = () => canvas.getByText(i18n.t('common.justNow'));
    await userEvent.click(time());
    await expect(reply).toHaveTextContent('Same');
    await userEvent.clear(reply);
    await userEvent.click(time());
    await canvas.findByRole('button', { name: i18n.t('list.open', [mine]) });
  },
};

/** In the ended session, a draft keeps its unchecked checkbox, and opens too. */
export const EndedOpenDraft: Story = {
  args: { ended: true },
  parameters: { seed: { mine: 0, drafts: 1 } },
  play: async ({ canvas }) => {
    await userEvent.click(await canvas.findByRole('button', { name: i18n.t('list.open', [fee]) }));
    await canvas.findByRole('button', { name: i18n.t('comment.closeIt') });
    await expect(await canvas.findByRole('checkbox', { name: validateOf(fee) })).not.toBeChecked();
    await expect(canvas.queryByRole('button', { name: i18n.t('common.more') })).toBeNull();
  },
};

/** A draft's check validates it: it leaves Drafts and goes with the others, with their menu. */
export const ValidateFromList: Story = {
  play: async ({ canvas }) => {
    await userEvent.click(await canvas.findByRole('button', { name: validateOf(fee) }));
    await waitFor(() =>
      expect(canvas.getAllByRole('button', { name: i18n.t('common.more') })).toHaveLength(2),
    );
    await waitFor(() => expect(canvas.queryByRole('button', { name: validateOf(fee) })).toBeNull());
    await canvas.findByRole('button', { name: validateOf(returns) });
  },
};

/** A comment validated from an agent shows the agent's icon and name, and has no Edit. */
export const AgentComment: Story = {
  parameters: { seed: { mine: 1, drafts: 1, validated: 1 } },
  play: async ({ canvas }) => {
    await canvas.findByText(i18n.t('chat.ai'));
    await expect(canvas.queryByText(i18n.t('list.drafts'))).toBeNull();
    const menus = await canvas.findAllByRole('button', { name: i18n.t('common.more') });
    await userEvent.click(menus[1]!);
    const body = within(document.body);
    await body.findByRole('menuitem', { name: i18n.t('common.delete') });
    await expect(body.queryByRole('menuitem', { name: i18n.t('comment.edit') })).toBeNull();
  },
};

/**
 * ended-session.only-drafts: in the ended session, a draft has an unchecked checkbox; checking it
 * validates it, and it comes among the comments to send.
 */
export const EndedOnlyDrafts: Story = {
  args: { ended: true },
  parameters: { seed: { mine: 0, drafts: 1 } },
  play: async ({ canvas }) => {
    const box = await canvas.findByRole('checkbox', { name: validateOf(fee) });
    await expect(box).not.toBeChecked();
    await userEvent.click(box);
    await waitFor(() => expect(canvas.queryByText(i18n.t('list.drafts'))).toBeNull());
    await canvas.findByText(i18n.t('chat.ai'));
  },
};
