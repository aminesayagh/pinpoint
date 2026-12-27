// "Toggle tabs": the seven variations of the design, then one to try.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Laptop, Smartphone, Tablet } from 'lucide-react';
import { useState, type ComponentProps } from 'react';
import { expect, userEvent, within } from 'storybook/test';
import { ToggleTabs } from '.';

const words = [
  { id: 'comments', label: 'Comments' },
  { id: 'issues', label: 'Issues sent' },
  { id: 'stories', label: 'Stories' },
];
const icons = [
  { id: 'laptop', label: 'Laptop', icon: Laptop },
  { id: 'tablet', label: 'Tablet', icon: Tablet },
  { id: 'phone', label: 'Phone', icon: Smartphone },
];
const counted = icons.map((tab, i) => ({ ...tab, count: [2, 1, 1][i] }));

function Tabs({ tabs }: Pick<ComponentProps<typeof ToggleTabs>, 'tabs'>) {
  const [value, setValue] = useState(tabs[0]!.id);
  return <ToggleTabs label="Shown" tabs={tabs} value={value} onChange={setValue} />;
}

declare module 'vitest/browser' {
  interface BrowserCommands {
    /** In vitest.config.ts. */
    setMotion(on: boolean): Promise<void>;
  }
}

const meta = {
  title: 'UI/Toggle tabs',
  component: Tabs,
  args: { tabs: words },
  decorators: [
    (Story) => (
      <div className="w-max rounded-card bg-surface p-6">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof Tabs>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A click or an arrow key moves the pill, which glides from one tab to the next. */
export const Words: Story = {
  name: 'TT01 Words',
  play: async ({ canvasElement }) => {
    const tab = (name: string) => within(canvasElement).getByRole('radio', { name });
    await userEvent.click(tab('Stories'));
    await expect(tab('Stories')).toBeChecked();
    await expect(tab('Comments')).not.toBeChecked();
    // One is always chosen.
    await userEvent.click(tab('Stories'));
    await expect(tab('Stories')).toBeChecked();
  },
};
export const IconsAndNumbers: Story = { name: 'TT02 Icons and numbers', args: { tabs: counted } };
/** Each icon's name is in its tooltip. */
export const Icons: Story = { name: 'TT03 Icons', args: { tabs: icons } };
/** Not chosen (TT04) and chosen (TT06), with the mouse on "Issues sent" (TT05). */
export const Hovered: Story = {
  name: 'TT04 to TT06 The mouse on one',
  play: async ({ canvasElement }) => {
    await userEvent.hover(within(canvasElement).getByRole('radio', { name: 'Issues sent' }));
  },
};
export const Keyboard: Story = {
  name: 'TT07 Reached with the keyboard',
  play: async ({ canvasElement }) => {
    await userEvent.tab();
    await expect(within(canvasElement).getByRole('radio', { name: 'Comments' })).toHaveFocus();
  },
};

/**
 * A real mouse, held as a person does, near the edge of each tab: a pressed button shrinks, and the
 * click was lost when it had shrunk away from the mouse. In the tests only.
 */
export const PressedOnItsEdge: Story = {
  name: 'Pressed on its edge',
  play: async ({ canvasElement }) => {
    if (!(globalThis as { __vitest_browser__?: boolean }).__vitest_browser__) return;
    const { commands, page, userEvent: mouse } = await import('vitest/browser');
    // The tests ask for reduced motion, and then nothing shrinks: motion is on for these presses only.
    await commands.setMotion(true);
    try {
      await expect(matchMedia('(prefers-reduced-motion: reduce)').matches).toBe(false);
      for (const name of ['Issues sent', 'Stories', 'Comments']) {
        const tab = within(canvasElement).getByRole('radio', { name });
        const position = { x: tab.offsetWidth * 0.94, y: tab.offsetHeight * 0.8 };
        await mouse.click(page.elementLocator(tab), { position, delay: 200 });
        await expect(tab).toBeChecked();
      }
    } finally {
      await commands.setMotion(false);
    }
    await mouse.unhover(document.body);
  },
};
