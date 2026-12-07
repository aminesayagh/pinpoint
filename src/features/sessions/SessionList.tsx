import { Ellipsis } from 'lucide-react';
import { Button, Dropdown, Label, Tabs } from '@heroui/react';
import { useState } from 'react';
import {
  commentCounts,
  deleteSession,
  listSessions,
  SESSION_STATUS,
  type SessionView,
} from '@/lib/db';
import { useLive } from '@/lib/useLive';
import { stopRecording } from '@/features/selection/useRecording';
import { ago } from '@/lib/time';

/** The title of the page commented first, among a session's comments. */
export const firstPage = (items: { sequence_number: number; page_title?: string }[]) =>
  [...items].sort((a, b) => a.sequence_number - b.sequence_number)[0]?.page_title?.trim() ||
  undefined;

/**
 * Until it has a name, a session shows a suggestion: the page it was first commented on, or when
 * it started. It isn't saved: sending offers it as the name, to keep or change.
 */
export function suggestedName(s: SessionView, firstPage?: string) {
  if (firstPage) return `${firstPage} review`;
  const at = new Date(s.created_at);
  return `Review of ${at.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}, ${at.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`;
}

export function SessionList({ onOpen }: { onOpen: (id: string) => void }) {
  const sessions = useLive(listSessions);
  const counts = useLive(commentCounts).value;
  const open = sessions.value?.filter((s) => s.status !== SESSION_STATUS.ended) ?? [];
  const ended = sessions.value?.filter((s) => s.status === SESSION_STATUS.ended) ?? [];

  return (
    <div className="flex flex-col gap-6">
      {sessions.error && (
        <p className="text-sm text-danger">
          Could not read saved sessions: {sessions.error.message}
        </p>
      )}
      {/* UC-47: ended sessions have their own tab. */}
      <Tabs>
        <Tabs.ListContainer>
          <Tabs.List aria-label="Sessions">
            <Tabs.Tab id="open">
              Open
              <Tabs.Indicator />
            </Tabs.Tab>
            <Tabs.Tab id="ended">
              Ended
              <Tabs.Indicator />
            </Tabs.Tab>
          </Tabs.List>
        </Tabs.ListContainer>
        <Tabs.Panel id="open" className="pt-3">
          <Group sessions={open} counts={counts} onOpen={onOpen} empty="No open session." />
        </Tabs.Panel>
        <Tabs.Panel id="ended" className="pt-3">
          <Group
            sessions={ended}
            counts={counts}
            onOpen={onOpen}
            empty="No ended session yet. A session ends once it is sent."
          />
        </Tabs.Panel>
      </Tabs>
    </div>
  );
}

function Group({
  sessions,
  empty,
  counts,
  onOpen,
}: {
  sessions: SessionView[];
  empty: string;
  counts?: Map<string, { total: number; sent: number; firstPage?: string }>;
  onOpen: (id: string) => void;
}) {
  const [deleting, setDeleting] = useState<string>();
  const [error, setError] = useState<string>();
  if (!sessions.length) return <p className="text-sm text-muted">{empty}</p>;
  return (
    <section className="flex flex-col gap-2">
      <ul className="flex flex-col divide-y divide-default rounded-lg border border-default">
        {sessions.map((s) => {
          const c = counts?.get(s.id);
          return (
            <li key={s.id}>
              <div className="flex items-center gap-1 pr-2">
                <button
                  className="flex min-w-0 flex-1 flex-col items-start gap-0.5 px-3 py-2 text-left hover:bg-default/40"
                  onClick={() => onOpen(s.id)}
                >
                  <span className={`text-sm ${s.name ? 'font-medium' : 'text-muted italic'}`}>
                    {s.name || suggestedName(s, c?.firstPage)}
                  </span>
                  <span className="text-xs text-muted">
                    {s.status === SESSION_STATUS.ended && s.ended_at
                      ? `Ended · sent ${ago(s.ended_at)}`
                      : plural(c?.total ?? 0, 'comment')}
                  </span>
                </button>
                <Dropdown>
                  <Button
                    isIconOnly
                    size="sm"
                    variant="ghost"
                    aria-label={`More actions for ${s.name || 'this session'}`}
                  >
                    <Ellipsis size={16} />
                  </Button>
                  <Dropdown.Popover>
                    <Dropdown.Menu onAction={() => setDeleting(s.id)}>
                      <Dropdown.Item id="delete" textValue="Delete" variant="danger">
                        <Label>Delete</Label>
                      </Dropdown.Item>
                    </Dropdown.Menu>
                  </Dropdown.Popover>
                </Dropdown>
              </div>
              {deleting === s.id && (
                <DeleteSession
                  session={s}
                  unsent={counts && (c ? c.total - c.sent : 0)}
                  onCancel={() => setDeleting(undefined)}
                  onDelete={() =>
                    // A recording of it stops first; its video is then dropped with it.
                    void stopRecording(s.id)
                      .then(() => deleteSession(s.id))
                      .then(
                        () => (setDeleting(undefined), setError(undefined)),
                        (e: Error) => setError(`Could not delete: ${e.message}`),
                      )
                  }
                />
              )}
            </li>
          );
        })}
      </ul>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </section>
  );
}

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/** UC-48: deleting asks first, and says what is lost. */
function DeleteSession({
  session,
  unsent,
  onCancel,
  onDelete,
}: {
  session: SessionView;
  /** Undefined while the counts load: nothing to tell yet, and Delete waits. */
  unsent?: number;
  onCancel: () => void;
  onDelete: () => void;
}) {
  return (
    <div
      role="alertdialog"
      aria-labelledby={`delete-${session.id}`}
      className="flex flex-col gap-2 border-t border-default p-3"
    >
      <p id={`delete-${session.id}`} className="text-sm font-semibold">
        Delete {session.name || 'this session'}?
      </p>
      <p className="text-sm text-muted">
        {unsent === undefined
          ? 'Counting its comments…'
          : unsent
            ? `Its ${unsent === 1 ? 'unsent comment' : `${unsent} unsent comments`} will never be sent.`
            : 'All its comments were sent.'}{' '}
        Issues already in Linear stay.
      </p>
      <div className="flex gap-2">
        <Button size="sm" variant="secondary" onPress={onCancel}>
          Cancel
        </Button>
        <Button size="sm" variant="danger" isDisabled={unsent === undefined} onPress={onDelete}>
          Delete
        </Button>
      </div>
    </div>
  );
}
