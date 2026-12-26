// "Proposals" (#184): the variations of the design. The gray of P04 comes with the mouse.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent } from 'storybook/test';
import { Board } from '../../../.storybook/Board';
import { clients, now, nurse } from '../../../.storybook/chatFakes';
import { Message } from './Message';
import { ClientProposal, Proposal, Proposals } from './Proposals';

const picked = fn();
const say = (...texts: string[]) =>
  texts.map((t) => (
    <Proposal key={t} onPress={() => picked(t)}>
      {t}
    </Proposal>
  ));

const meta = {
  title: 'Chat/3 Proposals',
  component: Board,
  parameters: { layout: 'fullscreen' },
  args: {
    sections: [
      {
        title: 'What she can click',
        rows: [
          [
            {
              code: 'P01',
              label: 'sentences (P04: the mouse over one)',
              view: (
                <Message from="ai" at={now()} text="Here is where you can start:">
                  <Proposals>
                    {say(
                      'Find problems on this page',
                      'Describe one of my clients',
                      'See a client use my site',
                    )}
                  </Proposals>
                </Message>
              ),
            },
            {
              code: 'P02',
              label: 'clients, then P03 "New client"',
              view: (
                <Message from="ai" at={now()} text="Who does it?">
                  <Proposals>
                    {clients.map((c) => (
                      <ClientProposal key={c.id} client={c} onPress={() => picked(c.name)} />
                    ))}
                    <ClientProposal onPress={() => picked('new')} />
                  </Proposals>
                </Message>
              ),
            },
            {
              code: 'P05',
              label: 'a long sentence: two lines',
              view: (
                <Message
                  from={{ client: nurse }}
                  at={now()}
                  text="What should I come to do on this site?"
                >
                  <Proposals>
                    {say(
                      'Buy running shoes in size 42 and have them delivered to a relay point',
                      'Return a pair of shoes',
                    )}
                  </Proposals>
                </Message>
              ),
            },
          ],
        ],
      },
    ],
  },
} satisfies Meta<typeof Board>;
export default meta;

export const AllVariations: StoryObj<typeof meta> = {};

/** A click gives its sentence. */
export const Click: StoryObj<typeof meta> = {
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Find problems on this page' }));
    await expect(picked).toHaveBeenCalledWith('Find problems on this page');
  },
};
