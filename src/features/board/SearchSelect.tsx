import { ComboBox, Input, Label, ListBox } from '@/components/ui';
import type { Named } from './linear/api';

/** Pick one item of a board list, with a search (component `select.search`). */
export function SearchSelect({
  label,
  placeholder,
  items,
  selected,
  onChange,
  isInvalid,
}: {
  label: string;
  placeholder: string;
  items: Named[];
  selected?: string;
  onChange: (id: string) => void;
  isInvalid?: boolean;
}) {
  return (
    <ComboBox
      className="w-full"
      selectedKey={selected ?? null}
      isInvalid={isInvalid}
      onSelectionChange={(key) => key != null && onChange(String(key))}
    >
      <Label>{label}</Label>
      <ComboBox.InputGroup>
        <Input placeholder={placeholder} />
        <ComboBox.Trigger />
      </ComboBox.InputGroup>
      <ComboBox.Popover>
        <ListBox>
          {items.map((i) => (
            <ListBox.Item key={i.id} id={i.id} textValue={i.name}>
              {i.name}
              <ListBox.ItemIndicator />
            </ListBox.Item>
          ))}
        </ListBox>
      </ComboBox.Popover>
    </ComboBox>
  );
}
