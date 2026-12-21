import type { Meta, StoryObj } from '@storybook/react-vite';
import { SlidersHorizontal } from 'lucide-react';
import { Button, Focusable, Tooltip } from '.';

const meta = { title: 'UI/Tooltip', component: Tooltip } satisfies Meta<typeof Tooltip>;
export default meta;
type Story = StoryObj; // render-only stories: no args to require

/** Hover or focus: 300 ms, then the name and a lighter shortcut. */
export const WithShortcut: Story = {
  render: () => (
    <Tooltip delay={300}>
      <Button isIconOnly variant="ghost" aria-label="Settings">
        <SlidersHorizontal size={16} />
      </Button>
      <Tooltip.Content>
        Settings<span className="opacity-50"> · Alt+S</span>
      </Tooltip.Content>
    </Tooltip>
  ),
};

/** On a plain element (Focusable), below it, 9 px away. */
export const OnPlainElement: Story = {
  render: () => (
    <Tooltip delay={300}>
      <Focusable>
        <button className="rounded-lg border px-2 py-1 text-sm">Plain button</button>
      </Focusable>
      <Tooltip.Content placement="bottom" offset={9}>
        Below, 9 px away
      </Tooltip.Content>
    </Tooltip>
  ),
};
