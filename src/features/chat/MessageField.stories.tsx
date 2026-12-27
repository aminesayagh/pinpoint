// "Message field" and "List of clients" (#184): the variations of the design, each one a real
// field: type in it, tag a client with @, add an image.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { expect, fn, userEvent, within } from 'storybook/test';
import { i18n } from '#i18n';
import { useImageInput } from '@/features/feedback/PastedImages';
import { Board, type Section } from '../../../.storybook/Board';
import { clients, LONG, manyClients, nurse } from '../../../.storybook/chatFakes';
import { picture } from '../../../.storybook/fakes';
import type { Client } from './Message';
import { MessageField } from './MessageField';

const sent = fn();
const newClient = fn();

/** The field with its own text, as the chat gives it; `room`: for the list over it. */
function Field({
  start = '',
  client,
  blobs,
  quoted,
  room,
  ...props
}: Partial<ComponentProps<typeof MessageField>> & {
  start?: string;
  client?: Client;
  blobs?: Blob[];
  quoted?: string;
  room?: boolean;
}) {
  const [text, setText] = useState(start);
  const [tagged, setTagged] = useState(client);
  const [quote, setQuote] = useState(quoted);
  const images = useImageInput();
  const { reset } = images;
  const first = useRef(blobs);
  useEffect(() => void (first.current && reset(first.current)), []); // eslint-disable-line react-hooks/exhaustive-deps -- once
  return (
    <div className={room ? 'flex h-112 flex-col justify-end' : 'flex h-full flex-col justify-end'}>
      <div className="-m-medium bg-surface p-medium">
        <MessageField
          text={text}
          setText={setText}
          images={images}
          clients={clients}
          tagged={tagged}
          onTag={setTagged}
          onNewClient={newClient}
          stories={[]}
          onStory={() => {}}
          onNewStory={() => {}}
          quote={quote}
          onDetach={() => setQuote(undefined)}
          onSend={() => (sent(text, tagged?.name), setText(''))}
          {...props}
        />
      </div>
    </div>
  );
}

const field = (blobs: Blob[]): Section[] => [
  {
    title: 'Nothing written',
    rows: [
      [
        { code: 'F01', label: 'ask anything', view: <Field /> },
        { code: 'F02', label: 'the AI asked a question', view: <Field asked="ai" /> },
        { code: 'F03', label: 'a client asked what to do', view: <Field asked="client" /> },
        { code: 'F04', label: 'a story is running: Stop', view: <Field onStop={() => {}} /> },
      ],
    ],
  },
  {
    title: 'Something written',
    rows: [
      [
        { code: 'F05', label: 'a text', view: <Field start="Are my prices right?" /> },
        {
          code: 'F06',
          label: 'a long text: the field grows',
          view: (
            <Field start="On the checkout page, the delivery is free in the cart, then 9,90 € appears at the payment. Can you check the whole page?" />
          ),
        },
        {
          code: 'F07',
          label: 'a client is tagged',
          view: <Field client={nurse} start="Buy running shoes in size 42" />,
        },
        {
          code: 'F08',
          label: 'with images',
          view: <Field blobs={blobs} start="Are these prices right?" />,
        },
      ],
    ],
  },
  {
    title: 'A comment is attached',
    rows: [
      [
        { code: 'W16.10', label: 'the mouse over it: ×', view: <Field quoted={LONG} /> },
        {
          code: 'New',
          label: 'she writes',
          view: <Field quoted={LONG} start="Which size did you expect?" />,
        },
      ],
    ],
  },
];

const meta = {
  title: 'Chat/2 Message field',
  component: Board,
  args: { sections: [] },
  parameters: { layout: 'fullscreen' },
  loaders: [async () => ({ blobs: [await picture(), await picture('oklch(0.7 0.15 60)')] })],
  render: (args, { loaded }) => (
    <Board sections={args.sections.length ? args.sections : field(loaded.blobs as Blob[])} />
  ),
} satisfies Meta<typeof Board>;
export default meta;
type Story = StoryObj<typeof meta>;

const inside = (code: string) =>
  within(document.querySelector<HTMLElement>(`[data-testid="${code}"]`)!);
const send = { name: i18n.t('chat.send') };
const stop = { name: i18n.t('chat.stop') };

