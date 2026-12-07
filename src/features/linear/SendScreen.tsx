import { Button, Description, Input, Label, TextField } from '@heroui/react';
import { useEffect, useState } from 'react';
import { Header } from '@/components/Header';
import {
  defaultConfigurationId,
  endIfAllSent,
  getSession,
  renameSession,
  SETTING,
  updateConfigurationSettings,
  type CommentView,
  type SessionView,
} from '@/lib/db';
import { useBoard, useConfiguration } from '@/lib/useConfiguration';
import { titleOf, toSend } from '@/features/feedback/issue';
import { sendOrder } from '@/features/feedback/organize';
import { getTeams, type LinearError, type Team } from './api';
import { connectLinear, linearToken } from './oauth';
import { SearchSelect } from './SearchSelect';
import { ensureParent, reconcile, sendBatch, sendTrail, type BatchResult } from './submit';

type Step =
  | { name: 'preview' }
  | { name: 'sending'; done: number; total: number }
  | { name: 'disconnected' }
  | { name: 'resend'; error?: string }
  /** Seen once: leaving the screen forgets it. */
  | { name: 'result'; result?: BatchResult };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The send bar, fixed at the bottom of the Session screen (UC-37). */
export function SendBar({ items, onOpen }: { items: CommentView[]; onOpen: () => void }) {
  const connected = !!useBoard()?.connected;
  const drafts = toSend(items).length;
  const unsure = items.filter((i) => i.status === 'unconfirmed').length;
  if (!drafts && !unsure) return null;
  return (
    <div className="sticky bottom-0 -mx-4 -mb-4 border-t border-default bg-surface px-4 py-3">
      {!connected ? (
        <p className="text-sm text-muted">Connect Linear in Settings to send these comments.</p>
      ) : drafts ? (
        <Button className="w-full" onPress={onOpen}>
          Send {plural(drafts, 'comment')}
        </Button>
      ) : (
        <Button className="w-full" variant="secondary" onPress={onOpen}>
          Check {unsure} not confirmed
        </Button>
      )}
    </div>
  );
}

