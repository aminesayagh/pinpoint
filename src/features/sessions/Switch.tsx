import { Button } from '@heroui/react';
import { useState, type ReactNode } from 'react';
import { listSessions, SESSION_STATUS } from '@/lib/db';
import { useLive } from '@/lib/useLive';
import { sessionName } from './SessionList';

/**
 * UC-72: starting or resuming a session while another is in progress asks first, then the other
 * one pauses (the database does that when this one goes in progress).
 */
export function useSwitch(self?: string) {
  const sessions = useLive(listSessions).value;
  const other = sessions?.find((s) => s.status === SESSION_STATUS.in_progress && s.id !== self);
  const [pending, setPending] = useState<{ go: () => void; label: string }>();

  const ask = (go: () => void, label: string) => (other ? setPending({ go, label }) : go());
  const dialog: ReactNode = pending && other && (
    <div
      role="alertdialog"
      aria-labelledby="switch-title"
      className="flex flex-col gap-2 rounded-lg border border-default p-3"
    >
      <p id="switch-title" className="text-sm font-semibold">
        Pause {sessionName(other)}?
      </p>
      <p className="text-sm text-muted">
        One session is in progress at a time. You can resume it from the list.
      </p>
      <div className="flex gap-2">
        <Button size="sm" variant="secondary" onPress={() => setPending(undefined)}>
          Cancel
        </Button>
        <Button
          size="sm"
          onPress={() => {
            setPending(undefined);
            pending.go();
          }}
        >
          {pending.label}
        </Button>
      </div>
    </div>
  );
  return { ask, dialog };
}
