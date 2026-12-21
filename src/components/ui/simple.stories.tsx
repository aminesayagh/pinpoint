import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { Card, Separator, Spinner } from '.';

const meta = { title: 'UI/Simple', component: Card } satisfies Meta<typeof Card>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A plain card, then a clickable one (onPress). */
export const Cards: Story = {
  render: function Render() {
    const [presses, setPresses] = useState(0);
    return (
      <div className="flex max-w-sm flex-col gap-2">
        <Card className="gap-2 rounded-lg p-3 text-sm">
          <strong>Connected to Linear</strong>
          <span className="text-muted">Comments are sent to the Engineering team.</span>
        </Card>
        <Card className="gap-1 rounded-lg p-3 text-sm" onPress={() => setPresses((n) => n + 1)}>
          <strong>Home page review</strong>
          <span className="text-muted">Pressed {presses} times</span>
        </Card>
      </div>
    );
  },
};

/** The spinner's sizes (its label comes from the locales), then a vertical separator. */
export const SpinnerAndSeparator: Story = {
  name: 'Spinner, separator',
  render: () => (
    <div className="flex items-center gap-3">
      <Spinner size="sm" />
      <Spinner />
      <Spinner size="lg" />
      <Separator orientation="vertical" className="h-5" />
      <span className="text-sm">after a vertical separator</span>
    </div>
  ),
};