/** The Send screen: preview, progress, stopped, result (MAS-206). */
export function SendScreen({
  session,
  items,
  onBack,
  onDone,
}: {
  session: SessionView;
  items: CommentView[];
  onBack: () => void;
  onDone: () => void;
}) {
  // The session's own copy of the configuration, made at its start (UC-124).
  const config = useConfiguration(session.configuration_id);
  const own = useConfiguration();
  const teamId = config?.teamId;
  const batch = toSend(items).sort(sendOrder); // UC-109: the order they are created in
  const unsureIds = items.filter((i) => i.status === 'unconfirmed').map((i) => i.id);
  // Only unconfirmed ones left: the screen opens on them, to check.
  const [step, setStep] = useState<Step>(() =>
    batch.length ? { name: 'preview' } : { name: 'result' },
  );
  // The comments sent from this screen, across rounds, to list in the result.
  const [shown, setShown] = useState<string[]>(unsureIds);
  const onBoard = session.parent?.external_id ? session.parent : undefined;
  const [name, setName] = useState(onBoard ? '' : (session.name ?? ''));
  const [teams, setTeams] = useState<Team[]>([]);
  const [error, setError] = useState<string>();

  // UC-134: a session started without a team asks for one before sending.
  useEffect(() => {
    if (step.name !== 'preview' || teamId) return;
    let live = true;
    linearToken()
      .then(getTeams)
      .then((t) => live && setTeams(t))
      .catch((e: Error) => live && setError(e.message));
    return () => void (live = false);
  }, [step.name, teamId]);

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

  /** Once all is in Linear, the trail goes to the parent issue and the session ends (UC-10). */
  async function finish(token: string, parentId: string) {
    const fresh = await getSession(session.id);
    if (!fresh) return;
    await endIfAllSent(session.id, () => sendTrail(token, fresh, parentId)).catch((e: Error) =>
      setError(`The interaction trail couldn't be attached: ${e.message}`),
    );
  }

  async function send() {
    if (!teamId) return;
    setError(undefined);
    setStep({ name: 'sending', done: 0, total: batch.length });
    setShown((ids) => [...new Set([...ids, ...batch.map((c) => c.id)])]);
    let token: string;
    try {
      token = await linearToken();
    } catch {
      return setStep({ name: 'disconnected' });
    }
    try {
      if (!onBoard && name.trim() !== session.name) await renameSession(session.id, name.trim());
      const fresh = await getSession(session.id);
      if (!fresh) return onDone();
      const to = {
        teamId,
        projectId: config?.projectId,
        priority: config?.priority,
        labelIds: config?.labelIds,
        titleTemplate: config?.titleTemplate,
      };
      const parentId = await ensureParent(token, fresh, to);
      const result = await sendBatch(token, fresh, batch, { ...to, parentId }, (done, total) =>
        setStep({ name: 'sending', done, total }),
      );
      await finish(token, parentId);
      if (result.stoppedBy) setStep({ name: 'disconnected' });
      else if (result.failed) setStep({ name: 'resend', error: result.error });
      else setStep({ name: 'result', result });
    } catch (e) {
      const err = e as LinearError;
      if (err.kind === 'auth') setStep({ name: 'disconnected' });
      else setStep({ name: 'resend', error: err.message });
    }
  }

  async function reconnect() {
    try {
      await connectLinear();
      setStep({ name: 'resend' });
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const title = session.name ? `Send ${session.name}` : 'Send this review';
  const parentLine = onBoard && `${onBoard.external_id} · ${onBoard.title}`;
  const listed = (ids: string[]) => items.filter((i) => ids.includes(i.id));

  return (
    <div className="flex flex-col gap-4 text-sm">
      <Header title={title} onBack={step.name === 'sending' ? undefined : onBack} />
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}

      {step.name === 'preview' && (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          {!teamId && (
            <div className="flex flex-col gap-1">
              <p>Pick the team that gets the issues first.</p>
              <SearchSelect
                label="Team"
                placeholder="Pick a team"
                items={teams.map((t) => ({ id: t.id, name: `${t.name} (${t.key})` }))}
                onChange={(id) => void pickTeam(id)}
                isInvalid
              />
            </div>
          )}
          {parentLine ? (
            <div>
              <p className="text-muted">Goes into</p>
              <p className="font-medium">{parentLine}</p>
            </div>
          ) : (
            // UC-06: no default name; Send waits for one.
            <TextField value={name} onChange={setName} autoFocus>
              <Label>Name this review</Label>
              <Input />
              <Description>Linear shows this name above the issues.</Description>
            </TextField>
          )}
          <div>
            <p className="text-muted">{plural(batch.length, 'issue')}, in this order</p>
            <ol className="flex flex-col gap-1">
              {batch.map((i) => (
                <li key={i.id} className="truncate">
                  {i.sequence_number} · {titleOf(i, config?.titleTemplate)}
                </li>
              ))}
            </ol>
          </div>
          <Button type="submit" isDisabled={!teamId || (!parentLine && !name.trim())}>
            Send {plural(batch.length, 'issue')}
          </Button>
        </form>
      )}

      {step.name === 'sending' && (
        <p role="status">
          Sending {Math.min(step.done + 1, step.total)} of {step.total}…
        </p>
      )}

      {step.name === 'disconnected' && (
        <section className="flex flex-col gap-2">
          <p className="font-medium">Linear ended the connection.</p>
          <p className="text-muted">Your {plural(batch.length, 'unsent comment')} are kept.</p>
          <Button onPress={() => void reconnect()}>Connect again</Button>
        </section>
      )}

      {step.name === 'resend' && (
        <section className="flex flex-col gap-2">
          <p className="font-medium">
            {batch.length === 1
              ? "1 comment wasn't sent."
              : `${batch.length} comments weren't sent.`}
          </p>
          {step.error && <p className="text-muted">{step.error}</p>}
          <Button onPress={() => void send()}>
            {batch.length === 1 ? 'Send the other' : `Send the ${batch.length} others`}
          </Button>
        </section>
      )}

      {step.name === 'result' && (
        <Result
          rows={listed(shown)}
          parent={parentLine || session.parent?.title}
          result={step.result}
          titleTemplate={config?.titleTemplate}
          onDone={onDone}
          onChecked={async (token) => {
            const fresh = await getSession(session.id);
            if (fresh?.parent?.external_id) await finish(token, fresh.parent.id);
          }}
        />
      )}
    </div>
  );
}

function Result({
  rows,
  parent,
  result,
  titleTemplate,
  onDone,
  onChecked,
}: {
  rows: CommentView[];
  parent?: string;
  result?: BatchResult;
  titleTemplate?: string;
  onDone: () => void;
  onChecked: (token: string) => Promise<void>;
}) {
  const sent = rows.filter((r) => r.status === 'sent');
  return (
    <section className="flex flex-col gap-3">
      {result && (
        <div>
          <p className="font-medium">{plural(sent.length, 'issue')} created</p>
          {parent && <p className="text-muted">in {parent}</p>}
        </div>
      )}
      <ul className="flex flex-col gap-2">
        {rows.map((r) =>
          r.status === 'sent' && r.issue?.url ? (
            <li key={r.id} className="truncate">
              {/* UC-40: open the issue in Linear. */}
              <a href={r.issue.url} target="_blank" rel="noreferrer" className="underline">
                {r.issue.external_id} · {titleOf(r, titleTemplate)}
              </a>
            </li>
          ) : (
            <Unconfirmed key={r.id} row={r} titleTemplate={titleTemplate} onChecked={onChecked} />
          ),
        )}
      </ul>
      {!!result?.mediaFailed && (
        <p className="text-warning">
          {result.mediaFailed > 1
            ? `${result.mediaFailed} images couldn't be sent. Their issues were created without them.`
            : "1 image couldn't be sent. The issue was created without it."}
        </p>
      )}
      <Button variant="secondary" onPress={onDone}>
        Back to sessions
      </Button>
    </section>
  );
}

/** UC-60: an issue Linear may or may not have; checked, never resent blindly. */
function Unconfirmed({
  row,
  titleTemplate,
  onChecked,
}: {
  row: CommentView;
  titleTemplate?: string;
  onChecked: (token: string) => Promise<void>;
}) {
  const [state, setState] = useState<'idle' | 'checking' | 'unclear' | 'error'>('idle');
  const label = `${row.sequence_number} · ${titleOf(row, titleTemplate)}`;
  if (row.status === 'draft')
    return (
      <li className="flex flex-col">
        <span className="truncate">{label}</span>
        <span className="text-muted">Not on Linear. It will be sent next time.</span>
      </li>
    );
  return (
    <li className="flex flex-col gap-1">
      <span className="truncate">{label}</span>
      <span className="text-warning">Not confirmed</span>
      <span className="text-muted">
        {state === 'unclear'
          ? 'Linear still gives no clear answer. Try again later.'
          : state === 'error'
            ? 'Linear ended the connection. Connect again in Settings.'
            : "We don't know if Linear got this one."}
      </span>
      <Button
        size="sm"
        variant="secondary"
        className="self-start"
        isDisabled={state === 'checking'}
        onPress={async () => {
          setState('checking');
          try {
            const token = await linearToken();
            const found = await reconcile(token, row);
            if (found === 'created') await onChecked(token);
            setState(found === 'unclear' ? 'unclear' : 'idle');
          } catch {
            setState('error');
          }
        }}
      >
        Check on Linear
      </Button>
    </li>
  );
}
