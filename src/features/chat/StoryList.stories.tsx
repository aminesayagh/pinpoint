// "List of stories" (#184): the variations of the design, opened by the field's stories icon.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { i18n } from '#i18n';
import { useImageInput } from '@/features/feedback/PastedImages';
import { Board, type Section } from '../../../.storybook/Board';
import { clients, manyClients, now, nurse } from '../../../.storybook/chatFakes';
import { MessageField } from './MessageField';
import type { Story as Told } from './StoryList';

const picked = fn();
const asked = fn();
const LONG = 'Buy running shoes in size 42 and have them delivered to a relay point';
const told = (text: string, client = nurse, daysAgo = 0): Told => ({
  id: text,
  text,
  client,
  at: daysAgo ? new Date(Date.now() - daysAgo * 86_400_000).toISOString() : now(),
});
const few = [
  told('Buy running shoes in size 42'),
  told('Return a pair of shoes', clients[1]),
  told('Find the delivery price', clients[2], 8),
];
const many = [
  ...few,
  told('Buy a gift for my sister', manyClients[5], 14),
  told('Compare two pairs of shoes', clients[2], 16),
  told('Find where my order is', manyClients[3], 22),
];

function Field({ stories, stop }: { stories: Told[]; stop?: boolean }) {
  const [text, setText] = useState('');
  return (
    <div className="flex h-112 flex-col justify-end">
      <div className="-m-medium bg-surface p-medium">
        <MessageField
          text={text}
          setText={setText}
          images={useImageInput()}
          clients={clients}
          onTag={() => {}}
          onNewClient={() => {}}
          stories={stories}
          onStory={picked}
          onNewStory={asked}
          onSend={() => {}}
          onStop={stop ? () => {} : undefined}
        />
      </div>
    </div>
  );
}
const one = (code: string, label: string, stories: Told[], stop?: boolean): Section[] => [
  {
    title: 'List of stories',
    rows: [[{ code, label, view: <Field stories={stories} stop={stop} /> }]],
  },
];

const meta = {
  title: 'Chat/7 List of stories',
  component: Board,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof Board>;
export default meta;
type Story = StoryObj<typeof meta>;

const body = within(document.body);
const open = async (rows: number) => {
  await userEvent.click(body.getByRole('button', { name: i18n.t('chat.stories') }));
  await waitFor(() => expect(body.getAllByRole('menuitem')).toHaveLength(rows));
};
const closed = () => waitFor(() => expect(body.queryByRole('menu')).toBeNull());

export const S01Stories: Story = {
  name: 'S01 the stories of this page',
  args: { sections: one('S01', 'the stories of this page', few) },
  play: () => open(4),
};
export const S02NoStoryYet: Story = {
  name: 'S02 no story yet',
  args: { sections: one('S02', 'no story yet', []) },
  play: async () => {
    await open(1);
    await expect(body.getByText(i18n.t('story.none'))).toBeInTheDocument();
  },
};
export const S03ManyStories: Story = {
  name: 'S03 many stories: the list scrolls',
  args: { sections: one('S03', 'many stories: the list scrolls', many) },
  play: () => open(7),
};
export const S04LongSentence: Story = {
  name: 'S04 a long sentence: whole under the mouse',
  args: {
    sections: one('S04', 'a long sentence: whole under the mouse', [told(LONG), ...few.slice(1)]),
  },
  play: async () => {
    await open(4);
    await userEvent.hover(body.getByRole('menuitem', { name: new RegExp(LONG) }));
    await expect(await body.findByRole('tooltip')).toHaveTextContent(LONG);
    // A sentence that fits has no tooltip.
    await userEvent.hover(body.getByRole('menuitem', { name: /Return/ }));
    await waitFor(() => expect(body.queryByRole('tooltip')).toBeNull());
    await userEvent.hover(body.getByRole('menuitem', { name: new RegExp(LONG) }));
    await body.findByRole('tooltip');
  },
};
export const S05Running: Story = {
  name: 'S05 a story runs: no new one',
  args: {
    sections: one(
      'S05',
      'a story runs: no new one',
      [{ ...few[0]!, running: true }, ...few.slice(1)],
      true,
    ),
  },
  play: async () => {
    asked.mockClear();
    await open(4);
    const row = body.getByRole('menuitem', { name: new RegExp(i18n.t('story.new')) });
    await userEvent.click(row);
    await expect(asked).not.toHaveBeenCalled();
    await expect(await body.findByRole('tooltip')).toHaveTextContent(i18n.t('story.wait'));
  },
};

/** With the keyboard: the arrows go through the stories, Enter picks, Esc closes. */
export const WithTheKeyboard: Story = {
  args: { sections: one('Try', 'open it, choose with the arrows', many) },
  play: async () => {
    picked.mockClear();
    asked.mockClear();
    await open(7);
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{Enter}');
    await expect(picked).toHaveBeenCalledWith(few[1]!.id);
    await closed();
    await open(7);
    await userEvent.keyboard('{ArrowUp}{Enter}');
    await expect(asked).toHaveBeenCalledOnce();
    await closed();
    // The last story, under the edge, comes into view.
    await open(7);
    await userEvent.keyboard('{ArrowUp}{ArrowUp}');
    const last = body.getByRole('menuitem', { name: new RegExp(many[5]!.text) });
    const box = last.parentElement!.getBoundingClientRect();
    await waitFor(() =>
      expect(last.getBoundingClientRect().bottom).toBeLessThanOrEqual(box.bottom + 1),
    );
    await userEvent.keyboard('{Escape}');
    await closed();
  },
};
