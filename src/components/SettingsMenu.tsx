import { Settings } from 'lucide-react';
import { Button, ButtonGroup, Dropdown, Label } from '@heroui/react';

export type SettingsKey = 'issues' | 'account' | 'export' | 'import';

/**
 * The ⚙ joined to the footer's main button (footer.menu): everything about the settings, on the
 * session list and on the session screen alike.
 */
export function SettingsMenu({ onAction }: { onAction: (key: SettingsKey) => void }) {
  return (
    <Dropdown>
      {/* Lighter than the main button beside it: Start session is the action, this is a menu. */}
      <Button variant="secondary">
        <ButtonGroup.Separator />
        <Settings size={16} />
        Settings
      </Button>
      <Dropdown.Popover placement="top end">
        <Dropdown.Menu onAction={(k) => onAction(k as SettingsKey)}>
          <Dropdown.Item id="issues" textValue="Manage issues">
            <Label>Manage issues</Label>
          </Dropdown.Item>
          <Dropdown.Item id="account" textValue="Manage account">
            <Label>Manage account</Label>
          </Dropdown.Item>
          <Dropdown.Item id="export" textValue="Export settings">
            <Label>Export settings</Label>
          </Dropdown.Item>
          <Dropdown.Item id="import" textValue="Import settings">
            <Label>Import settings</Label>
          </Dropdown.Item>
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}
