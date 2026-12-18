import { i18n } from '#i18n';
import { Settings } from 'lucide-react';
import { Button, ButtonGroup, Dropdown, Label } from '@/components/ui';

export type SettingsKey = 'issues' | 'account' | 'export' | 'import' | 'refresh';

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
        {i18n.t('common.settings')}
      </Button>
      <Dropdown.Popover placement="top end">
        <Dropdown.Menu onAction={(k) => onAction(k as SettingsKey)}>
          <Dropdown.Item id="issues" textValue={i18n.t('menu.issues')}>
            <Label>{i18n.t('menu.issues')}</Label>
          </Dropdown.Item>
          <Dropdown.Item id="account" textValue={i18n.t('menu.account')}>
            <Label>{i18n.t('menu.account')}</Label>
          </Dropdown.Item>
          <Dropdown.Item id="export" textValue={i18n.t('menu.export')}>
            <Label>{i18n.t('menu.export')}</Label>
          </Dropdown.Item>
          <Dropdown.Item id="import" textValue={i18n.t('menu.import')}>
            <Label>{i18n.t('menu.import')}</Label>
          </Dropdown.Item>
          {/* Pinpoint keeps what it read from Linear; this asks it all again (linearCache). */}
          <Dropdown.Item id="refresh" textValue={i18n.t('menu.refresh')}>
            <Label>{i18n.t('menu.refresh')}</Label>
          </Dropdown.Item>
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}
