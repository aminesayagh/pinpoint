import type { Meta, StoryObj } from '@storybook/react-vite';
import { Check, Settings } from 'lucide-react';
import { Button, Dropdown, Header, Label } from '.';

const meta = { title: 'UI/Dropdown', component: Dropdown } satisfies Meta<typeof Dropdown>;
export default meta;
type Story = StoryObj; // render-only stories: no args to require

/** A menu under a button; the last item is a danger one. */
export const Menu: Story = {
  render: () => (
    <Dropdown>
      <Button variant="secondary">
        <Settings size={16} />
        Settings
      </Button>
      <Dropdown.Popover placement="bottom end">
        <Dropdown.Menu onAction={() => {}}>
          <Dropdown.Item id="edit" textValue="Edit">
            <Label>Edit</Label>
          </Dropdown.Item>
          <Dropdown.Item id="export" textValue="Export">
            <Label>Export</Label>
          </Dropdown.Item>
          <Dropdown.Item id="delete" textValue="Delete" variant="danger">
            <Label>Delete</Label>
          </Dropdown.Item>
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  ),
};

/** The comment list's "group by" and "sort by" menu. */
export const Sections: Story = {
  render: () => (
    <Dropdown>
      <Button variant="ghost" size="sm">
        View
      </Button>
      <Dropdown.Popover placement="bottom end">
        <Dropdown.Menu onAction={() => {}}>
          <Dropdown.Section>
            <Header>Group by</Header>
            <Dropdown.Item id="page" textValue="Page">
              <Label>Page</Label>
              <Check size={14} className="ml-auto" />
            </Dropdown.Item>
            <Dropdown.Item id="screen" textValue="Screen size">
              <Label>Screen size</Label>
            </Dropdown.Item>
          </Dropdown.Section>
          <Dropdown.Section>
            <Header>Sort by</Header>
            <Dropdown.Item id="newest" textValue="Newest">
              <Label>Newest</Label>
            </Dropdown.Item>
          </Dropdown.Section>
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  ),
};
