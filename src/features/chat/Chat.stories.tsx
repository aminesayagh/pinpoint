// The chat of a session (#184): the Prices agent's answer in each of its states, from rows written
// in the local database as the background writes them. Nothing calls the AI here.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { i18n } from '#i18n';
import {
  AGENT,
  AI_ANSWER_STATUS,
  SCREEN,
  addAiAnswer,
  addChatMessage,
  addComment,
  getComment,
  listChat,
  setAiAnswer,
  validateComment,
} from '@/lib/db';
import { MSG } from '@/lib/messageNames';
import { fakeBackground, reviewedTab, seedSession } from '../../../.storybook/fakes';
import { Chat } from './Chat';

type State = 'none' | 'checking' | 'answered' | 'validated' | 'nothing' | 'failed';

const url = 'https://shop.example/checkout';
const page = { page_url: url, metadata: { viewport_width: 1280, viewport_height: 800 } };
const problems = [
  {
    text: 'The delivery fee appears only on the last step.',
    why_it_matters:
      'A client sees €84 in the cart and €93.90 at payment: they stop trusting the total.',
  },
  {
    text: '"Free returns" has no condition next to it.',
    why_it_matters: 'Clients who find a fee later ask for a refund.',
  },
];

/** The session the story made, and what the background received. */
let sessionId = '';
let tabId = 0;
let received: { type: string }[] = [];

/** One run of Prices, as the background writes it, stopped at `state`. */
async function seed(state: State) {
  const { session } = await seedSession();
  sessionId = session.id;
  tabId = (await reviewedTab(url, true)).id;
  received = fakeBackground();
  if (state === 'none') return;
  const m = await addChatMessage({ session_id: sessionId, page_url: url, screen: SCREEN.laptop });
  const a = await addAiAnswer({ chat_message_id: m.id, agent: AGENT.prices });
  if (state === 'checking') return;
  if (state === 'failed') return setAiAnswer(a.id, { status: AI_ANSWER_STATUS.failed });
  if (state !== 'nothing')
    for (const p of problems) {
      // Listed by their time: two in the same millisecond would come in any order.
      await new Promise((ok) => setTimeout(ok, 5));
      await addComment({
        ...page,
        page_title: 'Checkout',
        session_id: sessionId,
        ai_answer_id: a.id,
        content: { ...p, developer_text: 'Never shown in the panel.' },
      });
    }
  await setAiAnswer(a.id, { status: AI_ANSWER_STATUS.answered });
}

const meta = {
  title: 'Side panel/Chat',
  component: Chat,
  args: { sessionId: '', items: [], pins: 'none' },
  parameters: { state: 'answered' satisfies State },
  // As wide as the side panel, with its margin (<main> in App.tsx).
  decorators: [(Story) => <div className="flex w-[360px] flex-col p-medium">{Story()}</div>],
  render: (args) => <Chat {...args} sessionId={sessionId} />,
  beforeEach: ({ parameters }) => seed(parameters.state as State),
} satisfies Meta<typeof Chat>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The drafts' lines, named by their text. */
/** The drafts' texts, once they show. */
const drafts = (canvas: ReturnType<typeof within>) =>
  Promise.all(problems.map((p) => canvas.findByText(p.text)));
/** A draft's check: "Validate: …" with its text, as in the Comments tab. */
const checks = { name: (n: string) => n.startsWith(i18n.t('list.validateIt', [''])) };

/** No agent ran yet: only the list of agents, Prices alone. */
export const Empty: Story = {
  parameters: { state: 'none' },
  play: async ({ canvas }) => {
    await canvas.findByText(i18n.t('agents.what'));
    await expect(canvas.queryByText(i18n.t('chat.nothing'))).toBeNull();
  },
};

/** A click on Prices asks the background to run it on the open tab. */
export const RunPrices: Story = {
  parameters: { state: 'none' },
  play: async ({ canvas }) => {
    const prices = await canvas.findByRole('button', { name: new RegExp(i18n.t('agents.prices')) });
    await waitFor(() => expect(prices).toBeEnabled());
    await userEvent.click(prices);
    await waitFor(() =>
      expect(received).toContainEqual({
        type: MSG.runAgent,
        sessionId,
        tabId,
        agent: AGENT.prices,
      }),
    );
  },
};

/** W08.2: the answer is on its way; Prices isn't offered again meanwhile. */
export const Checking: Story = {
  parameters: { state: 'checking' },
  play: async ({ canvas }) => {
    await canvas.findByText(i18n.t('chat.checking'));
    const prices = await canvas.findByRole('button', {
      name: new RegExp(i18n.t('agents.pricesWhat')),
    });
    await expect(prices).toBeDisabled();
  },
};

/**
 * W16.10: a click opens a draft, to read it before validating it: its whole text and why it
 * matters. Opened, its check is still its one action: no menu, no reply. Another click closes it.
 */
