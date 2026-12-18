/*
 * The UI components, each as Pinpoint uses it, twice: HeroUI's original on the left, ours
 * (@/components/ui) on the right. Replacing a component, open this page (gallery.html in the
 * extension) and compare: the right side should behave the same and look good enough.
 * A page for the developer, never shown to reviewers: its texts stay English, outside the locales.
 */
import * as Before from '@heroui/react';
import * as Now from '@/components/ui';
import { Check, Pause, Settings, SlidersHorizontal, Square, Trash2 } from 'lucide-react';
import { Show } from '@/components/Show';
import { useState, type ReactNode } from 'react';
import type { Selection } from 'react-aria-components';

type UI = typeof Now;
/** HeroUI's set, seen through ours: the same names and parts, so one example renders both. */
const heroui = Before as unknown as UI;

type Example = { name: string; note?: string; render: (ui: UI) => ReactNode };

const teams = [
  { id: 'eng', name: 'Engineering' },
  { id: 'des', name: 'Design' },
  { id: 'ops', name: 'Operations' },
];

function Cards({ ui }: { ui: UI }) {
  const [presses, setPresses] = useState(0);
  return (
    <div className="flex flex-col gap-2">
      <ui.Card className="gap-2 rounded-lg p-3 text-sm">
        <strong>Connected to Linear</strong>
        <span className="text-muted">Comments are sent to the Engineering team.</span>
      </ui.Card>
      <ui.Card
        className="gap-1 rounded-lg p-3 text-sm" // HeroUI's Card takes no press: only ours gets one.
        onPress={ui === heroui ? undefined : () => setPresses((n) => n + 1)}
      >
        <strong>Home page review</strong>
        <span className="text-muted">Pressed {presses} times</span>
      </ui.Card>
    </div>
  );
}

function Checked({ ui }: { ui: UI }) {
  const [on, setOn] = useState(true);
  return (
    <ui.Checkbox
      isSelected={on}
      aria-label="Select the comment"
      onChange={setOn}
      className="[--accent-foreground:var(--background)] [--accent:var(--foreground)]"
    >
      <ui.Checkbox.Content>
        <ui.Checkbox.Control>
          <ui.Checkbox.Indicator />
        </ui.Checkbox.Control>
      </ui.Checkbox.Content>
    </ui.Checkbox>
  );
}

function Search({ ui }: { ui: UI }) {
  const [query, setQuery] = useState('');
  return (
    <ui.SearchField aria-label="Search sessions" value={query} onChange={setQuery} fullWidth>
      <ui.SearchField.Group>
        <ui.SearchField.SearchIcon />
        <ui.SearchField.Input placeholder="Search sessions" />
        <ui.SearchField.ClearButton />
      </ui.SearchField.Group>
    </ui.SearchField>
  );
}

function Field({ ui }: { ui: UI }) {
  const [value, setValue] = useState('Pinpoint review');
  return (
    <ui.TextField value={value} onChange={setValue}>
      <ui.Label>Session name</ui.Label>
      <ui.Input />
      <ui.Description>Shown as the parent issue's title.</ui.Description>
    </ui.TextField>
  );
}

function Select({ ui }: { ui: UI }) {
  const [team, setTeam] = useState<string | null>('eng');
  return (
    <ui.ComboBox
      className="w-full"
      selectedKey={team}
      onSelectionChange={(k) => k != null && setTeam(String(k))}
    >
      <ui.Label>Team</ui.Label>
      <ui.ComboBox.InputGroup>
        <ui.Input placeholder="Choose a team" />
        <ui.ComboBox.Trigger />
      </ui.ComboBox.InputGroup>
      <ui.ComboBox.Popover>
        <ui.ListBox>
          {teams.map((t) => (
            <ui.ListBox.Item key={t.id} id={t.id} textValue={t.name}>
              {t.name}
              <ui.ListBox.ItemIndicator />
            </ui.ListBox.Item>
          ))}
        </ui.ListBox>
      </ui.ComboBox.Popover>
    </ui.ComboBox>
  );
}

