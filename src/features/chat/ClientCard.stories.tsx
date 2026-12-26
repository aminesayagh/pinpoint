// "Client's card" (#184): the variations of the design, each one to try: correct a line, open ⋯.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fn, userEvent, within } from 'storybook/test';
import { i18n } from '#i18n';
import { Board, type Section } from '../../../.storybook/Board';
import { now, nurse } from '../../../.storybook/chatFakes';
import { ClientCard, type ClientLine } from './ClientCard';
import { Message, type Client } from './Message';
import { ClientMenu } from './ObjectMenu';
import { Proposal, Proposals } from './Proposals';

const deleted = fn();

/** The client's first message: their card, then their question. */
function Created({ start = nurse, first }: { start?: Client; first?: ClientLine }) {
  const [client, setClient] = useState(start);
  const [editing, setEditing] = useState(first);
  return (
    <Message
      from={{ client }}
      at={now()}
      menu={!editing && <ClientMenu onEdit={() => setEditing('name')} onDelete={deleted} />}
      card={
        <ClientCard
          client={client}
          editing={editing}
          onEditing={setEditing}
          onSave={(line, text) => setClient({ ...client, [line]: text })}
        />
      }
      text={editing ? undefined : 'What should I come to do on this site?'}
    />
  );
}
const asking = (
  <Message
    from={{ client: nurse }}
    at={now()}
    menu={<ClientMenu onEdit={() => {}} onDelete={deleted} />}
    text="What should I come to do on this site?"
  >
    <Proposals>
      {['Buy running shoes in size 42', 'Return a pair of shoes', 'Find the delivery price'].map(
        (t) => (
          <Proposal key={t} onPress={() => {}}>
            {t}
          </Proposal>
        ),
      )}
    </Proposals>
  </Message>
);

const meta = {
  title: "Chat/5 Client's card",
  component: Board,
  parameters: { layout: 'fullscreen' },
  args: {
    sections: [
      {
        title: 'The card',
        rows: [
          [
            { code: 'A01', label: 'just created', view: <Created /> },
            {
              code: 'A02',
              label: 'she corrects a line',
              view: <Created first="leaves" start={{ ...nurse, leaves: 'A page that is slow' }} />,
            },
            {
              code: 'A03',
              label: "the line is empty: she can't save",
              view: <Created first="leaves" start={{ ...nurse, leaves: '' }} />,
            },
            {
              code: 'A04',
              label: 'a long line: shown whole',
              view: (
                <Created
                  start={{
                    ...nurse,
                    who: 'A nurse who works at night, and has ten minutes to buy between two patients',
                  }}
                />
              ),
            },
          ],
        ],
      },
    ],
  },
} satisfies Meta<typeof Board>;
export default meta;
type Story = StoryObj<typeof meta>;

const inside = (code: string) =>
  within(document.querySelector<HTMLElement>(`[data-testid="${code}"]`)!);
const body = within(document.body);
const pencil = (line: ClientLine) => ({
  name: i18n.t('client.editLine', [i18n.t(`client.${line}`)]),
});

export const AllVariations: Story = {};

/** A line corrected, another correction given up. */
export const CorrectALine: Story = {
  play: async () => {
    await expect(inside('A03').getByRole('button', { name: i18n.t('common.save') })).toBeDisabled();
    // A line corrected, then a correction given up.
    await userEvent.click(inside('A01').getByRole('button', pencil('who')));
    await userEvent.type(inside('A01').getByRole('textbox'), ' and buys on the phone{Enter}');
    await inside('A01').findByText('A nurse who works at night and buys on the phone');
    await userEvent.click(inside('A01').getByRole('button', pencil('who')));
    await userEvent.type(inside('A01').getByRole('textbox'), ' never{Escape}');
    await inside('A01').findByText('A nurse who works at night and buys on the phone');
  },
};

const menu = (code: string, label: string): Section[] => [
  { title: 'The menu', rows: [[{ code, label, view: asking }]] },
];
const openMenu = async (code: string) => {
  await userEvent.click(inside(code).getByRole('button', { name: i18n.t('common.more') }));
  return body.findByRole('menuitem', { name: i18n.t('client.delete') });
};
export const A05Menu: Story = {
  name: 'A05 the menu',
  args: { sections: menu('A05', 'the menu') },
  play: async () => void (await openMenu('A05')),
};
export const A06DeletePressedOnce: Story = {
  name: 'A06 Delete client pressed once',
  args: { sections: menu('A06', 'Delete client pressed once') },
  play: async () => {
    deleted.mockClear();
    await userEvent.click(await openMenu('A06'));
    await body.findByRole('menuitem', { name: i18n.t('common.sure') });
    await expect(deleted).not.toHaveBeenCalled();
  },
};
