// The ⋯ of a client's message and of a plan: what can be done, then Delete, asked twice. Each line
// names its object ("Edit client"): the two menus are close to each other on the screen.
import { i18n } from '#i18n';
import { Ellipsis } from 'lucide-react';
import { IconButton } from '@/components/IconButton';
import { Dropdown, Label } from '@/components/ui';
import { useConfirmDelete } from '@/components/useConfirmDelete';

type Item = { id: string; label: string; onPress: () => void };

function ObjectMenu({
  items,
  remove,
  onDelete,
}: {
  items: Item[];
  /** Delete's text, naming what it deletes. */
  remove: string;
  onDelete: () => void;
}) {
  const confirm = useConfirmDelete();
  return (
    <Dropdown {...confirm.menu('it')}>
      <IconButton label={i18n.t('common.more')}>
        <Ellipsis size={16} />
      </IconButton>
      <Dropdown.Popover placement="bottom end" className="w-45 min-w-0 rounded-(--pp-radius-card)">
        <Dropdown.Menu
          onAction={(k) =>
            k === 'delete'
              ? confirm.press('it', onDelete)
              : items.find((i) => i.id === k)?.onPress()
          }
        >
          {items.map((i) => (
            <Dropdown.Item key={i.id} id={i.id} textValue={i.label}>
              <Label>{i.label}</Label>
            </Dropdown.Item>
          ))}
          <Dropdown.Item
            id="delete"
            textValue={remove}
            variant="danger"
            shouldCloseOnSelect={false}
          >
            <Label>{confirm.label('it', remove)}</Label>
          </Dropdown.Item>
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}

export type ClientActions = { onEdit: () => void; onDelete: () => void };
export const ClientMenu = ({ onEdit, onDelete }: ClientActions) => (
  <ObjectMenu
    items={[{ id: 'edit', label: i18n.t('client.edit'), onPress: onEdit }]}
    remove={i18n.t('client.delete')}
    onDelete={onDelete}
  />
);

export type StoryActions = { onRunAgain: () => void; onEdit: () => void; onDelete: () => void };
export const StoryMenu = ({ onRunAgain, onEdit, onDelete }: StoryActions) => (
  <ObjectMenu
    items={[
      { id: 'again', label: i18n.t('story.runAgain'), onPress: onRunAgain },
      { id: 'edit', label: i18n.t('story.edit'), onPress: onEdit },
    ]}
    remove={i18n.t('story.delete')}
    onDelete={onDelete}
  />
);
