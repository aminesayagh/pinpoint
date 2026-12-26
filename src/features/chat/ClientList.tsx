// The reviewer's clients in a list (design: List of clients, L01 to L05), opened over the message
// field by "@". The field holds the keyboard (useAtList): here is only what is shown.
import { i18n } from '#i18n';
import { Plus } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Avatar } from '@/components/Avatar';
import { Separator, tv } from '@/components/ui';
import type { Client } from './Message';

const plusClass = tv({
  base: 'grid size-(--pp-size-picture) flex-none place-items-center rounded-full',
  // On a gray row, the disc turns white.
  variants: { on: { true: 'bg-surface', false: 'bg-default in-data-hovered:bg-surface' } },
});

/** A client's picture, name and line; without a client, "New client". */
export function ClientRow({ client, on = false }: { client?: Client; on?: boolean }) {
  return (
    <span className="flex w-full min-w-0 items-center gap-small p-small text-left">
      {client ? (
        <Avatar name={client.name} url={client.picture} />
      ) : (
        <span className={plusClass({ on })}>
          <Plus size={16} />
        </span>
      )}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-medium">{client ? client.name : i18n.t('client.new')}</span>
        <span className="truncate text-xs text-muted">
          {client ? client.who : i18n.t('client.newHint')}
        </span>
      </span>
    </span>
  );
}

const optionClass = tv({
  base: 'cursor-pointer rounded-field',
  variants: { active: { true: 'bg-default', false: '' } },
});

export function ClientList({
  id,
  clients,
  noMatch,
  active,
  onActive,
  onPick,
}: {
  /** The listbox's id: its options are `${id}-0`, `${id}-1`…, "New client" the last. */
  id: string;
  /** Those the letters typed after "@" find. */
  clients: Client[];
  /** Letters are typed and no client has them. */
  noMatch: boolean;
  /** The gray row, which Enter picks. */
  active: number;
  onActive: (i: number) => void;
  /** No client: "New client". */
  onPick: (client?: Client) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  // The arrows bring a row below the edge into view; the mouse is already on its row.
  useEffect(() => {
    const row = box.current?.querySelector('[aria-selected="true"]');
    if (row && !row.matches(':hover')) row.scrollIntoView({ block: 'nearest' });
  }, [active]);
  const option = (i: number, client?: Client) => (
    <div
      key={client?.id ?? 'new'}
      id={`${id}-${i}`}
      role="option"
      aria-selected={i === active}
      className={optionClass({ active: i === active })}
      // Keep the focus in the field.
      onMouseDown={(e) => e.preventDefault()}
      onMouseMove={() => i !== active && onActive(i)}
      onClick={() => onPick(client)}
    >
      <ClientRow client={client} on={i === active} />
    </div>
  );
  return (
    <div
      ref={box}
      id={id}
      role="listbox"
      aria-label={i18n.t('client.yours')}
      className="flex flex-col gap-tiny rounded-card bg-surface p-tiny text-sm shadow-overlay"
    >
      {noMatch ? (
        <p role="presentation" className="p-small text-muted">
          {i18n.t('client.none')}
        </p>
      ) : (
        <p role="presentation" className="px-small pt-1.5 pb-tiny text-xs text-muted">
          {i18n.t('client.yours')}
        </p>
      )}
      {clients.length > 0 && (
        <div role="presentation" className="flex max-h-63 flex-col gap-tiny overflow-y-auto">
          {clients.map((c, i) => option(i, c))}
        </div>
      )}
      {(clients.length > 0 || noMatch) && <Separator />}
      {option(clients.length)}
    </div>
  );
}
