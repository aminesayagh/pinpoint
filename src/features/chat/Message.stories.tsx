// "Message" (#184): the variations of the design (design/pinpoint.figcraft, the Message board).
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import { i18n } from '#i18n';
import { Button } from '@/components/ui';
import { Board, type Section } from '../../../.storybook/Board';
import { meriam, now, nurse } from '../../../.storybook/chatFakes';
import { picture } from '../../../.storybook/fakes';
import { Message, TextLink } from './Message';
import { ClientMenu } from './ObjectMenu';

const me = { user: meriam };
const nothing = () => {};
const sections = (images: Blob[]): Section[] => [
  {
    title: 'She speaks',
    rows: [
      [
        {
          code: 'M01',
          label: 'text',
          view: <Message from={me} at={now()} text="What is wrong on this page?" />,
        },
        {
          code: 'M02',
          label: 'tags a client',
          view: (
            <Message from={me} at={now()} tag={nurse.name} text="Buy running shoes in size 42" />
          ),
        },
        {
          code: 'M03',
          label: 'with an image',
          view: <Message from={me} at={now()} text="Is this price right?" images={images} />,
        },
      ],
    ],
  },
  {
    title: 'The AI answers',
    rows: [
      [
        {
          code: 'M04',
          label: "the AI's text",
          view: <Message from="ai" at={now()} text="Sorry, I can't check that yet." />,
        },
        {
          code: 'M05',
          label: 'the AI is working',
          view: <Message from="ai" tone="muted" text={i18n.t('chat.checking')} />,
        },
        {
          code: 'M06',
          label: 'problems found',
          view: (
            <Message from="ai" at={now()} text="3 wrong prices on this page.">
              <TextLink onPress={nothing}>{i18n.t('chat.seeThem')}</TextLink>
            </Message>
          ),
        },
        {
          code: 'M07',
          label: 'not answered',
          view: (
            <Message from="ai" at={now()} tone="danger" text="The page couldn't be checked.">
              <Button size="sm" className="mt-small">
                {i18n.t('chat.tryAgain')}
              </Button>
            </Message>
          ),
        },
      ],
    ],
  },
  {
    title: 'A client speaks',
    rows: [
      [
        {
          code: 'M08',
          label: 'with its menu',
          view: (
            <Message
              from={{ client: nurse }}
              at={now()}
              menu={<ClientMenu onEdit={nothing} onDelete={nothing} />}
              text="What should I come to do on this site?"
            />
          ),
        },
      ],
    ],
  },
];

const meta = {
  title: 'Chat/1 Message',
  component: Board,
  args: { sections: [] },
  parameters: { layout: 'fullscreen' },
  loaders: [async () => ({ images: [await picture()] })],
  render: (_, { loaded }) => <Board sections={sections(loaded.images as Blob[])} />,
} satisfies Meta<typeof Board>;
export default meta;

export const AllVariations: StoryObj<typeof meta> = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('alert')).toHaveTextContent("The page couldn't be checked.");
    await expect(canvas.getByText(`@${nurse.name}`)).toBeVisible();
  },
};
