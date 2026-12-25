// The comment box (#178): its states, and what a reviewer does in it, against a fake background.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, mocked, userEvent, waitFor, within } from 'storybook/test';
import { i18n } from '#i18n';
import { useTeamMembers } from '@/features/board/useMentions';
import { MSG } from '@/lib/messageNames';
import { fakeBackground, members, picture } from '../../../.storybook/fakes';
import { Composer } from './Composer';

const meta = {
  title: 'Page/Comment box',
  component: Composer,
  args: { recorded: false },
  // As in its frame on the page: 360 px wide, with the team's members for "@".
  decorators: [(Story) => <div className="w-[360px]">{Story()}</div>],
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
    await expect(await canvas.findByRole('alert')).toHaveTextContent(i18n.t('composer.noAnswer'));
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
