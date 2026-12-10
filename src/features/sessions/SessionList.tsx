import { Ellipsis } from 'lucide-react';
import { IconButton } from '@/components/IconButton';
import { useConfirmDelete } from '@/components/useConfirmDelete';
import { Card, Dropdown, Label, SearchField } from '@heroui/react';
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
      {/* UC-47: one list, in two sections; the ended ones once there are some. */}
      <section className="flex flex-col gap-2">
        <h3 className="text-xs text-muted">Open</h3>
        <Group sessions={open} counts={counts} onOpen={onOpen} empty={none ?? 'No open session.'} />
      </section>
      {ended.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="text-xs text-muted">Ended</h3>
          <Group sessions={ended} counts={counts} onOpen={onOpen} empty="" />
        </section>
      )}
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
  // Delete asks in the menu itself: "Are you sure?", then deletes (see useConfirmDelete).
  const confirm = useConfirmDelete();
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
                        ? `Ended ${ago(s.ended_at)} · ${plural(c?.total ?? 0, 'comment')}`
                        : plural(c?.total ?? 0, 'comment')}
                    </span>
                  </button>
                  <Dropdown {...confirm.menu(s.id)}>
                    <IconButton
                      label="More actions"
                      aria-label={`More actions for ${s.name || 'this session'}`}
                    >
                      <Ellipsis size={16} />
                    </IconButton>
                    <Dropdown.Popover>
                      <Dropdown.Menu
                        onAction={() =>
                          confirm.press(
                            s.id,
                            () =>
                              // A recording of it stops first; its video is then dropped with it.
                              void stopRecording(s.id)
                                .then(() => deleteSession(s.id))
                                .then(
                                  () => setError(undefined),
                                  (e: Error) => setError(`Could not delete: ${e.message}`),
                                ),
                          )
                        }
                      >
                        <Dropdown.Item
                          id="delete"
                          textValue="Delete"
                          variant="danger"
                          shouldCloseOnSelect={false}
                        >
                          <Label>{confirm.label(s.id)}</Label>
                        </Dropdown.Item>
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
