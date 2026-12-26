// "Story card" (#184): the variations of the design, each one to try: open a comment, validate it,
// fold a step. What the mouse shows (R16 to R19) is there under the mouse.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState, type ReactNode } from 'react';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { i18n } from '#i18n';
import { Button } from '@/components/ui';
import { Board, type Section } from '../../../.storybook/Board';
import {
  comment,
  LONG,
  now,
  nurse,
  plan,
  problems,
  withProblems,
} from '../../../.storybook/chatFakes';
import { picture } from '../../../.storybook/fakes';
import { Message } from './Message';
import { StoryCard, type Step } from './StoryCard';

const seen = fn();
const { size, guide, cart, address, fee } = problems;
const todo = { state: 'todo' } as const;

/** The client's message with its plan, whose comments can be opened and validated. */
function Told({
  steps: start,
  text,
  tone,
  first,
  running,
  children,
}: {
  steps: Step[];
  text?: string;
  tone?: 'danger';
  /** The comment open from the start. */
  first?: string;
  running?: boolean;
  /** Under the plan: "Carry on", "Try again". */
  children?: ReactNode;
}) {
  const [steps, setSteps] = useState(start);
  const [open, setOpen] = useState(first);
  return (
    <Message
      from={{ client: nurse }}
      at={now()}
      text={text}
      tone={tone}
      wide={
        <>
          <StoryCard
            steps={steps}
            open={open}
            onOpen={setOpen}
            onSee={seen}
            onValidate={(id) =>
              setSteps(
                steps.map((s) => ({
                  ...s,
                  comments: s.comments?.map((c) => (c.id === id ? { ...c, validated: true } : c)),
                })),
              )
            }
            actions={
              running ? undefined : { onRunAgain: () => {}, onEdit: () => {}, onDelete: () => {} }
            }
          />
          {children}
        </>
      }
    />
  );
}

const FIVE = '5 things got in my way.';
const valid = (...these: string[]) =>
  withProblems((c) => (these.includes(c.id) ? { ...c, validated: true } : c));
const again = withProblems((c) =>
  c === guide || c === address ? { ...c, gone: true } : { ...c, validated: c !== fee },
);

const sections = (images: Blob[]): Section[] => {
  const withPicture = withProblems((c) => (c === size ? { ...c, images } : c));
  return [
    {
      title: 'While it runs',
      rows: [
        [
          {
            code: 'R01',
            label: 'working',
            view: (
              <Told
                running
                steps={plan([
                  undefined,
                  { state: 'doing', note: 'Looking for size 42…' },
                  todo,
                  todo,
                  todo,
                ])}
              />
            ),
          },
          {
            code: 'R02',
            label: 'paused',
            view: (
              <Told
                running
                steps={plan([
                  undefined,
                  { comments: [size] },
                  { comments: [cart] },
                  { state: 'doing', note: 'Paused' },
                  todo,
                ])}
              >
                <Button size="sm">Carry on</Button>
              </Told>
            ),
          },
          {
            code: 'R03',
            label: "the AI didn't answer",
            view: (
              <Told
                running
                tone="danger"
                text="I couldn't continue."
                steps={plan([
                  undefined,
                  { comments: [size] },
                  undefined,
                  { state: 'failed' },
                  todo,
                ])}
              >
                <Button size="sm">{i18n.t('chat.tryAgain')}</Button>
              </Told>
            ),
          },
          {
            code: 'R12',
            label: 'a long step: two lines',
            view: (
              <Told
                running
                steps={plan([
                  undefined,
                  undefined,
                  {
                    name: 'Choose a relay point close to my work for the delivery',
                    state: 'doing',
                    note: 'Looking for the choice…',
                  },
                  todo,
                  todo,
                ])}
              />
            ),
          },
        ],
      ],
    },
    {
      title: 'When it ends',
      rows: [
        [
          {
            code: 'R04',
            label: 'problems found',
            view: <Told text={FIVE} steps={withProblems()} />,
          },
          {
            code: 'R05',
            label: 'nothing found',
            view: <Told text="Nothing got in my way." steps={plan()} />,
          },
          {
            code: 'R06',
            label: 'stuck at a step',
            view: (
              <Told
                text="I couldn't go further than my details: my phone number was refused."
                steps={plan([
                  undefined,
                  undefined,
                  undefined,
                  { state: 'failed', comments: [comment('My phone number was refused.')] },
                  todo,
                ])}
              />
            ),
          },
          {
            code: 'R07',
            label: 'the next page is on another site',
            view: (
              <Told
                text="The next page is on another site, so I stopped here."
                steps={plan([
                  undefined,
                  { comments: [size] },
                  undefined,
                  undefined,
                  { state: 'failed' },
                ])}
              />
            ),
          },
        ],
        [
          {
            code: 'R08',
            label: 'she stopped it',
            view: (
              <Told
                text="You stopped me at “Fill in my details”."
                steps={plan([undefined, { comments: [size] }, undefined, todo, todo])}
              />
            ),
          },
          {
            code: 'R09',
            label: 'run again: what is gone is gray (R16)',
            view: <Told text="3 things are still in my way." steps={again} />,
          },
        ],
      ],
    },
    {
      title: 'The comments in the plan',
      rows: [
        [
          {
            code: 'R13',
            label: 'many on one step',
            view: (
              <Told
                text="6 things got in my way."
                steps={plan([
                  undefined,
                  {
                    comments: [
                      size,
                      guide,
                      comment('Sold-out sizes look available.'),
                      comment('The photo changes when I pick a size.'),
                      comment("I can't zoom on the photo."),
                    ],
                  },
                  { comments: [cart] },
                ])}
              />
            ),
          },
          {
            code: 'R14',
            label: 'one is open',
            view: <Told text={FIVE} steps={withPicture} first={size.id} />,
          },
          {
            code: 'R15',
            label: 'validated: the step folds (R19)',
            view: <Told text={FIVE} steps={valid(size.id, guide.id, cart.id)} />,
          },
          {
            code: 'R20',
            label: 'one is validated: a gray check stays',
            view: <Told text={FIVE} steps={valid(size.id)} />,
          },
        ],
      ],
    },
  ];
};