export const OpenDraft: Story = {
  play: async ({ canvas }) => {
    await drafts(canvas);
    await expect(canvas.queryByText(problems[0]!.why_it_matters, { exact: false })).toBeNull();
    const open = canvas.getByRole('button', { name: i18n.t('list.open', [problems[0]!.text]) });
    await userEvent.click(open);
    await canvas.findByText(problems[0]!.why_it_matters, { exact: false });
    await expect(canvas.getAllByRole('button', checks)).toHaveLength(2);
    await expect(canvas.queryByRole('button', { name: i18n.t('common.more') })).toBeNull();
    await expect(canvas.queryByPlaceholderText(i18n.t('field.reply'))).toBeNull();
    await userEvent.click(canvas.getByRole('button', { name: i18n.t('comment.closeIt') }));
    await waitFor(() =>
      expect(canvas.queryByText(problems[0]!.why_it_matters, { exact: false })).toBeNull(),
    );
  },
};

/** W08.3: what is wrong, one draft per problem, in the comment list's card. */
export const Answered: Story = {
  play: async ({ canvas }) => {
    await canvas.findByText(i18n.t('agents.pricesFound'));
    await drafts(canvas);
    await expect(canvas.queryByText('Never shown in the panel.')).toBeNull();
  },
};

/** UC-244: its check validates a draft, which then has its menu in place of the check. */
export const Validate: Story = {
  play: async ({ canvas }) => {
    await drafts(canvas);
    const [check] = canvas.getAllByRole('button', checks);
    await userEvent.click(check!);
    await canvas.findByRole('button', { name: i18n.t('common.more') });
    // The check fades out: wait for it to go.
    await waitFor(() => expect(canvas.getAllByRole('button', checks)).toHaveLength(1));
  },
};

/** A draft has one action, its check: no menu until it is validated (board W16.10). */
export const DraftHasOneAction: Story = {
  play: async ({ canvas }) => {
    await drafts(canvas);
    await expect(canvas.getAllByRole('button', checks)).toHaveLength(2);
    await expect(canvas.queryByRole('button', { name: i18n.t('common.more') })).toBeNull();
  },
};

/**
 * Validated, the line keeps its place, without a number, and gets the comment's menu: Show on the
 * page and Delete, no Edit (an agent wrote it).
 */
export const Validated: Story = {
  beforeEach: async () => {
    await validateComment((await draftId(0))!);
  },
  play: async ({ canvas }) => {
    await canvas.findByText(problems[0]!.text);
    await expect(canvas.queryByText('#1')).toBeNull();
    await userEvent.click(await canvas.findByRole('button', { name: i18n.t('common.more') }));
    const body = within(document.body);
    await body.findByRole('menuitem', { name: i18n.t('comment.show') });
    await body.findByRole('menuitem', { name: i18n.t('common.delete') });
    await expect(body.queryByRole('menuitem', { name: i18n.t('comment.edit') })).toBeNull();
  },
};

/** A validated comment's menu deletes it, after "Are you sure?". */
export const DeleteValidated: Story = {
  beforeEach: async () => {
    await validateComment((await draftId(0))!);
  },
  play: async ({ canvas }) => {
    const id = await draftId(0);
    await userEvent.click(await canvas.findByRole('button', { name: i18n.t('common.more') }));
    const body = within(document.body);
    await userEvent.click(await body.findByRole('menuitem', { name: i18n.t('common.delete') }));
    const sure = await body.findByRole('menuitem', { name: i18n.t('common.sure') });
    sure.focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(async () => expect(await getComment(id!)).toBeUndefined());
    // The line fades out first.
    await waitFor(() => expect(canvas.queryByText(problems[0]!.text)).toBeNull(), {
      timeout: 3000,
    });
  },
};

/** W08.4: nothing found; nothing is written to fill the space. */
export const NothingToReport: Story = {
  parameters: { state: 'nothing' },
  play: async ({ canvas }) => {
    await canvas.findByText(i18n.t('chat.nothing'));
  },
};

/** The agent couldn't answer: Try again runs it once more. */
export const NotAnswered: Story = {
  parameters: { state: 'failed' },
  play: async ({ canvas }) => {
    await canvas.findByText(i18n.t('chat.notAnswered'));
    await userEvent.click(await canvas.findByRole('button', { name: i18n.t('chat.tryAgain') }));
    await waitFor(() =>
      expect(received).toContainEqual({
        type: MSG.runAgent,
        sessionId,
        tabId,
        agent: AGENT.prices,
      }),
    );
  },
};

/** Prices is checking again: the old failed answer can't start a second check. */
export const NotAnsweredThenChecking: Story = {
  parameters: { state: 'failed' },
  play: async ({ canvas }) => {
    const again = await canvas.findByRole('button', { name: i18n.t('chat.tryAgain') });
    await waitFor(() => expect(again).toBeEnabled());
    const m = await addChatMessage({ session_id: sessionId, page_url: url, screen: SCREEN.laptop });
    await addAiAnswer({ chat_message_id: m.id, agent: AGENT.prices });
    await waitFor(() => expect(again).toBeDisabled());
  },
};

async function draftId(n: number) {
  return (await listChat(sessionId))[0]?.answers[0]?.comments[n]?.id;
}