function Sizes({ ui }: { ui: UI }) {
  const [size, setSize] = useState<Selection>(new Set(['laptop']));
  return (
    <ui.Toolbar aria-label="Toolkit" className="h-10 flex-nowrap gap-0.5 p-1 [&_button]:h-8">
      <ui.ToggleButtonGroup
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
          <ui.ToggleButton key={s} id={s} isIconOnly size="sm" variant="ghost" aria-label={s}>
            {s.charAt(0).toUpperCase()}
          </ui.ToggleButton>
        ))}
      </ui.ToggleButtonGroup>
      <ui.Separator orientation="vertical" className="h-5" />
      <ui.Button isIconOnly size="sm" variant="ghost" aria-label="Pause">
        <Pause size={16} />
      </ui.Button>
      <ui.Button isIconOnly size="sm" variant="ghost" aria-label="Stop">
        <Square size={16} />
      </ui.Button>
    </ui.Toolbar>
  );
}

const examples: Example[] = [
  {
    name: 'Button',
    note: 'primary, secondary, outline, ghost; small; icon only; disabled; pending',
    render: (ui) => (
      <div className="flex flex-wrap items-center gap-2">
        <ui.Button variant="primary">Start session</ui.Button>
        <ui.Button variant="secondary">Cancel</ui.Button>
        <ui.Button variant="outline">Import</ui.Button>
        <ui.Button variant="ghost">Back</ui.Button>
        <ui.Button size="sm" variant="primary">
          Send
        </ui.Button>
        <ui.Button isIconOnly size="sm" variant="ghost" aria-label="Delete" className="rounded-lg">
          <Trash2 size={16} />
        </ui.Button>
        <ui.Button isDisabled>Disabled</ui.Button>
        <ui.Button isPending variant="primary">
          Sending
        </ui.Button>
      </div>
    ),
  },
  {
    name: 'ButtonGroup',
    note: 'a main button and its menu, joined by a separator',
    render: (ui) => (
      <ui.ButtonGroup className="self-start">
        <ui.Button variant="primary">Start session</ui.Button>
        <ui.Button variant="primary" isIconOnly aria-label="Settings">
          <ui.ButtonGroup.Separator />
          <Settings size={16} />
        </ui.Button>
      </ui.ButtonGroup>
    ),
  },
  {
    name: 'Tooltip, Focusable',
    note: 'hover or focus the buttons: 300 ms, then the name (and a lighter shortcut)',
    render: (ui) => (
      <div className="flex gap-2">
        <ui.Tooltip delay={300}>
          <ui.Button isIconOnly variant="ghost" aria-label="Settings">
            <SlidersHorizontal size={16} />
          </ui.Button>
          <ui.Tooltip.Content>
            Settings<span className="opacity-50"> · Alt+S</span>
          </ui.Tooltip.Content>
        </ui.Tooltip>
        <ui.Tooltip delay={300}>
          <ui.Focusable>
            <button className="rounded-lg border px-2 py-1 text-sm">Plain button</button>
          </ui.Focusable>
          <ui.Tooltip.Content placement="bottom" offset={9}>
            Below, 9 px away
          </ui.Tooltip.Content>
        </ui.Tooltip>
      </div>
    ),
  },
  {
    name: 'Toolbar, ToggleButtonGroup, ToggleButton, Separator',
    render: (ui) => <Sizes ui={ui} />,
  },
  {
    name: 'Dropdown, Label',
    note: 'a menu under a button; the last item is a danger one',
    render: (ui) => (
      <ui.Dropdown>
        <ui.Button variant="secondary">
          <Settings size={16} />
          Settings
        </ui.Button>
        <ui.Dropdown.Popover placement="bottom end">
          <ui.Dropdown.Menu onAction={() => {}}>
            <ui.Dropdown.Item id="edit" textValue="Edit">
              <ui.Label>Edit</ui.Label>
            </ui.Dropdown.Item>
            <ui.Dropdown.Item id="export" textValue="Export">
              <ui.Label>Export</ui.Label>
            </ui.Dropdown.Item>
            <ui.Dropdown.Item id="delete" textValue="Delete" variant="danger">
              <ui.Label>Delete</ui.Label>
            </ui.Dropdown.Item>
          </ui.Dropdown.Menu>
        </ui.Dropdown.Popover>
      </ui.Dropdown>
    ),
  },
  {
    name: 'Dropdown sections, Header',
    note: 'the comment list\'s "group by" and "sort by" menu',
    render: (ui) => (
      <ui.Dropdown>
        <ui.Button variant="ghost" size="sm">
          View
        </ui.Button>
        <ui.Dropdown.Popover placement="bottom end">
          <ui.Dropdown.Menu onAction={() => {}}>
            <ui.Dropdown.Section>
              <ui.Header>Group by</ui.Header>
              <ui.Dropdown.Item id="page" textValue="Page">
                <ui.Label>Page</ui.Label>
                <Check size={14} className="ml-auto" />
              </ui.Dropdown.Item>
              <ui.Dropdown.Item id="screen" textValue="Screen size">
                <ui.Label>Screen size</ui.Label>
              </ui.Dropdown.Item>
            </ui.Dropdown.Section>
            <ui.Dropdown.Section>
              <ui.Header>Sort by</ui.Header>
              <ui.Dropdown.Item id="newest" textValue="Newest">
                <ui.Label>Newest</ui.Label>
              </ui.Dropdown.Item>
            </ui.Dropdown.Section>
          </ui.Dropdown.Menu>
        </ui.Dropdown.Popover>
      </ui.Dropdown>
    ),
  },
  {
    name: 'ListBox, Header',
    note: "the toolkit's list of comments, in sections",
    render: (ui) => (
      <ui.ListBox aria-label="Comments" className="max-h-64 overflow-y-auto">
        <ui.ListBox.Section id="laptop">
          <ui.Header className="px-2 pt-1.5 pb-0.5 text-xs font-medium text-muted">
            Laptop
          </ui.Header>
          <ui.ListBox.Item id="1" textValue="Header" className="min-h-0 rounded-lg py-1 text-xs">
            The header overlaps the menu
          </ui.ListBox.Item>
          <ui.ListBox.Item id="2" textValue="Footer" className="min-h-0 rounded-lg py-1 text-xs">
            The footer link is broken
          </ui.ListBox.Item>
        </ui.ListBox.Section>
      </ui.ListBox>
    ),
  },
  { name: 'ComboBox, Input, Label, ListBox', render: (ui) => <Select ui={ui} /> },
  {
    name: 'Popover, Spinner',
    note: 'a panel above a button, here still loading',
    render: (ui) => (
      <ui.Popover>
        <ui.Button isIconOnly variant="secondary" aria-label="Destination settings">
          <SlidersHorizontal size={16} />
        </ui.Button>
        <ui.Popover.Content placement="top end" className="w-72 max-w-[calc(100vw-1rem)]">
          <ui.Popover.Dialog>
            <div className="flex items-center gap-2 text-sm">
              <ui.Spinner size="sm" /> Loading the fields…
            </div>
          </ui.Popover.Dialog>
        </ui.Popover.Content>
      </ui.Popover>
    ),
  },
  { name: 'TextField, Label, Input, Description', render: (ui) => <Field ui={ui} /> },
  { name: 'SearchField', render: (ui) => <Search ui={ui} /> },
  {
    name: 'Checkbox',
    note: 'black when chosen, as in the comment list',
    render: (ui) => <Checked ui={ui} />,
  },
  {
    name: 'Card',
    note: 'a plain card, then a clickable one (ours only: onPress)',
    render: (ui) => <Cards ui={ui} />,
  },
  {
    name: 'Spinner, Separator',
    render: (ui) => (
      <div className="flex items-center gap-3">
        <ui.Spinner size="sm" />
        <ui.Spinner />
        <ui.Separator orientation="vertical" className="h-5" />
        <span className="text-sm">after a vertical separator</span>
      </div>
    ),
  },
];

export function Gallery() {
  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-6 p-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold">UI components</h1>
        <p className="text-sm text-muted">
          Left: HeroUI's original. Right: ours, from @/components/ui. Each replacement should behave
          the same and look good enough.
        </p>
      </header>
      <div className="grid grid-cols-[12rem_1fr_1fr] gap-x-6 text-xs font-medium text-muted">
        <span />
        <span>HeroUI</span>
        <span>Ours</span>
      </div>
      {examples.map((e) => (
        <section
          key={e.name}
          className="grid grid-cols-[12rem_1fr_1fr] items-start gap-x-6 border-t border-separator pt-4"
        >
          <div className="flex flex-col gap-1">
            <h2 className="text-sm font-medium">{e.name}</h2>
            <Show when={e.note} as="p" className="text-xs text-muted">
              {e.note}
            </Show>
          </div>
          <div className="min-w-0">{e.render(heroui)}</div>
          <div className="min-w-0">{e.render(Now)}</div>
        </section>
      ))}
    </main>
  );
}