export const AllVariations: Story = {
  play: async () => {
    // Send only with a text; Stop gives it its place while something is written.
    await expect(inside('F01').queryByRole('button', send)).toBeNull();
    await expect(inside('F05').getByRole('button', send)).toBeVisible();
    await expect(inside('F04').getByRole('button', stop)).toBeVisible();
    await expect(inside('F04').queryByRole('button', send)).toBeNull();
  },
};

const list = (code: string, label: string, props: ComponentProps<typeof Field> = {}): Section[] => [
  { title: 'List of clients', rows: [[{ code, label, view: <Field room {...props} /> }]] },
];
const type = async (code: string, text: string) => {
  const box = inside(code).getByRole('textbox');
  await userEvent.click(box);
  await userEvent.type(box, text);
  return box;
};

export const L01AllClients: Story = {
  name: 'L01 all of them',
  args: { sections: list('L01', 'all of them') },
  play: async () => {
    await userEvent.click(inside('L01').getByRole('button', { name: i18n.t('chat.tagClient') }));
    await expect(await inside('L01').findAllByRole('option')).toHaveLength(clients.length + 1);
    await expect(inside('L01').queryByRole('button', send)).toBeNull();
  },
};
export const L02Letters: Story = {
  name: 'L02 she types letters',
  args: { sections: list('L02', 'she types letters') },
  play: async () => {
    await type('L02', '@nu');
    await expect(inside('L02').getAllByRole('option')).toHaveLength(2);
  },
};
export const L03NoMatch: Story = {
  name: 'L03 no client with this name',
  args: { sections: list('L03', 'no client with this name') },
  play: async () => {
    await type('L03', '@teacher');
    await expect(inside('L03').getByText(i18n.t('client.none'))).toBeVisible();
  },
};
export const L04NoClientYet: Story = {
  name: 'L04 no client yet',
  args: { sections: list('L04', 'no client yet', { clients: [] }) },
  play: async () => {
    await type('L04', '@');
    await expect(inside('L04').getAllByRole('option')).toHaveLength(1);
  },
};
export const L05ManyClients: Story = {
  name: 'L05 many clients: the list scrolls',
  parameters: {
    // The keyboard moves in the list from the field, which keeps the focus: the check can't tell.
    a11y: { config: { rules: [{ id: 'scrollable-region-focusable', enabled: false }] } },
  },
  args: { sections: list('L05', 'many clients: the list scrolls', { clients: manyClients }) },
  play: async () => {
    await type('L05', '@');
    await expect(inside('L05').getAllByRole('option')).toHaveLength(manyClients.length + 1);
  },
};

/** With the keyboard only: @, a letter, Enter, the story, Enter; Backspace takes the client off. */
export const TagWithTheKeyboard: Story = {
  args: { sections: list('Try', 'type @, choose, write, send') },
  play: async () => {
    sent.mockClear();
    newClient.mockClear();
    const box = await type('Try', '@care{Enter}');
    await expect(box).toHaveValue('');
    await expect(inside('Try').getByText('@Careful buyer')).toBeVisible();
    await userEvent.type(box, 'Compare two shoes{Enter}');
    await expect(sent).toHaveBeenCalledWith('Compare two shoes', 'Careful buyer');
    await userEvent.type(box, '{Backspace}');
    await expect(inside('Try').queryByText('@Careful buyer')).toBeNull();
    // Esc closes the list and leaves the text; the last row is "New client".
    await userEvent.type(box, '@{Escape}');
    await expect(inside('Try').queryByRole('listbox')).toBeNull();
    await expect(box).toHaveValue('@');
    await userEvent.clear(box);
    await userEvent.type(box, 'Hi @{ArrowUp}{Enter}');
    await expect(newClient).toHaveBeenCalledOnce();
    await expect(box).toHaveValue('Hi ');
    // The icon opens the list, and closes it leaving nothing behind.
    const icon = inside('Try').getByRole('button', { name: i18n.t('chat.tagClient') });
    await userEvent.click(icon);
    await inside('Try').findByRole('listbox');
    await userEvent.click(icon);
    await expect(inside('Try').queryByRole('listbox')).toBeNull();
    await expect(box).toHaveValue('Hi ');
  },
};
