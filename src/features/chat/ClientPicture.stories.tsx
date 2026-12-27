// "Client's picture" (#188): the variations of the design. Changing the
// picture is turned off in the chat (V01, V02); V03 to V06 show it turned on.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { i18n } from '#i18n';
import { Board, type Section } from '../../../.storybook/Board';
import { now, nurse } from '../../../.storybook/chatFakes';
import { ClientCard } from './ClientCard';
import { FACES, nextFace } from './faces';
import { Message, type Client } from './Message';
import { ClientMenu } from './ObjectMenu';

const nothing = () => {};
const ASKS = 'What should I come to do on this site?';

/** A client's card, under what `before` said: another client, or the same one earlier. */
function Created({
  start = nurse,
  before,
  change,
}: {
  start?: Client;
  before?: Client;
  /** Changing the picture is turned on. */
  change?: boolean;
}) {
  const [client, setClient] = useState(start);
  const earlier = before?.id === client.id ? client : before;
  return (
    <div className="flex flex-col gap-medium">
      {earlier && (
        <Message from={{ client: earlier }} at={now()} text="I can't see if my size is left." />
      )}
      <Message
        from={{ client }}
        at={now()}
        menu={<ClientMenu onEdit={nothing} onDelete={nothing} />}
        pictureDisabled={!change}
        onPicture={(picture) => setClient({ ...client, picture })}
        card={<ClientCard client={client} onEditing={nothing} onSave={nothing} />}
        text={ASKS}
      />
    </div>
  );
}
// Every face is taken once, except the nurse's: the least used one comes back.
const taken = [...FACES, ...FACES.filter((f) => f !== nurse.picture)];
const fourteenth: Client = {
  ...nurse,
  id: 'fourteenth',
  name: 'Nurse with two children',
  picture: nextFace(taken),
};

const given: Section = {
  title: 'Pinpoint gives a face',
  rows: [
    [
      { code: 'V01', label: 'just created: a face no other client has', view: <Created /> },
      {
        code: 'V02',
        label: 'more clients than faces: one comes back',
        view: <Created start={fourteenth} before={nurse} />,
      },
    ],
  ],
};
const one = (code: string, label: string, before?: Client): Section[] => [
  {
    title: 'She changes it (turned off in the chat)',
    rows: [[{ code, label, view: <Created before={before} change /> }]],
  },
];

const meta = {
  title: "Chat/5b Client's picture",
  component: Board,
  parameters: { layout: 'fullscreen' },
  args: { sections: [given] },
} satisfies Meta<typeof Board>;
export default meta;
type Story = StoryObj<typeof meta>;

const inside = (code: string) =>
  within(document.querySelector<HTMLElement>(`[data-testid="${code}"]`)!);
const body = within(document.body);
const picture = (code: string) =>
  inside(code).getByRole('button', { name: i18n.t('client.picture') });
const face = (n: number) => ({ name: i18n.t('client.face', [n]) });
const open = async (code: string) => {
  await userEvent.click(picture(code));
  return body.findByRole('option', face(6));
};
const closed = () => waitFor(() => expect(body.queryByRole('listbox')).toBeNull());
const shown = (code: string) =>
  [...document.querySelectorAll<HTMLImageElement>(`[data-testid="${code}"] img`)].map((i) => i.src);

export const Given: Story = {
  name: 'V01 and V02 Pinpoint gives a face',
  play: async () => {
    // Turned off: only a picture, nothing to click.
    await expect(body.queryByRole('button', { name: i18n.t('client.picture') })).toBeNull();
    await expect(FACES).toHaveLength(13);
    await expect(nextFace([])).toBe(FACES[0]);
    await expect(nextFace([FACES[0], undefined, FACES[2]])).toBe(FACES[1]);
    await expect(fourteenth.picture).toBe(nurse.picture);
  },
};
export const V03OnThePicture: Story = {
  name: 'V03 the mouse is on the picture',
  args: { sections: one('V03', 'the mouse is on the picture') },
  play: async () => {
    // The first hover of a page isn't seen: a click before it.
    await userEvent.click(inside('V03').getByText('V03'));
    await userEvent.hover(picture('V03'));
    await body.findByRole('tooltip');
  },
};
export const V04FacesOpen: Story = {
  name: 'V04 the faces are open',
  args: { sections: one('V04', 'the faces are open') },
  play: async () => {
    await expect(await open('V04')).toHaveAttribute('aria-selected', 'true');
    await expect(body.getAllByRole('option')).toHaveLength(13);
  },
};
export const V05OnAnotherFace: Story = {
  name: 'V05 the mouse is on another face',
  args: { sections: one('V05', 'the mouse is on another face') },
  play: async () => {
    await open('V05');
    await userEvent.hover(body.getByRole('option', face(9)));
  },
};
/** Esc and the current face change nothing; another face shows in the older message too. */
export const V06Chosen: Story = {
  name: 'V06 chosen: the new face is everywhere',
  args: { sections: one('V06', 'chosen: the new face is everywhere', nurse) },
  play: async () => {
    const before = shown('V06');
    await open('V06');
    await userEvent.keyboard('{Escape}');
    await closed();
    await userEvent.click(await open('V06'));
    await closed();
    await expect(shown('V06')).toEqual(before);
    await open('V06');
    await userEvent.keyboard('{ArrowDown}{ArrowRight}{Enter}');
    await closed();
    await expect(shown('V06')[0]).toContain(FACES[11]);
    await expect(shown('V06')[1]).toContain(FACES[11]);
  },
};
