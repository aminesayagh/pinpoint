import { i18n } from '#i18n';
import { Button } from '@/components/ui';
import { useEffect, useRef, useState } from 'react';
import { Header } from '@/components/Header';
import { PanelScroll } from '@/components/PanelScroll';
import { Show, Variant } from '@/components/Show';
import {
  defaultConfigurationId,
  getSession,
  renameSession,
  SETTING,
  updateConfigurationSettings,
  type ConfigurationSetting,
  type CommentView,
  type SessionView,
} from '@/lib/db';
import { useConfiguration } from '@/features/board/useConfiguration';
import { readConfiguration } from './configuration';
import { stayConnected } from '@/lib/messages';
import { SENDING_PORT } from '@/lib/store';
import { titleOf, toSend } from '@/features/feedback/issue';
import { sendOrder } from '@/features/feedback/organize';
import { type LinearError, type Team } from './linear/api';
import { forgetTeam, getMembers, getTeams } from './linear/linearCache';
import { connectLinear, linearToken } from './linear/oauth';
import { linearClient } from './linear/client';
import { SearchSelect } from './SearchSelect';
import { firstPage, suggestedName } from '@/features/sessions/SessionList';
import { stopRecording } from '@/features/selection/useRecording';
import { ensureParent, finishSession, reconcile, sendBatch, type BatchResult } from './submit';
import { useHold } from '@/lib/panelHold';

type Step =
  /** Waiting for the session's settings, to know its team. */
  | { name: 'start' }
  /** UC-134: no team yet: picked first, then sent. */
  | { name: 'team' }
  | { name: 'sending'; done: number; total: number }
  | { name: 'disconnected' }
  | { name: 'resend'; error?: string }
  /** Seen once: leaving the screen forgets it. */
  | { name: 'result'; result?: BatchResult };

/**
 * Sending the comments checked in the ended session (MAS-206, MAS-254): no preview, they go at
 * once; the team is asked first when none is set. Then progress, stopped, result.
 */
