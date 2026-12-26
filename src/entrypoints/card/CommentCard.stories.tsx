// The comment card (#179): a saved comment, opened from its pin on the page. It reads and writes
// the comment in the local database itself: each story makes one first.
import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, mocked, userEvent, waitFor, within } from 'storybook/test';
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
import { ToolkitBar } from '@/features/toolkit/ToolkitBar';
import { CommentItem, type AiReply, type Origin } from '@/features/feedback/CommentItem';
import { useLive } from '@/lib/useLive';
import { Board, type Section } from '../../../.storybook/Board';
import { ChosenPage } from '../../../.storybook/ChosenPage';
import { nurse } from '../../../.storybook/chatFakes';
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
  decorators: [
    (Story, { parameters }) =>
      parameters.board ? Story() : <div className="w-[328px]">{Story()}</div>,
  ],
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

/** A click elsewhere closes the card: a reply she started is there when it opens again. */
export const UnfinishedReply: Story = {
  beforeEach: seed([{ text: 'The footer link is broken' }]),
  render: function Reopened() {
    const [open, setOpen] = useState(true);
    return (
      <>
        <button type="button" onClick={() => setOpen(!open)}>
          Open or close
        </button>
        {open && <CommentCard id={id} />}
      </>
    );
  },
  play: async ({ canvas }) => {
    const field = () => canvas.findByRole('combobox', { name: i18n.t('field.reply') });
    const press = () => userEvent.click(canvas.getByRole('button', { name: 'Open or close' }));
    await userEvent.type(await field(), 'Also on');
    await press();
    await expect(canvas.queryByRole('dialog')).toBeNull();
    await press();
    await expect(await field()).toHaveValue('Also on');
    // Sent, it doesn't come back.
    await userEvent.type(await field(), ' mobile{Enter}');
    await expect(await canvas.findByText('Also on mobile')).toBeVisible();
    await waitFor(async () => expect(await field()).toHaveValue(''));
    await press();
    await press();
    await expect(await field()).toHaveValue('');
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

/** An answer deleted: the room made under the card for its menu goes with it. */
export const DeleteAnswer: Story = {
  beforeEach: seed([{ text: 'The footer link is broken', answers: ['Only in French'] }]),
  play: async ({ canvas }) => {
    await canvas.findByText('Only in French');
    const more = canvas.getAllByRole('button', { name: i18n.t('common.more') });
    await userEvent.click(more.at(-1)!);
    const menu = within(document.body);
    await userEvent.click(await menu.findByRole('menuitem', { name: i18n.t('common.delete') }));
    await expect(document.querySelector('[role=dialog][style*="96px"]')).not.toBeNull();
    (await menu.findByRole('menuitem', { name: i18n.t('common.sure') })).focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(canvas.queryByText('Only in French')).toBeNull());
    await expect(document.querySelector('[role=dialog][style*="96px"]')).toBeNull();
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

/** A comment Prices wrote, validated: the AI's icon and name, and no Edit in its menu. */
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
    await canvas.findByText(i18n.t('chat.ai'));
    await userEvent.click(await canvas.findByRole('button', { name: i18n.t('common.more') }));
    const body = within(document.body);
    await body.findByRole('menuitem', { name: i18n.t('common.delete') });
    await expect(body.queryByRole('menuitem', { name: i18n.t('comment.edit') })).toBeNull();
  },
};

const ai = {
  onAskAgain: fn(),
  onAskInChat: fn(),
  onDelete: fn(() => Promise.resolve()),
} satisfies AiReply;
/** The comments of the board, by code. */
const ids: Record<string, string> = {};
/** The card beside the part she chose. */
function OnPage({
  code,
  state,
  gone,
  origin,
}: {
  code: string;
  state?: AiReply['state'];
  gone?: boolean;
  origin?: Origin;
}) {
  return (
    <ChosenPage
      height={code === 'G02' ? 'tall' : 'card'}
      gone={
        gone && (
          <ToolkitBar
            counts={{ laptop: 2, tablet: 1, phone: 1 }}
            size="laptop"
            onTool={fn()}
            onSize={fn()}
            onChat={fn()}
            onDone={fn()}
            onVideo={fn()}
          />
        )
      }
    >
      <CommentCard id={ids[code]!} gone={gone} ai={{ ...ai, state }} origin={origin} />
    </ChosenPage>
  );
}

type Said = { text: string; by?: 'ai' };
const MINE = 'The boots are too small on my phone.';
const ASK = 'Is the size clear here? @AI';
const ANSWER: Said = { text: 'No. It says “45 €” but not which sizes are left.', by: 'ai' };
const PRICE = { text: 'The price has no delivery cost.', by: 'ai' as const, minutes: 2 };
const SIZE = { text: "I can't see if my size is left.", minutes: 2 };
const LOOKING = { text: ASK, minutes: 0 };
/** Each code: her comment, how long ago, and what follows it. */
const talks: Record<
  string,
  { text: string; by?: 'ai'; minutes: number; images?: number; then?: Said[] }
> = {
  G01: { text: MINE, minutes: 29, images: 2 },
  G02: {
    text: MINE,
    minutes: 29,
    then: [
      { text: 'Also on the coat.' },
      { text: 'Which pictures are too small? @AI' },
      { text: 'The boots and the coat: under half the width of the others.', by: 'ai' },
      { text: 'And on a tablet? @AI' },
      { text: 'On a tablet, only the boots.', by: 'ai' },
    ],
  },
  G03: { text: MINE, minutes: 24 * 60 },
  G04: LOOKING,
  G05: { text: ASK, minutes: 1, then: [ANSWER] },
  G06: { text: ASK, minutes: 1 },
  G07: { text: ASK, minutes: 1 },
  G08: { text: 'Is the menu clear? @AI', minutes: 1 },
  G09: { text: ASK, minutes: 3, then: [ANSWER] },
  G10: { text: ASK, minutes: 1, then: [ANSWER] },
  G11: { text: MINE, minutes: 29 },
  G12: { text: MINE, minutes: 29, then: [{ text: 'Also on the coat.' }] },
  G13: PRICE,
  G14: PRICE,
  G15: SIZE,
  G16: SIZE,
};
async function seedBoard() {
  await connect();
  const { session } = await seedSession();
  const d = await db();
  const page = {
    session_id: session.id,
    page_url: 'https://shop.example/autumn',
    metadata: { viewport_width: 1280, viewport_height: 800 },
  };
  for (const [code, { text, by, minutes, images = 0, then = [] }] of Object.entries(talks)) {
    const at = Date.now() - minutes * 60_000;
    const shots = await Promise.all(
      Array.from({ length: images }, (_, n) => picture(`oklch(0.6 0.15 ${n * 90})`)),
    );
    const c = await addComment(
      {
        ...page,
        content: { text },
        ai_answer_id: by && (await addAiAnswer({ agent: AGENT.prices })).id,
      },
      undefined,
      undefined,
      shots,
    );
    if (by) Object.assign(c, await validateComment(c.id));
    await d.put('comments', { ...c, created_at: new Date(at).toISOString() });
    ids[code] = c.id;
    for (const [n, a] of then.entries()) {
      const answer = a.by && (await addAiAnswer({ comment_id: c.id, agent: AGENT.reading }));
      const reply = await addComment({
        ...page,
        parent_comment_id: c.id,
        content: { text: a.text },
        ai_answer_id: answer?.id,
      });
      const step = ((n + 1) * minutes * 60_000) / (then.length + 1);
      await d.put('comments', { ...reply, created_at: new Date(at + step).toISOString() });
    }
  }
}

const g = (
  code: string,
  label: string,
  more?: { state?: AiReply['state']; gone?: boolean; origin?: Origin },
) => ({
  code,
  label,
  view: <OnPage code={code} {...more} />,
});
const onSeeInChat = fn();
/** The design's board, "Comment card on the page", in its order. */
const sections: Section[] = [
  {
    title: 'She opens it',
    rows: [
      [
        g('G01', 'her comment'),
        g('G02', 'with replies, a long one'),
        g('G03', 'the part is gone', { gone: true }),
      ],
    ],
  },
  {
    title: 'The AI answers',
    rows: [
      [
        g('G04', 'the AI is looking', { state: 'looking' }),
        g('G05', 'the AI answered'),
        g('G06', 'nothing to say', { state: 'nothing' }),
      ],
      [
        g('G07', "it couldn't answer", { state: 'failed' }),
        g('G08', 'about somewhere else', { state: 'elsewhere' }),
      ],
    ],
  },
  {
    title: 'She goes on',
    rows: [
      [
        g('G09', 'she replies to the AI'),
        g('G10', 'the menu of an answer'),
        g('G11', 'she corrects it'),
      ],
    ],
  },
  {
    title: 'It comes from the chat',
    rows: [
      [
        g('G13', 'written by the AI', { origin: { onSeeInChat } }),
        g('G15', 'found by a client', { origin: { client: nurse, onSeeInChat } }),
      ],
    ],
  },
];
const at = async (canvas: ReturnType<typeof within>, code: string) => {
  const c = within(canvas.getByTestId(code));
  await c.findByRole('dialog', { name: i18n.t('card.comment') });
  return c;
};
const more = () => ({ name: i18n.t('common.more') });
/** A menu's item, once the menu has opened. */
const shown = async (name: string) => {
  const el = await item(name);
  await waitFor(() => expect(el).toBeVisible());
};
const item = (name: string) => within(document.body).findByRole('menuitem', { name });

/** Every state of the confirmed list; a menu opens one at a time, so G12 is a story of its own. */
export const AllVariations: Story = {
  parameters: { board: true, layout: 'fullscreen' },
  render: () => <Board sections={sections} width={540} />,
  beforeEach: seedBoard,
  play: async ({ canvas }) => {
    // Every agent answers as "AI".
    await expect(await (await at(canvas, 'G05')).findByText(i18n.t('chat.ai'))).toBeVisible();
    await expect((await at(canvas, 'G03')).getByText(i18n.t('card.gone'))).toBeVisible();
    // The long one scrolls, and its reply stays in the card.
    const long = await at(canvas, 'G02');
    const talk = long.getByText('Also on the coat.').closest('.overflow-y-auto')!;
    await expect(talk.scrollHeight).toBeGreaterThan(talk.clientHeight);
    await expect(talk.contains(long.getByRole('combobox'))).toBe(false);
    const fromEdge = (c: typeof long) =>
      c.getByRole('dialog').getBoundingClientRect().right -
      c.getAllByRole('button', more())[0]!.getBoundingClientRect().right;
    await expect(fromEdge(long)).toBe(fromEdge(await at(canvas, 'G05')));

    await userEvent.click(
      (await at(canvas, 'G07')).getByRole('button', { name: i18n.t('comment.askAgain') }),
    );
    await expect(ai.onAskAgain).toHaveBeenCalledOnce();
    await userEvent.click(
      (await at(canvas, 'G08')).getByRole('button', { name: i18n.t('comment.askInChat') }),
    );
    await expect(ai.onAskInChat).toHaveBeenCalledOnce();

    const reply = (await at(canvas, 'G09')).getByRole('combobox');
    await userEvent.type(reply, 'Where should I write them?');
    await userEvent.click((await at(canvas, 'G11')).getByRole('button', more()));
    await userEvent.click(await item(i18n.t('comment.edit')));
    await (await at(canvas, 'G11')).findByRole('combobox', { name: i18n.t('field.edit') });
    const menus = (await at(canvas, 'G10')).getAllByRole('button', more());
    await userEvent.click(menus.at(-1)!);
    await shown(i18n.t('comment.askAgain'));
    await shown(i18n.t('common.delete'));
  },
};

export const G12AreYouSure: Story = {
  name: 'G12 are you sure?',
  parameters: { board: true, layout: 'fullscreen' },
  render: () => (
    <Board sections={[{ title: 'She goes on', rows: [[g('G12', 'are you sure?')]] }]} width={540} />
  ),
  beforeEach: seedBoard,
  play: async ({ canvas }) => {
    const [mine] = (await at(canvas, 'G12')).getAllByRole('button', more());
    await userEvent.click(mine!);
    await userEvent.click(await item(i18n.t('common.delete')));
    await shown(i18n.t('common.sure'));
  },
};

/** To try by hand: reply, tag, correct, delete, close with the pin. */
export const TryIt: Story = {
  parameters: { board: true },
  render: () => (
    <div className="w-[540px]">
      <OnPage code="G05" />
    </div>
  ),
  beforeEach: seedBoard,
};

/** One state of "It comes from the chat", its menu open. */
const menuOf = (code: string, label: string, origin: Origin): Story => ({
  parameters: { board: true, layout: 'fullscreen' },
  render: () => (
    <Board
      sections={[{ title: 'It comes from the chat', rows: [[g(code, label, { origin })]] }]}
      width={540}
    />
  ),
  beforeEach: seedBoard,
  play: async ({ canvas }) => {
    await userEvent.click((await at(canvas, code)).getByRole('button', more()));
    await shown(i18n.t('common.delete'));
    // She didn't write it: no Edit.
    const names = within(document.body)
      .getAllByRole('menuitem')
      .map((m) => m.textContent);
    await expect(names).toEqual([
      ...(origin.onSeeInChat ? [i18n.t('comment.seeInChat')] : []),
      i18n.t('common.delete'),
    ]);
  },
});
export const G14ItsMenu: Story = {
  ...menuOf('G14', 'its menu', { onSeeInChat }),
  name: 'G14 its menu',
};
export const G16MessageGone: Story = {
  ...menuOf('G16', 'its message is gone', { client: nurse }),
  name: 'G16 its message is gone',
};

/** The same comments in the Comments tab: a client's closed, then open, with the same menu. */
export const FromTheChatInTheSidePanel: Story = {
  beforeEach: seedBoard,
  render: function InTheTab() {
    const [open, setOpen] = useState(false);
    const c = useLive(() => getComment(ids.G15!)).value;
    return c ? (
      <div className="w-84 rounded-card bg-surface p-small text-sm shadow-page">
        <CommentItem
          comment={c}
          open={open}
          onOpen={() => setOpen(true)}
          onClose={() => setOpen(false)}
          onShow={fn()}
          onEdit={fn()}
          origin={{ client: nurse, onSeeInChat }}
        />
      </div>
    ) : (
      <></>
    );
  },
  play: async ({ canvas }) => {
    onSeeInChat.mockClear();
    await canvas.findByText(nurse.name);
    await userEvent.click(canvas.getByRole('button', more()));
    await userEvent.click(await item(i18n.t('comment.seeInChat')));
    await expect(onSeeInChat).toHaveBeenCalledOnce();
  },
};
