import type { Meta, StoryObj } from '@storybook/react-vite';
import { Pause, Settings, Square, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { Selection } from 'react-aria-components';
import { Button, ButtonGroup, Separator, ToggleButton, ToggleButtonGroup, Toolbar } from '.';

const meta = {
  title: 'UI/Button',
  component: Button,
  args: { children: 'Start session', variant: 'primary', size: 'md' },
  argTypes: {
    variant: {
      control: 'select',
      options: ['primary', 'secondary', 'tertiary', 'ghost', 'outline', 'danger'],
    },
    size: { control: 'inline-radio', options: ['sm', 'md', 'lg'] },
  },
} satisfies Meta<typeof Button>;
export default meta;
type Story = StoryObj<typeof meta>;

/** One button; change its look in the controls. */
export const Playground: Story = {};

export const Variants: Story = {
  render: () => (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="primary">Start session</Button>
      <Button variant="secondary">Cancel</Button>
      <Button variant="tertiary">Later</Button>
      <Button variant="outline">Import</Button>
      <Button variant="ghost">Back</Button>
      <Button variant="danger">Delete</Button>
    </div>
  ),
};

export const Sizes: Story = {
  render: () => (
    <div className="flex items-center gap-2">
      <Button size="sm">Send</Button>
      <Button size="md">Send</Button>
      <Button size="lg">Send</Button>
    </div>
  ),
};

export const States: Story = {
  render: () => (
    <div className="flex items-center gap-2">
      <Button isIconOnly size="sm" variant="ghost" aria-label="Delete" className="rounded-lg">
        <Trash2 />
      </Button>
      <Button isDisabled>Disabled</Button>
      <Button isPending>Sending</Button>
    </div>
  ),
};

/** A main button and its menu, joined by a separator. */
export const Group: Story = {
  render: () => (
    <ButtonGroup>
      <Button variant="primary">Start session</Button>
      <Button variant="primary" isIconOnly aria-label="Settings">
        <ButtonGroup.Separator />
        <Settings />
      </Button>
    </ButtonGroup>
  ),
};

/** The toolkit: screen sizes as toggle buttons, then pause and stop. */
export const ToolbarWithToggles: Story = {
  name: 'Toolbar, toggle buttons',
  render: function Render() {
    const [size, setSize] = useState<Selection>(new Set(['laptop']));
    return (
      <Toolbar aria-label="Toolkit" className="h-10 flex-nowrap gap-0.5 p-1 [&_button]:h-8">
        <ToggleButtonGroup
          aria-label="Screen size"
          isDetached
          size="sm"
          selectionMode="single"
          disallowEmptySelection
          selectedKeys={size}
          onSelectionChange={setSize}
          className="gap-1"
        >
          {['laptop', 'tablet', 'phone'].map((s) => (
            <ToggleButton key={s} id={s} isIconOnly size="sm" variant="ghost" aria-label={s}>
              {s.charAt(0).toUpperCase()}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
        <Separator orientation="vertical" className="h-5" />
        <Button isIconOnly size="sm" variant="ghost" aria-label="Pause">
          <Pause size={16} />
        </Button>
        <Button isIconOnly size="sm" variant="ghost" aria-label="Stop">
          <Square size={16} />
        </Button>
      </Toolbar>
    );
  },
};
