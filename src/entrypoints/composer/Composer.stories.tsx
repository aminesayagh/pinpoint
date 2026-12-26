// The comment box (#178): its states, and what a reviewer does in it, against a fake background.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useEffect, useState, type ComponentProps } from 'react';
import { expect, mocked, userEvent, waitFor, within } from 'storybook/test';
import { i18n } from '#i18n';
import { useTeamMembers } from '@/features/board/useMentions';
import { tv } from '@/components/ui';
import { MSG } from '@/lib/messageNames';
import { Board, type Section } from '../../../.storybook/Board';
import { fakeBackground, members, picture } from '../../../.storybook/fakes';
import { Composer } from './Composer';

const meta = {
  title: 'Page/Comment box',
  component: Composer,
  args: { recorded: false },
  // As in its frame on the page: 360 px wide, with the team's members for "@".
  decorators: [
    (Story, { parameters }) =>
      parameters.board ? Story() : <div className="w-[360px]">{Story()}</div>,
  ],
  beforeEach: () => {
    mocked(useTeamMembers).mockReturnValue(members);
  },
} satisfies Meta<typeof Composer>;
export default meta;
type Story = StoryObj<typeof meta>;

const field = (canvas: ReturnType<typeof within>) =>
  canvas.getByRole('combobox', { name: i18n.t('capture.add') });

const send = (canvas: ReturnType<typeof within>) =>
  canvas.queryByRole('button', { name: i18n.t('field.saveComment') });

/** Just opened on a selection: the text waits for the first word, with no send button yet. */
export const Empty: Story = {
  play: async ({ canvas }) => {
    await expect(field(canvas)).toBeVisible();
    await expect(send(canvas)).toBeNull();
  },
};

export const WithText: Story = {
  play: async ({ canvas }) => {
    await userEvent.type(field(canvas), 'The total price is wrong after the coupon');
    await expect(field(canvas)).toHaveValue('The total price is wrong after the coupon');
    // The send button comes with the first letter.
    await expect(send(canvas)).toBeVisible();
  },
};

/** A recorded box: its video is lost if the box closes, so it counts as written from the start. */
let received: ReturnType<typeof fakeBackground> = [];
export const RecordedBox: Story = {
  args: { recorded: true },
  // Listening before the box draws: it says so at once.
  beforeEach: () => void (received = fakeBackground()),
  play: async () => {
    await waitFor(() =>
      expect(received).toContainEqual({ type: MSG.composeWritten, written: true }),
    );
  },
};

/** UC-49: an image pasted in the text comes under it, in the list of pasted images. */
export const PastedImage: Story = {
  play: async ({ canvas }) => {
    const box = field(canvas);
    await userEvent.click(box);
    const data = new DataTransfer();
    data.items.add(new File([await picture()], 'shot.png', { type: 'image/png' }));
    box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true }));
    const list = await canvas.findByRole('list', { name: i18n.t('images.pasted') });
    await expect(within(list).getAllByRole('listitem')).toHaveLength(1);
  },
};

/** "@" lists the team's members; choosing one writes the mention. */
export const Mention: Story = {
  play: async ({ canvas }) => {
    await userEvent.type(field(canvas), 'Ask @sa');
    const list = await canvas.findByRole('listbox', { name: i18n.t('field.members') });
    await userEvent.click(within(list).getByRole('option', { name: /Sara Benali/ }));
    await expect(field(canvas)).toHaveValue('Ask @sara ');
  },
};

/** The field's tools come with the first word; the emoji picker opens under it. */
export const EmojiPicker: Story = {
  play: async ({ canvas }) => {
    await userEvent.type(field(canvas), 'Nice ');
    await userEvent.click(canvas.getByRole('button', { name: i18n.t('field.emoji') }));
    await expect(await canvas.findByPlaceholderText(i18n.t('field.searchEmoji'))).toBeVisible();
  },
};

/** Enter saves: the text goes to the extension, which answers that it is stored. */
export const Save: Story = {
  play: async ({ canvas }) => {
    const received = fakeBackground({ [MSG.composeSave]: true });
    await userEvent.type(field(canvas), 'The footer link is broken{Enter}');
    await waitFor(() =>
      expect(received).toContainEqual({
        type: MSG.composeSave,
        text: 'The footer link is broken',
        images: [],
      }),
    );
    await expect(canvas.queryByRole('alert')).toBeNull();
  },
};

