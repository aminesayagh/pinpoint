// A client's picture that can be changed (design: Client's picture, V03 to V05): a click opens the
// 13 faces, a click on one takes it. No "Save": Esc or a click elsewhere changes nothing.
// Disabled, it is only the picture: no ring, no tooltip, no click.
import { i18n } from '#i18n';
import { useState } from 'react';
import { Avatar } from '@/components/Avatar';
import { Hint } from '@/components/IconButton';
import { Button, ListBox, Popover, tv } from '@/components/ui';
import { FACES } from './faces';

const face = tv({
  base: [
    'mt-0! grid size-(--pp-size-field) min-h-0 place-items-center rounded-full bg-transparent! p-0',
    'data-hovered:scale-110 data-selected:outline-2 data-selected:outline-solid data-selected:outline-offset-2 data-selected:outline-(--pp-color-action)',
  ],
});

export function ClientPicture({
  name,
  picture,
  isDisabled,
  onChange,
}: {
  name: string;
  picture?: string;
  isDisabled?: boolean;
  onChange: (picture: string) => void;
}) {
  const [open, setOpen] = useState(false);
  if (isDisabled) return <Avatar name={name} url={picture} />;
  return (
    <Popover isOpen={open} onOpenChange={setOpen}>
      <Hint label={i18n.t('client.picture')} placement="bottom start">
        <Button
          isIconOnly
          variant="ghost"
          aria-label={i18n.t('client.picture')}
          className="size-(--pp-size-picture) min-w-0 flex-none rounded-full p-0 data-hovered:outline-2 data-hovered:outline-offset-1 data-hovered:outline-border data-hovered:outline-solid"
        >
          <Avatar name={name} url={picture} />
        </Button>
      </Hint>
      <Popover.Content placement="bottom start">
        <Popover.Dialog className="p-medium" aria-label={i18n.t('client.picture')}>
          <ListBox
            autoFocus
            aria-label={i18n.t('client.picture')}
            layout="grid"
            selectionMode="single"
            disallowEmptySelection
            selectedKeys={picture ? [picture] : []}
            className="grid grid-cols-5 gap-small overflow-visible p-0"
          >
            {FACES.map((url, i) => (
              <ListBox.Item
                key={url}
                id={url}
                textValue={i18n.t('client.face', [i + 1])}
                aria-label={i18n.t('client.face', [i + 1])}
                className={face()}
                // On the item, not onSelectionChange: the current face closes the window too.
                onPress={() => (onChange(url), setOpen(false))}
              >
                <Avatar url={url} size={40} />
              </ListBox.Item>
            ))}
          </ListBox>
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}