export function SendScreen({
  session,
  items,
  ids,
  onBack,
  onDone,
}: {
  session: SessionView;
  items: CommentView[];
  /** The comments checked. */
  ids: string[];
  onBack: () => void;
  onDone: () => void;
}) {
  // The session's own copy of the configuration, made at its start (UC-124).
  const config = useConfiguration(session.configuration_id);
  const own = useConfiguration();
  const teamId = config?.teamId;
  // UC-109: the order they are created in. Only unsent ones, the checked ones among them.
  const batch = toSend(items)
    .filter((c) => ids.includes(c.id))
    .sort(sendOrder);
  const unsureIds = items.filter((i) => i.status === 'unconfirmed').map((i) => i.id);
  // Only unconfirmed ones left: the screen opens on them, to check.
  const [step, setStep] = useState<Step>(() =>
    batch.length ? { name: 'start' } : { name: 'result' },
  );
  // A sending keeps the panel open when a comment box opens on the page (MAS-263).
  useHold(step.name === 'sending');
  // The comments sent from this screen, across rounds, to list in the result.
  const [shown, setShown] = useState<string[]>(unsureIds);
  const onBoard = session.parent?.external_id ? session.parent : undefined;
  // No name yet: the suggestion becomes its name (MAS-228); the footer's field changes it.
  const name = session.name || suggestedName(session, firstPage(items), true);
  const [teams, setTeams] = useState<Team[]>([]);
  const [error, setError] = useState<string>();

  // Once the settings are read: sent at once, or the team asked first.
  const loaded = config !== undefined;
  const askTeam = step.name === 'team' || (step.name === 'start' && loaded && !teamId);

  // UC-134: a session started without a team asks for one before sending.
  useEffect(() => {
    if (!askTeam || teamId) return;
    let live = true;
    linearToken()
      .then(getTeams)
      .then((t) => live && setTeams(t))
      .catch((e: Error) => live && setError(e.message));
    return () => void (live = false);
  }, [askTeam, teamId]);

  async function pickTeam(id: string) {
    setStep({ name: 'team' }); // picked here: Send sends, not the team's arrival
    try {
      const team = { type: SETTING.issue_value, field: 'team', value: id };
      // Replaces the team picked before, in the same step: one team, never two.
      const withTeam = (rows: ConfigurationSetting[]) => [
        ...rows.filter((r) => !(r.type === SETTING.issue_value && r.field === 'team')),
        team,
      ];
      await updateConfigurationSettings(session.configuration_id, withTeam);
      // Also the reviewer's own team, if they have none yet: asked once.
      if (!own?.teamId) await updateConfigurationSettings(await defaultConfigurationId(), withTeam);
    } catch (e) {
      setError(i18n.t('send.teamFailed', [(e as Error).message]));
    }
  }

  /**
   * Once all is in Linear, a recording still running stops, the trail and the videos go to the
   * parent issue (UC-51). Not yet all sent: nothing stops.
   */
  const finish = (token: string) =>
    finishSession(linearClient(token), session.id, () => stopRecording(session.id)).catch(
      (e: Error) => setError(e.message),
    );

  async function send() {
    if (!teamId) return;
    setError(undefined);
    setStep({ name: 'sending', done: 0, total: batch.length });
    setShown((ids) => [...new Set([...ids, ...batch.map((c) => c.id)])]);
    try {
      const token = await linearToken();
      if (!onBoard && name !== session.name) await renameSession(session.id, name);
      const fresh = await getSession(session.id);
      if (!fresh) return onDone();
      const to = {
        ...readConfiguration(config?.rows),
        teamId,
        // Without them, "@username" stays plain text: not worth stopping the send for.
        members: await getMembers(token, teamId).catch(() => []),
      };
      const board = linearClient(token);
      const parentId = await ensureParent(board, fresh, to);
      // Open while it runs: if this panel closes mid-upload, the background releases the claim.
      const close = stayConnected(SENDING_PORT);
      const result = await sendBatch(board, fresh, batch, { ...to, parentId }, (done, total) =>
        setStep({ name: 'sending', done, total }),
      ).finally(close);
      await finish(token);
      if (result.stoppedBy) setStep({ name: 'disconnected' });
      else if (result.failed) {
        // Linear may have refused a value it no longer has: its lists are asked again next time.
        void forgetTeam(teamId).catch(() => {});
        setStep({ name: 'resend', error: result.error });
      } else setStep({ name: 'result', result });
    } catch (e) {
      // Only a refused connection asks to connect again; anything else can be sent again.
      const err = e as LinearError;
      if (err.kind === 'auth') setStep({ name: 'disconnected' });
      else setStep({ name: 'resend', error: err.message });
    }
  }

  // Sent at once once the team is known; without one, the team is asked first (askTeam).
  // Once only, even if the effect runs twice (React's strict mode); after this render.
  const started = useRef(false);
  useEffect(() => {
    if (step.name !== 'start' || !teamId || started.current) return;
    started.current = true;
    void Promise.resolve().then(send);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the team is known
  }, [teamId, step.name]);

  async function reconnect() {
    try {
      await connectLinear();
      setStep({ name: 'resend' });
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const title = session.name ? i18n.t('send.titleNamed', [session.name]) : i18n.t('send.title');
  const parentLine = onBoard && `${onBoard.external_id} · ${onBoard.title}`;
  const listed = (ids: string[]) => items.filter((i) => ids.includes(i.id));
  const stopped = step.name === 'disconnected' || step.name === 'resend';

  return (
    <div className="flex min-h-0 flex-1 flex-col text-sm">
      <Header title={title} onBack={step.name === 'sending' ? undefined : onBack} />
      <PanelScroll>
        <div className="flex flex-col gap-4">
          <Show when={error} as="p" role="alert" className="text-danger">
            {error}
          </Show>

          <Show when={askTeam}>
            <form
              className="flex flex-col gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                void send();
              }}
            >
              <div className="flex flex-col gap-1">
                <p>{i18n.t('send.pickTeamFirst')}</p>
                <SearchSelect
                  label={i18n.t('settings.team')}
                  placeholder={i18n.t('settings.pickTeam')}
                  items={teams.map((t) => ({ id: t.id, name: `${t.name} (${t.key})` }))}
                  selected={teamId}
                  onChange={(id) => void pickTeam(id)}
                  isInvalid={!teamId}
                />
              </div>
              <Button type="submit" isDisabled={!teamId}>
                {i18n.t('send.sendIssues', batch.length)}
              </Button>
            </form>
          </Show>

          {/* One step at a time: each fades into the next. */}
          <Variant
            value={step.name}
            views={{
              sending: () =>
                step.name === 'sending' && (
                  <p role="status">
                    {i18n.t('send.progress', [Math.min(step.done + 1, step.total), step.total])}
                  </p>
                ),
              disconnected: () => (
                <section className="flex flex-col gap-2">
                  <p className="font-medium">{i18n.t('send.ended')}</p>
                  <p className="text-muted">{i18n.t('send.kept', batch.length)}</p>
                  <Button onPress={() => void reconnect()}>{i18n.t('send.connectAgain')}</Button>
                </section>
              ),
              resend: () =>
                step.name === 'resend' &&
                batch.length > 0 && (
                  <section className="flex flex-col gap-2">
                    <p className="font-medium">{i18n.t('send.notSent', batch.length)}</p>
                    <Show when={step.error} as="p" className="text-muted">
                      {step.error}
                    </Show>
                    <Button onPress={() => void send()}>
                      {i18n.t('send.sendOthers', batch.length)}
                    </Button>
                  </section>
                ),
              result: () =>
                step.name === 'result' && (
                  <Result
                    rows={listed(shown)}
                    parent={parentLine || session.parent?.title}
                    result={step.result}
                    titleTemplate={config?.titleTemplate}
                    onDone={onDone}
                    onChecked={finish}
                  />
                ),
            }}
          />

          {/* The not confirmed ones are named here too, not only once the others are sent. */}
          <Show when={stopped && unsureIds.length > 0}>
            <ul className="flex flex-col gap-2">
              {listed(unsureIds).map((r) => (
                <Unconfirmed
                  key={r.id}
                  row={r}
                  titleTemplate={config?.titleTemplate}
                  onChecked={finish}
                />
              ))}
            </ul>
          </Show>
        </div>
      </PanelScroll>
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
  onChecked: (token: string) => Promise<unknown>;
}) {
  const sent = rows.filter((r) => r.status === 'sent');
  return (
    <section className="flex flex-col gap-3">
      <Show when={result}>
        <p className="font-medium">
          {sent.length ? i18n.t('send.created', sent.length) : i18n.t('send.noClearAnswer')}
        </p>
        <Show when={parent && sent.length > 0} as="p" className="text-muted">
          {i18n.t('send.inParent', [parent ?? ''])}
        </Show>
      </Show>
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
      <Show when={result?.mediaFailed} as="p" className="text-danger">
        {(failed) => i18n.t('send.mediaFailed', failed)}
      </Show>
      <Button variant="secondary" onPress={onDone}>
        {i18n.t('send.back')}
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
  onChecked: (token: string) => Promise<unknown>;
}) {
  const [state, setState] = useState<'idle' | 'checking' | 'unclear' | 'error'>('idle');
  const [failure, setFailure] = useState<string>();
  const label = `${row.sequence_number} · ${titleOf(row, titleTemplate)}`;
  if (row.status === 'draft')
    return (
      <li className="flex flex-col">
        <span className="truncate">{label}</span>
        <span className="text-muted">{i18n.t('send.draftLeft')}</span>
      </li>
    );
  return (
    <li className="flex flex-col gap-1">
      <span className="truncate">{label}</span>
      <span className="text-muted">{i18n.t('send.unconfirmed')}</span>
      <span className="text-muted">
        {state === 'unclear'
          ? i18n.t('send.stillUnclear')
          : state === 'error'
            ? failure
            : i18n.t('send.unknown')}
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
            const found = await reconcile(linearClient(token), row);
            if (found === 'created') await onChecked(token);
            setState(found === 'unclear' ? 'unclear' : 'idle');
          } catch (e) {
            setFailure(
              (e as LinearError).kind === 'auth'
                ? i18n.t('send.endedSettings')
                : (e as Error).message,
            );
            setState('error');
          }
        }}
      >
        {i18n.t('send.check')}
      </Button>
    </li>
  );
}
