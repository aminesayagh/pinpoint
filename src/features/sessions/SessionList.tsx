import { i18n } from '#i18n';
import { Ellipsis, Play } from 'lucide-react';
import { Show } from '@/components/Show';
import { IconButton } from '@/components/IconButton';
import { useConfirmDelete } from '@/components/useConfirmDelete';
import { Card, Dropdown, Label, SearchField } from '@/components/ui';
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

// Kept with the review's state: the badge's tooltip uses it too.
import { suggestedName } from '@/lib/reviewState';
export { suggestedName };

export function SessionList({
  onOpen,
  onPlay,
}: {
  onOpen: (id: string) => void;
  /** A paused session continues (the popup only starts new ones). */
  onPlay: (id: string) => void;
}) {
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
  const none = words.length ? i18n.t('sessions.noMatch') : undefined;

  return (
    <div className="flex flex-col gap-6">
      <Show when={sessions.error} as="p" className="text-sm text-danger">
        {(e) => i18n.t('sessions.readFailed', [e.message])}
      </Show>
      <SearchField
        aria-label={i18n.t('sessions.search')}
        value={query}
        onChange={setQuery}
        fullWidth
      >
        <SearchField.Group>
          <SearchField.SearchIcon />
          <SearchField.Input placeholder={i18n.t('sessions.search')} />
          <SearchField.ClearButton />
        </SearchField.Group>
      </SearchField>
      {/* UC-47: one list, in two sections; the ended ones once there are some. */}
      <section className="flex flex-col gap-2">
        <h3 className="text-xs text-muted">{i18n.t('sessions.open')}</h3>
        <Group
          sessions={open}
          counts={counts}
          onOpen={onOpen}
          onPlay={onPlay}
          empty={none ?? i18n.t('sessions.noneOpen')}
        />
      </section>
      <Show when={ended.length > 0}>
        <section className="flex flex-col gap-2">
          <h3 className="text-xs text-muted">{i18n.t('sessions.ended')}</h3>
          <Group sessions={ended} counts={counts} onOpen={onOpen} empty="" />
        </section>
      </Show>
    </div>
  );
}

function Group({
  sessions,
  empty,
  counts,
  onOpen,
  onPlay,
}: {
  sessions: SessionView[];
  empty: string;
  counts?: Map<string, { total: number; sent: number; firstPage?: string }>;
  onOpen: (id: string) => void;
  onPlay?: (id: string) => void;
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
                        ? `${i18n.t('sessions.endedAgo', [ago(s.ended_at)])} · ${i18n.t('common.comments', c?.total ?? 0)}`
                        : s.status === SESSION_STATUS.paused
                          ? `${i18n.t('sessions.paused')} · ${i18n.t('common.comments', c?.total ?? 0)}`
                          : i18n.t('common.comments', c?.total ?? 0)}
                    </span>
                  </button>
                  <Show when={onPlay && s.status === SESSION_STATUS.paused}>
                    <IconButton
                      label={i18n.t('sessions.play')}
                      aria-label={i18n.t('sessions.playFor', [
                        s.name || suggestedName(s, c?.firstPage),
                      ])}
                      onPress={() => onPlay?.(s.id)}
                    >
                      <Play size={16} fill="currentColor" />
                    </IconButton>
                  </Show>
                  <Dropdown {...confirm.menu(s.id)}>
                    <IconButton
                      label={i18n.t('common.more')}
                      aria-label={i18n.t('sessions.moreFor', [
                        s.name || i18n.t('sessions.thisSession'),
                      ])}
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
                                  (e: Error) =>
                                    setError(i18n.t('common.deleteFailed', [e.message])),
                                ),
                          )
                        }
                      >
                        <Dropdown.Item
                          id="delete"
                          textValue={i18n.t('common.delete')}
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
      <Show when={error} as="p" role="alert" className="text-sm text-danger">
        {error}
      </Show>
    </section>
  );
}