const meta = {
  title: 'Chat/6 Story card',
  component: Board,
  args: { sections: [] },
  parameters: { layout: 'fullscreen' },
  loaders: [async () => ({ images: [await picture()] })],
  render: (args, { loaded }) => (
    <Board sections={args.sections.length ? args.sections : sections(loaded.images as Blob[])} />
  ),
} satisfies Meta<typeof Board>;
export default meta;
type Story = StoryObj<typeof meta>;

const inside = (code: string) =>
  within(document.querySelector<HTMLElement>(`[data-testid="${code}"]`)!);
const body = within(document.body);
const check = (text: string) => ({ name: i18n.t('list.validateIt', [text]) });

export const AllVariations: Story = {
  play: async () => {
    // Folded by itself, with its count; a step with a draft left isn't.
    await expect(inside('R15').queryByText(guide.text)).toBeNull();
    await expect(inside('R15').getByRole('button', { name: 'Choose a size 2' })).toBeVisible();
    await expect(inside('R20').getByText(guide.text)).toBeVisible();
    // Run again: what was validated before stays in view.
    await expect(inside('R09').getByText(cart.text)).toBeVisible();
  },
};

/** The way through a comment: opened, validated, its link, closed; then its step folds. */
export const ValidateAndFold: Story = {
  args: {
    sections: [
      {
        title: 'The comments in the plan',
        rows: [
          [
            {
              code: 'Try',
              label: 'validate them all',
              view: <Told text={FIVE} steps={withProblems()} />,
            },
          ],
        ],
      },
    ],
  },
  play: async () => {
    const it = inside('Try');
    await userEvent.click(it.getByRole('button', { name: LONG }));
    await userEvent.click(it.getByRole('button', check(LONG)));
    await userEvent.click(it.getByRole('button', { name: i18n.t('chat.seeIt') }));
    await expect(seen).toHaveBeenCalledWith(LONG);
    // Validated, but still open: the step waits.
    await userEvent.click(it.getByRole('button', check(guide.text)));
    await expect(it.getByRole('button', { name: LONG })).toBeVisible();
    await userEvent.click(it.getByRole('button', { name: LONG }));
    await waitFor(() => expect(it.queryByRole('button', { name: LONG })).toBeNull());
    // Opened again by hand.
    await userEvent.click(it.getByRole('button', { name: 'Choose a size 2' }));
    await expect(it.getByRole('button', { name: LONG })).toBeVisible();
  },
};

const ended = (code: string, label: string): Section[] => [
  {
    title: 'The menu',
    rows: [[{ code, label, view: <Told text={FIVE} steps={withProblems()} /> }]],
  },
];
const openMenu = async (code: string) => {
  await userEvent.click(inside(code).getByRole('button', { name: i18n.t('common.more') }));
  return body.findByRole('menuitem', { name: i18n.t('story.delete') });
};
export const R10Menu: Story = {
  name: 'R10 the menu',
  args: { sections: ended('R10', 'the menu') },
  play: async () => void (await openMenu('R10')),
};
export const R11DeletePressedOnce: Story = {
  name: 'R11 Delete story pressed once',
  args: { sections: ended('R11', 'Delete story pressed once') },
  play: async () => {
    await userEvent.click(await openMenu('R11'));
    await body.findByRole('menuitem', { name: i18n.t('common.sure') });
  },
};