/** No answer (the toolkit reloaded): the box stays open with everything written, and says why. */
export const SaveWithoutAnswer: Story = {
  play: async ({ canvas }) => {
    fakeBackground();
    await userEvent.type(field(canvas), 'Nothing answers{Enter}');
    await expect(await canvas.findByRole('alert')).toHaveTextContent(i18n.t('composer.notSaved'));
    await expect(field(canvas)).toHaveValue('Nothing answers');
  },
};

/** UC-78: cancelling a written comment asks first; Keep goes back to writing. */
export const DiscardQuestion: Story = {
  play: async ({ canvas }) => {
    await userEvent.type(field(canvas), 'Half a thought{Escape}');
    const question = await canvas.findByRole('alertdialog');
    await expect(question).toHaveTextContent(i18n.t('composer.discardTitle'));
    await userEvent.click(within(question).getByRole('button', { name: i18n.t('composer.keep') }));
    await expect(field(canvas)).toHaveValue('Half a thought');
  },
};

const pageClass = tv({
  base: 'relative overflow-hidden rounded-field bg-white px-6 pt-5 text-sm text-neutral-900',
  variants: { tall: { true: 'h-125', false: 'h-93' } },
  defaultVariants: { tall: false },
});
/** The invented shop, dim around the part she chose, its pin, and the box beside it. */
function OnPage(
  props: Partial<ComponentProps<typeof Composer>> & { filmed?: boolean; tall?: boolean },
) {
  const { filmed, tall, ...box } = props;
  const [poster, setPoster] = useState<Blob>();
  useEffect(() => void (filmed && picture().then(setPoster)), [filmed]);
  if (filmed && !poster) return null;
  return (
    <div className={pageClass({ tall })}>
      <span className="block text-3xl font-bold">Autumn collection</span>
      <span className="mt-1 block">New arrivals, in stores and online from Monday.</span>
      <div className="mt-4 flex gap-2 font-semibold">
        {['Boots', 'Coat', 'Bag', 'Scarf'].map((name, n) => (
          <span key={name} className="flex w-28 flex-none flex-col gap-2">
            <span
              className="h-28 rounded-lg"
              style={{ background: `oklch(0.7 0.17 ${70 + n * 90})` }}
            />
            {name} · 45 €
          </span>
        ))}
      </div>
      <div
        className="absolute top-[90px] left-4 h-[158px] w-32 rounded-(--pp-radius-mark) border-2 border-accent"
        style={{ boxShadow: '0 0 0 100vmax var(--pp-color-veil)' }}
      />
      <span className="absolute top-[74px] left-32 grid size-8 place-items-center rounded-full border-2 border-white bg-accent font-semibold text-accent-foreground">
        4
      </span>
      <div className="absolute top-[90px] left-43 w-80">
        <Composer
          recorded={!!filmed}
          video={poster && { file: new Blob([], { type: 'video/webm' }), poster }}
          ai
          drop={false}
          {...box}
        />
      </div>
    </div>
  );
}
const v = (code: string, label: string, view = <OnPage />) => ({ code, label, view });
const SAY = 'The boots are too small on my phone.';
const LONG =
  "The boots are too small on my phone, and I can't see the heel. My customers ask me about it every week, so I think we need a bigger picture, and a second one from the side. The price is also hard to read when the page opens, because it sits very low. Can we put it closer to the name, please? The coat has the same problem, and the bag too.";

/** The design's board, "Comment box", in its order. */
const sections: Section[] = [
  {
    title: 'It opens',
    rows: [[v('E01', 'just opened'), v('E02', 'after a video', <OnPage filmed />)]],
  },
  {
    title: 'She writes',
    rows: [[v('E03', 'she writes'), v('E04', 'a long text'), v('E05', 'with images')]],
  },
  {
    title: 'She calls someone, or adds an emoji',
    rows: [
      [
        v('E06', 'she types @'),
        v('E07', 'no one has this name'),
        v('E08', 'the emoji list', <OnPage tall />),
      ],
    ],
  },
  {
    title: 'She asks the AI',
    rows: [[v('E09', 'she asks the AI'), v('E10', 'the AI, without words')]],
  },
  {
    title: "It isn't saved",
    rows: [
      [
        v('E11', 'throw it away?'),
        v('E12', "it isn't saved"),
        v('E13', 'the images are too large'),
      ],
    ],
  },
];

