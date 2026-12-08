import { Ellipsis } from 'lucide-react';
import { IconButton } from '@/components/IconButton';
import { Card, Dropdown, Label, SearchField, Tabs } from '@heroui/react';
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
  // The search: a session whose name (or suggested name) holds the words typed, in any order.
  const [query, setQuery] = useState('');
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const found = (sessions.value ?? []).filter((s) => {
    const name = (s.name || suggestedName(s, counts?.get(s.id)?.firstPage)).toLowerCase();
    return words.every((w) => name.includes(w));
  });
  const open = found.filter((s) => s.status !== SESSION_STATUS.ended);
  const ended = found.filter((s) => s.status === SESSION_STATUS.ended);
  const none = words.length ? 'No session matches.' : undefined;

  return (
    <div className="flex flex-col gap-6">
      {sessions.error && (
        <p className="text-sm text-danger">
          Could not read saved sessions: {sessions.error.message}
        </p>
      )}
      <SearchField aria-label="Search the sessions" value={query} onChange={setQuery} fullWidth>
        <SearchField.Group>
          <SearchField.SearchIcon />
          <SearchField.Input placeholder="Search the sessions" />
          <SearchField.ClearButton />
        </SearchField.Group>
      </SearchField>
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
          <Group
            sessions={open}
            counts={counts}
            onOpen={onOpen}
            empty={none ?? 'No open session.'}
          />
        </Tabs.Panel>
        <Tabs.Panel id="ended" className="pt-3">
          <Group
            sessions={ended}
            counts={counts}
            onOpen={onOpen}
            empty={none ?? 'No ended session yet. A session ends once it is sent.'}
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
  // Delete asks in the menu itself: "Delete" shows "Yes, delete it" under it, which deletes;
  // closing the menu cancels. A second item, not a second press: a double-click on "Delete" (or
  // a quick confirm) never counts wrong.
  // A second press within half a second is the same double-click, not a confirmation.
  const [sure, setSure] = useState<string>(); // the session whose deletion is asked
  const [error, setError] = useState<string>();
  if (!sessions.length) return <p className="text-sm text-muted">{empty}</p>;
  return (
    <section className="flex flex-col gap-2">
      <Card className="overflow-hidden rounded-lg p-0">
        <ul className="flex flex-col divide-y divide-default">
          {sessions.map((s) => {
            const c = counts?.get(s.id);
            return (
              <li key={s.id}>
                <div className="flex items-center gap-1 pr-2">
                  <button
                    className="flex min-w-0 flex-1 flex-col items-start gap-0.5 px-3 py-2 text-left hover:bg-default/40"
                    onClick={() => onOpen(s.id)}
                  >
                    {/* Its name, or the one suggested, as a comment's first line reads. */}
                    <span className="text-sm">{s.name || suggestedName(s, c?.firstPage)}</span>
                    <span className="text-xs text-muted">
                      {s.status === SESSION_STATUS.ended && s.ended_at
                        ? `Ended · sent ${ago(s.ended_at)}`
                        : plural(c?.total ?? 0, 'comment')}
                    </span>
                  </button>
                  <Dropdown onOpenChange={(open) => open || setSure(undefined)}>
                    <IconButton
                      label="More actions"
                      aria-label={`More actions for ${s.name || 'this session'}`}
                    >
                      <Ellipsis size={16} />
                    </IconButton>
                    <Dropdown.Popover>
                      <Dropdown.Menu
                        onAction={(k) =>
                          k === 'delete'
                            ? setSure(s.id)
                            : // A recording of it stops first; its video is then dropped with it.
                              void stopRecording(s.id)
                                .then(() => deleteSession(s.id))
                                .then(
                                  () => setError(undefined),
                                  (e: Error) => setError(`Could not delete: ${e.message}`),
                                )
                        }
                      >
                        <Dropdown.Item
                          id="delete"
                          textValue="Delete"
                          variant="danger"
                          shouldCloseOnSelect={false}
                        >
                          <Label>Delete</Label>
                        </Dropdown.Item>
                        {sure === s.id && (
                          <Dropdown.Item id="confirm" textValue="Yes, delete it" variant="danger">
                            <Label>Yes, delete it</Label>
                          </Dropdown.Item>
                        )}
                      </Dropdown.Menu>
                    </Dropdown.Popover>
                  </Dropdown>
                </div>
              </li>
            );
          })}
        </ul>
      </Card>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </section>
  );
}

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;
