import { Button } from '@heroui/react';
import { useEffect, useState } from 'react';
import {
  defaultConfigurationId,
  deleteInteractions,
  endIfAllSent,
  SETTING,
  updateConfigurationSettings,
  type CommentView,
  type SessionView,
} from '@/lib/db';
import { useBoard, useConfiguration } from '@/lib/useConfiguration';
import { titleOf, toSend } from '@/features/feedback/issue';
import { sendOrder } from '@/features/feedback/organize';
import { getTeamOptions, getTeams, PRIORITIES, type Team } from './api';
import { linearToken } from './oauth';
import { SearchSelect } from './SearchSelect';
import { reconcile, sendBatch, sendTrail, type BatchResult } from './submit';
import { useDestination } from './useDestination';

type Step =
  | { name: 'idle'; result?: BatchResult; checked?: string }
  | { name: 'checking' }
  | { name: 'preview' }
  | { name: 'sending'; done: number; total: number };

/** One explicit action: preview what will be created, then create the issues. */
export function SendToLinear({ session, items }: { session: SessionView; items: CommentView[] }) {
  const connected = !!useBoard()?.connected;
  // The session's own copy of the configuration, made at its start (UC-124).
  const config = useConfiguration(session.configuration_id);
  const own = useConfiguration();
  const destination = useDestination(config?.teamId, config?.projectId);
  const [step, setStep] = useState<Step>({ name: 'idle' });
  const [priority, setPriority] = useState<number>();
  const [labels, setLabels] = useState<string[]>([]);
  const [error, setError] = useState<string>();
  const [teams, setTeams] = useState<Team[]>([]);
  const teamId = config?.teamId;

  // UC-109: the order the issues are created in, shown as is in the preview.
  const batch = toSend(items).sort(sendOrder);
  const labelIds = config?.labelIds ?? [];
  const chosenPriority = priority ?? config?.priority ?? 0;

  useEffect(() => {
    if (step.name !== 'preview' || !connected || !teamId || !labelIds.length) return;
    let live = true;
    linearToken()
      .then((t) => getTeamOptions(t, teamId))
      .then(
        (o) =>
          live && setLabels(o.labels.filter((l) => labelIds.includes(l.id)).map((l) => l.name)),
      )
      .catch(() => {});
    return () => void (live = false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- label ids are read when the preview opens
  }, [step.name, connected, teamId]);

  // UC-134: a session started without a team asks for one before sending.
  useEffect(() => {
    if (step.name !== 'preview' || !connected || teamId) return;
    let live = true;
    linearToken()
      .then(getTeams)
      .then((t) => live && setTeams(t))
      .catch((e: Error) => live && setError(e.message));
    return () => void (live = false);
  }, [step.name, connected, teamId]);

  async function pickTeam(id: string) {
    try {
      const team = { type: SETTING.issue_value, field: 'team', value: id };
      await updateConfigurationSettings(session.configuration_id, (rows) => [...rows, team]);
      // Also the reviewer's own team, if they have none yet: asked once.
      if (!own?.teamId)
        await updateConfigurationSettings(await defaultConfigurationId(), (rows) => [
          ...rows,
          team,
        ]);
    } catch (e) {
      setError(`Could not save the team: ${(e as Error).message}`);
    }
  }

  /** Once all is in Linear, the session ends and its trail goes to the parent issue (UC-108). */
  async function finish(token: string) {
    const parent = session.parent?.external_id ? session.parent.id : undefined;
    await endIfAllSent(session.id, async () => {
      // ponytail: no parent issue on the board, nowhere to attach it: forgotten (MAS-206 adds one).
      if (!parent) return deleteInteractions(session.id);
      // A failure keeps the session open: the next "Check in Linear" or send tries again.
      await sendTrail(token, session, parent).catch((e: Error) => {
        throw new Error(`The interaction trail couldn't be attached: ${e.message}`);
      });
    }).catch((e: Error) => setError(e.message));
  }

  async function send() {
    if (!connected || !teamId) return;
    setError(undefined);
    setStep({ name: 'sending', done: 0, total: batch.length });
    try {
      const token = await linearToken();
      const result = await sendBatch(
        token,
        session,
        batch,
        {
          teamId,
          projectId: config?.projectId,
          priority: chosenPriority,
          labelIds,
          titleTemplate: config?.titleTemplate,
          // Picked at the start: the comments become its sub-issues (UC-93).
          parentId: session.parent?.external_id ? session.parent.id : undefined,
        },
        (done, total) => setStep({ name: 'sending', done, total }),
      );
      setStep({ name: 'idle', result });
      await finish(token);
    } catch (e) {
      setError(`Sending stopped: ${(e as Error).message}`);
      setStep({ name: 'idle' });
    }
  }

  // Comments whose issue may or may not exist: asked about, never resent blindly.
  const unsure = items.filter((i) => i.status === 'unconfirmed');
  async function check() {
    if (!connected) return;
    setStep({ name: 'checking' }); // first, so a second press can't start a second check
    let token: string;
    try {
      token = await linearToken();
    } catch (e) {
      setError((e as Error).message); // e.g. "Linear ended the connection…": not "still unclear"
      setStep({ name: 'idle' });
      return;
    }
    const found = { created: 0, missing: 0, unclear: 0 };
    for (const item of unsure) found[await reconcile(token, item)]++;
    await finish(token).catch(() => {});
    setStep({
      name: 'idle',
      checked: [
        found.created && `${found.created} found in Linear.`,
        found.missing && `${found.missing} not in Linear, ready to send again.`,
        found.unclear && `${found.unclear} still not confirmed.`,
      ]
        .filter(Boolean)
        .join(' '),
    });
  }

  if (step.name === 'checking') {
    return (
      <p role="status" className="text-sm">
        Checking Linear…
      </p>
    );
  }

  if (step.name === 'sending') {
    return (
      <p role="status" className="text-sm">
        Creating issue {Math.min(step.done + 1, step.total)} of {step.total}…
      </p>
    );
  }

  if (step.name === 'preview') {
    return (
      <section className="flex flex-col gap-3 rounded-lg border border-default p-3 text-sm">
        <h2 className="font-semibold">
          {batch.length} issue{batch.length > 1 ? 's' : ''} for {destination}
        </h2>
        {!teamId && (
          <div className="flex flex-col gap-1">
            <SearchSelect
              label="Team"
              placeholder="Pick a team"
              items={teams.map((t) => ({ id: t.id, name: `${t.name} (${t.key})` }))}
              onChange={(id) => void pickTeam(id)}
              isInvalid
            />
            <p className="text-danger">Pick a team before sending.</p>
          </div>
        )}
        {error && (
          <p role="alert" className="text-danger">
            {error}
          </p>
        )}
        <ol className="flex list-decimal flex-col gap-1 pl-5">
          {batch.map((i) => (
            <li key={i.id}>{titleOf(i, config?.titleTemplate)}</li>
          ))}
        </ol>
        <label className="flex items-center gap-2">
          Priority
          <select
            className="rounded-lg border border-default bg-surface px-2 py-1"
            value={chosenPriority}
            onChange={(e) => setPriority(Number(e.target.value))}
          >
            {PRIORITIES.map((p) => (
              <option key={p.value} value={p.value}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        {labels.length > 0 && <p>Labels: {labels.join(', ')}</p>}
        <div className="flex gap-2">
          <Button size="sm" isDisabled={!teamId} onPress={() => void send()}>
            Create {batch.length} issue{batch.length > 1 ? 's' : ''}
          </Button>
          <Button size="sm" variant="secondary" onPress={() => setStep({ name: 'idle' })}>
            Cancel
          </Button>
        </div>
      </section>
    );
  }

  const r = step.result;
  return (
    <section className="flex flex-col gap-2 text-sm">
      {batch.length > 0 &&
        (connected ? (
          <Button
            className="self-start"
            variant="secondary"
            onPress={() => setStep({ name: 'preview' })}
          >
            Send {batch.length} to Linear
          </Button>
        ) : (
          <p className="text-muted">Connect Linear in Settings to send these comments.</p>
        ))}
      {unsure.length > 0 && connected && (
        <div className="flex items-center gap-2 text-warning">
          <span>{unsure.length} not confirmed: the issue may exist.</span>
          <Button size="sm" variant="secondary" onPress={() => void check()}>
            Check in Linear
          </Button>
        </div>
      )}
      {step.checked && <p role="status">{step.checked}</p>}
      {r && (
        <p
          role="status"
          className={r.failed || r.unknown || r.mediaFailed ? 'text-warning' : 'text-success'}
        >
          {[
            r.created && `${r.created} issue${r.created > 1 ? 's' : ''} created.`,
            r.failed && `${r.failed} not sent${r.error ? `: ${r.error}` : '.'}`,
            r.unknown && `${r.unknown} not confirmed.`,
            r.mediaFailed &&
              (r.mediaFailed > 1
                ? `${r.mediaFailed} images couldn't be sent. Their issues were created without them.`
                : "1 image couldn't be sent. The issue was created without it."),
            r.stoppedBy,
          ]
            .filter(Boolean)
            .join(' ')}
        </p>
      )}
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
    </section>
  );
}