/** `count` pictures of `mb` megabytes each, pasted in the text. */
async function pasteImages(box: HTMLElement, count: number, mb = 0) {
  const data = new DataTransfer();
  for (let i = 0; i < count; i++)
    data.items.add(
      new File(
        [await picture(`oklch(0.6 0.15 ${i * 90})`), new Uint8Array(mb * 1024 * 1024)],
        `${i}.png`,
        {
          type: 'image/png',
        },
      ),
    );
  box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true }));
}

/** Every state of the confirmed list, each reached as she would: typed, pasted, clicked. */
export const AllVariations: Story = {
  parameters: { board: true, layout: 'fullscreen' },
  render: () => <Board sections={sections} width={540} />,
  play: async ({ canvas }) => {
    fakeBackground({ [MSG.composeSave]: 'the session ended' });
    const at = (code: string) => within(canvas.getByTestId(code));
    const write = async (code: string, text: string) => {
      const box = field(at(code));
      await userEvent.click(box);
      await userEvent.paste(text);
      return box;
    };
    const press = (code: string, name: string) =>
      userEvent.click(at(code).getByRole('button', { name }));

    // Nothing but the field: no tool, no send button.
    await expect(at('E01').queryByRole('button')).toBeNull();
    await expect(
      await at('E02').findByRole('list', { name: i18n.t('images.pasted') }),
    ).toBeVisible();
    await expect(send(at('E02'))).toBeNull();

    await write('E03', SAY);
    const long = await write('E04', LONG);
    await expect(long.scrollHeight).toBeGreaterThan(long.clientHeight);
    // The text she sees and the one that holds the caret break their lines alike.
    const seen = long.previousElementSibling!;
    await expect([seen.clientWidth, seen.scrollHeight]).toEqual([
      long.clientWidth,
      long.scrollHeight,
    ]);
    await pasteImages(await write('E05', SAY), 2);

    await write('E06', 'Is the size clear? @');
    const names = (await at('E06').findAllByRole('option')).map((o) => o.lastChild?.textContent);
    await expect(names).toEqual(['AI', ...members.map((m) => m.name)]);
    await write('E07', 'Is the size clear? @lou');
    await expect(await at('E07').findByRole('status')).toHaveTextContent(i18n.t('field.noMember'));
    await write('E08', SAY);
    await press('E08', i18n.t('field.emoji'));

    // The icon writes "@AI" after her words, and takes it back.
    const asked = await write('E09', 'Is the size clear here?');
    await press('E09', i18n.t('field.askAi'));
    await expect(asked).toHaveValue('Is the size clear here? @AI ');
    await press('E09', i18n.t('field.askAi'));
    await expect(asked).toHaveValue('Is the size clear here? ');
    await press('E09', i18n.t('field.askAi'));
    await expect(asked).toHaveValue('Is the size clear here? @AI ');
    await write('E10', '@AI ');
    await expect(at('E10').getByRole('status')).toHaveTextContent(i18n.t('field.writeFirst'));
    await expect(send(at('E10'))).toBeNull();

    await write('E11', SAY);
    await userEvent.keyboard('{Escape}');
    await expect(await at('E11').findByRole('alertdialog')).toBeVisible();
    await write('E12', SAY);
    await userEvent.keyboard('{Enter}');
    await expect(await at('E12').findByRole('alert')).toHaveTextContent(
      i18n.t('composer.notSaved'),
    );
    const heavy = await write('E13', SAY);
    await pasteImages(heavy, 3, 9);
    await waitFor(() => expect(at('E13').getAllByRole('listitem')).toHaveLength(3));
    await userEvent.click(heavy);
    await userEvent.keyboard('{Enter}');
    await expect(await at('E13').findByRole('alert')).toHaveTextContent(
      i18n.t('composer.tooLarge'),
    );
  },
};

/** The box on its own on the page, to try by hand. */
export const TryIt: Story = {
  parameters: { board: true },
  render: () => (
    <div className="w-[540px]">
      <OnPage />
    </div>
  ),
};

/** Esc closes "No one has this name." first; what she wrote stays, and nothing is asked. */
export const EscapeOnNoName: Story = {
  args: { ai: true },
  play: async ({ canvas }) => {
    await userEvent.type(field(canvas), 'Ask @lou');
    await expect(await canvas.findByRole('status')).toBeVisible();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(canvas.queryByRole('status')).toBeNull());
    await expect(canvas.queryByRole('alertdialog')).toBeNull();
    await expect(field(canvas)).toHaveValue('Ask @lou');
  },
};
