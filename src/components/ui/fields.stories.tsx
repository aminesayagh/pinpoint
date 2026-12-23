import type { Meta, StoryObj } from '@storybook/react-vite';
import { SlidersHorizontal } from 'lucide-react';
import { useState } from 'react';
import {
  Button,
  Checkbox,
  ComboBox,
  Description,
  Header,
  Input,
  Label,
  ListBox,
  Popover,
  SearchField,
  Spinner,
  TextField,
} from '.';

const meta = { title: 'UI/Fields', component: TextField } satisfies Meta<typeof TextField>;
export default meta;
type Story = StoryObj<typeof meta>;

const teams = [
  { id: 'eng', name: 'Engineering' },
  { id: 'des', name: 'Design' },
  { id: 'ops', name: 'Operations' },
];

/** A text field with its label and description. */
export const Text: Story = {
  render: function Render() {
    const [value, setValue] = useState('Pinpoint review');
    return (
      <TextField value={value} onChange={setValue} className="max-w-sm">
        <Label>Session name</Label>
        <Input />
        <Description>Shown as the parent issue's title.</Description>
      </TextField>
    );
  },
};

export const Search: Story = {
  render: function Render() {
    const [query, setQuery] = useState('');
    return (
      <SearchField aria-label="Search sessions" value={query} onChange={setQuery} className="max-w-sm">
        <SearchField.Group>
          <SearchField.SearchIcon />
          <SearchField.Input placeholder="Search sessions" />
          <SearchField.ClearButton />
        </SearchField.Group>
      </SearchField>
    );
  },
};

/** A combo box: type to filter, or open the list. */
export const Select: Story = {
  render: function Render() {
    const [team, setTeam] = useState<string | null>('eng');
    return (
      <ComboBox
        className="max-w-sm"
        selectedKey={team}
        onSelectionChange={(k) => k != null && setTeam(String(k))}
      >
        <Label>Team</Label>
        <ComboBox.InputGroup>
          <Input placeholder="Choose a team" />
          <ComboBox.Trigger />
        </ComboBox.InputGroup>
        <ComboBox.Popover>
          <ListBox>
            {teams.map((t) => (
              <ListBox.Item key={t.id} id={t.id} textValue={t.name}>
                {t.name}
                <ListBox.ItemIndicator />
              </ListBox.Item>
            ))}
          </ListBox>
        </ComboBox.Popover>
      </ComboBox>
    );
  },
};

/** Black when chosen, as in the comment list. */
export const Check: Story = {
  render: function Render() {
    const [on, setOn] = useState(true);
    return (
      <Checkbox
        isSelected={on}
        aria-label="Select the comment"
        onChange={setOn}
        className="[--accent-foreground:var(--background)] [--accent:var(--foreground)]"
      >
        <Checkbox.Content>
          <Checkbox.Control>
            <Checkbox.Indicator />
          </Checkbox.Control>
        </Checkbox.Content>
      </Checkbox>
    );
  },
};

/** The toolkit's list of comments, in sections. */
export const List: Story = {
  render: () => (
    <ListBox aria-label="Comments" className="max-h-64 max-w-sm overflow-y-auto">
      <ListBox.Section id="laptop">
        <Header className="px-2 pt-1.5 pb-0.5 text-xs font-medium text-muted">Laptop</Header>
        <ListBox.Item id="1" textValue="Header" className="min-h-0 rounded-lg py-1 text-xs">
          The header overlaps the menu
        </ListBox.Item>
        <ListBox.Item id="2" textValue="Footer" className="min-h-0 rounded-lg py-1 text-xs">
          The footer link is broken
        </ListBox.Item>
      </ListBox.Section>
    </ListBox>
  ),
};

/** A panel above a button, here still loading. */
export const PopoverPanel: Story = {
  name: 'Popover',
  render: () => (
    <div className="pt-24">
      <Popover>
        <Button isIconOnly variant="secondary" aria-label="Destination settings">
          <SlidersHorizontal size={16} />
        </Button>
        <Popover.Content placement="top end" className="w-72 max-w-[calc(100vw-1rem)]">
          <Popover.Dialog>
            <div className="flex items-center gap-2 text-sm">
              <Spinner size="sm" /> Loading the fields…
            </div>
          </Popover.Dialog>
        </Popover.Content>
      </Popover>
    </div>
  ),
};
