// What the AI wrote about a client (design: Client's card, A01 to A04): their name, who they are,
// what makes them leave. Each line is corrected in place: its pencil, then × or ✓.
import { i18n } from '#i18n';
import { Check, Pencil, X } from 'lucide-react';
import { Fragment, useState } from 'react';
import { IconButton } from '@/components/IconButton';
import { Separator } from '@/components/ui';
import type { Client } from './Message';

const LINES = ['name', 'who', 'leaves'] as const;
export type ClientLine = (typeof LINES)[number];

export function ClientCard({
  client,
  editing,
  onEditing,
  onSave,
}: {
  client: Client;
  /** The line being corrected: what is around the card (its question, ⋯) waits meanwhile. */
  editing?: ClientLine;
  onEditing: (line?: ClientLine) => void;
  onSave: (line: ClientLine, text: string) => void;
}) {
  return (
    <div className="flex flex-col gap-tiny rounded-card bg-surface p-tiny text-sm shadow-surface">
      {LINES.map((line, i) => (
        <Fragment key={line}>
          {i > 0 && <Separator />}
          {editing === line ? (
            <Correcting
              line={line}
              value={client[line]}
              onCancel={() => onEditing(undefined)}
              onSave={(text) => (onSave(line, text), onEditing(undefined))}
            />
          ) : (
            <div className={row}>
              <span className={words}>
                <span className="text-xs text-muted">{i18n.t(`client.${line}`)}</span>
                <span className="break-words">{client[line]}</span>
              </span>
              <IconButton
                label={i18n.t('client.editLine', [i18n.t(`client.${line}`)])}
                onPress={() => onEditing(line)}
              >
                <Pencil size={16} />
              </IconButton>
            </div>
          )}
        </Fragment>
      ))}
    </div>
  );
}

const row = 'flex items-center gap-small rounded-field py-small pr-tiny pl-small';
const words = 'flex min-w-0 flex-1 flex-col';

/** The line being corrected: Enter saves, Esc cancels. Empty, it can't be saved. */
function Correcting({
  line,
  value,
  onSave,
  onCancel,
}: {
  line: ClientLine;
  value: string;
  onSave: (text: string) => void;
  onCancel: () => void;
}) {
  const [text, setText] = useState(value);
  const save = () => text.trim() && onSave(text.trim());
  return (
    <div className={`${row} bg-default`}>
      <label className={words}>
        <span className="text-xs text-muted">{i18n.t(`client.${line}`)}</span>
        <textarea
          autoFocus
          rows={1}
          value={text}
          placeholder={i18n.t('client.write')}
          onFocus={(e) => e.currentTarget.setSelectionRange(text.length, text.length)}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'Escape') onCancel();
            if (e.key !== 'Enter') return;
            e.preventDefault();
            save();
          }}
          className="field-sizing-content min-h-5 w-full resize-none border-0 bg-transparent p-0 leading-5 break-words outline-none placeholder:text-muted"
        />
      </label>
      <span className="flex flex-none gap-tiny">
        <IconButton label={i18n.t('common.cancel')} variant="outline" onPress={onCancel}>
          <X size={16} />
        </IconButton>
        <IconButton
          label={i18n.t('common.save')}
          variant="primary"
          isDisabled={!text.trim()}
          onPress={save}
        >
          <Check size={16} />
        </IconButton>
      </span>
    </div>
  );
}
