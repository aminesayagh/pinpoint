import { Ellipsis, Settings } from 'lucide-react';
import { Button, ButtonGroup, Dropdown, Label, Tabs, Tooltip } from '@heroui/react';
import { useEffect, useState } from 'react';
import { environment } from '@/lib/environment';
import {
  commentCounts,
  createSession,
  deleteSession,
  listSessions,
  SESSION_STATUS,
  SETTING,
  type SessionView,
  type SessionStatus,
} from '@/lib/db';
import { useBoard, useConfiguration } from '@/lib/useConfiguration';
import { useLive } from '@/lib/useLive';
import { stopRecording } from '@/features/selection/useRecording';
import { useDestination } from '@/features/linear/useDestination';
import { ago } from '@/lib/time';
import { getIssues, issueFilter, type BoardIssue } from '@/features/linear/api';
import { linearToken } from '@/features/linear/oauth';
import { SearchSelect } from '@/features/linear/SearchSelect';
import { useSwitch } from './Switch';

export const STATUS_LABEL: Record<SessionStatus, string> = {
  [SESSION_STATUS.in_progress]: 'In progress',
  [SESSION_STATUS.paused]: 'Paused',
  [SESSION_STATUS.ended]: 'Ended',
};

export function sessionName(s: SessionView) {
  return s.name || `Review of ${new Date(s.created_at).toLocaleString()}`;
}

export function SessionList({
  onOpen,
  onSettings,
}: {
  onOpen: (id: string) => void;
  onSettings: () => void;
}) {
  const sessions = useLive(listSessions);
  const counts = useLive(commentCounts).value;
  const open = sessions.value?.filter((s) => s.status !== SESSION_STATUS.ended) ?? [];
  const ended = sessions.value?.filter((s) => s.status === SESSION_STATUS.ended) ?? [];

  return (
    <div className="flex flex-col gap-6">
      <NewSession onCreated={onOpen} onSettings={onSettings} />
      {sessions.error && (
        <p className="text-sm text-danger">
          Could not read saved sessions: {sessions.error.message}
        </p>
      )}
      {sessions.value?.length === 0 && (
        <p className="text-sm text-muted">No session yet. Start one to review a site.</p>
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
  counts?: Map<string, { total: number; sent: number }>;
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
                  <span className="text-sm font-medium">{sessionName(s)}</span>
                  <span className="text-xs text-muted">
                    {s.status === SESSION_STATUS.ended && s.ended_at
                      ? `Ended · sent ${ago(s.ended_at)}`
                      : `${STATUS_LABEL[s.status]} · ${c?.total ?? 0} comments${c?.sent ? ` · ${c.sent} sent to Linear` : ''}`}
                  </span>
                </button>
                <Dropdown>
                  <Button
                    isIconOnly
                    size="sm"
                    variant="ghost"
                    aria-label={`More actions for ${sessionName(s)}`}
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

function NewSession({
  onCreated,
  onSettings,
}: {
  onCreated: (id: string) => void;
  onSettings: () => void;
}) {
  const board = useBoard();
  const config = useConfiguration();
  const [issueId, setIssueId] = useState('');
  // Kept with the filter they were listed for: after a change, the old list is never offered.
  const [listed, setListed] = useState<{ key: string; issues: BoardIssue[] }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const destination = useDestination(config?.teamId, config?.projectId);
  const { ask, dialog } = useSwitch();
  const connected = !!board?.connected;
  const filterKey = JSON.stringify(config && [config.teamId, config.rows]);

  // UC-68: the board's issues that match the filter.
  useEffect(() => {
    if (!connected || !config) return;
    let live = true;
    const filter = issueFilter(
      config.teamId,
      config.rows.filter((r) => r.type === SETTING.issue_filter),
    );
    linearToken()
      .then((t) => getIssues(t, filter))
      .then(
        (list) => live && setListed({ key: filterKey, issues: list }),
        (e: Error) => live && setError(`Could not list the issues: ${e.message}`),
      );
    return () => void (live = false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the filter is in filterKey
  }, [connected, filterKey]);

  if (!board) return null;
  if (!connected) {
    return (
      <section className="flex flex-col items-start gap-2">
        <p className="text-sm">Connect Linear before starting a review.</p>
        <Button size="sm" onPress={onSettings}>
          Open settings
        </Button>
      </section>
    );
  }

  const issues = listed && listed.key === filterKey ? listed.issues : undefined;
  const picked = issues?.find((i) => i.id === issueId);
  async function start() {
    if (busy) return; // one session per click
    setBusy(true);
    try {
      const s = await createSession({
        parent: picked && {
          id: picked.id,
          external_id: picked.identifier,
          title: picked.title,
          url: picked.url,
        },
        metadata: environment(),
      });
      onCreated(s.id);
    } catch (e) {
      setError(`Could not save the session: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        ask(() => void start(), 'Pause and start');
      }}
    >
      <SearchSelect
        label="Issue"
        placeholder="No issue"
        items={[
          { id: '', name: 'No issue' },
          ...(issues ?? []).map((i) => ({ id: i.id, name: `${i.identifier} · ${i.title}` })),
        ]}
        selected={issueId}
        onChange={setIssueId}
      />
      {dialog}
      {error && <p className="text-sm text-danger">{error}</p>}
      <ButtonGroup className="self-start">
        <Button type="submit" isDisabled={busy}>
          {picked ? `Start reviewing ${picked.identifier}` : 'Start review'}
        </Button>
        <Tooltip delay={300}>
          <Button
            isIconOnly
            aria-label={`Change destination (now ${destination})`}
            onPress={onSettings}
          >
            <ButtonGroup.Separator />
            <Settings size={16} />
          </Button>
          <Tooltip.Content>Change destination · now {destination}</Tooltip.Content>
        </Tooltip>
      </ButtonGroup>
    </form>
  );
}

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
        Delete {sessionName(session)}?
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
