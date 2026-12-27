// "Pages and filter" (#184): the variations of the design. The filter is on the real tabs' line.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { i18n } from '#i18n';
import { SessionTabs } from '@/features/sessions/SessionTabs';
import { Board, type Section } from '../../../.storybook/Board';
import { meriam, now } from '../../../.storybook/chatFakes';
import { Message, TextLink } from './Message';
import { OnlyPage, PageDivider, PageFilter } from './Pages';

const few = ['Checkout', 'Cart'];
const many = [...few, 'Home', 'Running shoes', 'Delivery', 'Returns'];

/** The chat of a review that went through `pages`, in order. */
function Pages({ pages, first }: { pages: string[]; first?: string }) {
  const [only, setOnly] = useState(first);
  return (
    <div className="flex h-85 flex-col">
      <SessionTabs
        selected="chat"
        onSelect={() => {}}
        onFilterSlot={() => {}}
        chatActions={
          <PageFilter pages={pages.map((p) => ({ id: p, name: p }))} only={only} onOnly={setOnly} />
        }
        comments={null}
        chat={
          <div className="flex flex-col gap-large">
            {only && <OnlyPage name={only} onAll={() => setOnly(undefined)} />}
            {pages
              .filter((p) => !only || p === only)
              .map((p) => (
                <div key={p} className="flex flex-col gap-large">
                  {!only && <PageDivider name={p} />}
                  <Message from={{ user: meriam }} at={now()} text="Is the delivery fee right?" />
                  <Message from="ai" at={now()} text="3 wrong prices on this page.">
                    <TextLink onPress={() => {}}>{i18n.t('chat.seeThem')}</TextLink>
                  </Message>
                </div>
              ))}
          </div>
        }
      />
    </div>
  );
}

const meta = {
  title: 'Chat/4 Pages and filter',
  component: Board,
  parameters: { layout: 'fullscreen' },
  args: {
    sections: [
      {
        title: 'The page divider: one page, no filter',
        rows: [
          [
            { code: 'D01', label: 'a page', view: <Pages pages={['Checkout']} /> },
            {
              code: 'D02',
              label: 'a page and a screen size',
              view: <Pages pages={['Checkout · Phone']} />,
            },
            {
              code: 'D03',
              label: 'a very long page name',
              view: <Pages pages={['Running shoes for women, winter collection, new arrivals']} />,
            },
          ],
        ],
      },
      {
        title: 'The filter, from the second page',
        rows: [
          [
            { code: 'D04', label: 'open its list', view: <Pages pages={few} /> },
            {
              code: 'D06',
              label: 'only one page is shown',
              view: <Pages pages={few} first="Checkout" />,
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
const one = (code: string, label: string, pages: string[]): Section[] => [
  { title: 'The filter', rows: [[{ code, label, view: <Pages pages={pages} /> }]] },
];
const openFilter = async (code: string, letters = '') => {
  await userEvent.click(inside(code).getByRole('button', { name: i18n.t('chat.filter') }));
  const search = await body.findByRole('searchbox');
  await waitFor(() => expect(search).toHaveFocus());
  if (letters) await userEvent.type(search, letters);
};

export const AllVariations: Story = {};

/** Show all, then one page chosen again with the keyboard. */
export const ChooseAPage: Story = {
  play: async () => {
    await expect(inside('D01').queryByRole('button', { name: i18n.t('chat.filter') })).toBeNull();
    await userEvent.click(inside('D06').getByRole('button', { name: i18n.t('chat.showAll') }));
    await expect(inside('D06').getByRole('heading', { name: 'Cart' })).toBeVisible();
    // Chosen with the keyboard: the letters, then Enter.
    await openFilter('D06', 'check');
    await userEvent.keyboard('{ArrowDown}{Enter}');
    await inside('D06').findByText(i18n.t('chat.only', ['Checkout']));
    await waitFor(() => expect(body.queryByRole('menu')).toBeNull());
  },
};
export const D04FilterOpen: Story = {
  name: 'D04 its list is open',
  args: { sections: one('D04', 'its list is open', few) },
  play: () => openFilter('D04'),
};
export const D05ManyPages: Story = {
  name: 'D05 many pages: the list scrolls',
  parameters: {
    // The keyboard moves in the list from the field, which keeps the focus: the check can't tell.
    a11y: { config: { rules: [{ id: 'scrollable-region-focusable', enabled: false }] } },
  },
  args: { sections: one('D05', 'many pages: the list scrolls', many) },
  play: () => openFilter('D05'),
};
export const D07Letters: Story = {
  name: 'D07 she types letters',
  args: { sections: one('D07', 'she types letters', many) },
  play: async () => {
    await openFilter('D07', 'ho');
    await waitFor(() => expect(body.getAllByRole('menuitem')).toHaveLength(2));
  },
};
export const D08NoPage: Story = {
  name: 'D08 no page with this name',
  args: { sections: one('D08', 'no page with this name', many) },
  play: async () => {
    await openFilter('D08', 'blog');
    await body.findByText(i18n.t('chat.noPage'));
  },
};
