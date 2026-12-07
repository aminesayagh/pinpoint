import { Pause, Play } from 'lucide-react';
import { Button, Input, Label, TextField } from '@heroui/react';
import { Header } from '@/components/Header';
import { ago } from '@/lib/time';
import { useEffect, useState } from 'react';
import {
  SESSION_STATUS,
  deleteSession,
  getSession,
  listComments,
  renameSession,
  setSessionStatus,
  type SessionStatus,
} from '@/lib/db';
import { useLive } from '@/lib/useLive';
import { useConfiguration } from '@/lib/useConfiguration';
import { useDestination } from '@/features/linear/useDestination';
import { FeedbackList } from '@/features/feedback/FeedbackList';
import { SendToLinear } from '@/features/linear/SendToLinear';
import { Capture } from '@/features/selection/Capture';
import { SiteAccess } from '@/features/linear/SiteAccess';
import { sessionName, STATUS_LABEL } from './SessionList';
import { useSwitch } from './Switch';

const STATUS_HELP: Record<SessionStatus, string> = {
  [SESSION_STATUS.in_progress]:
    'Review mode is on. Browse normally; comments you add are saved to this session.',
  [SESSION_STATUS.paused]: 'Review mode is paused. Nothing is captured until you resume.',
  [SESSION_STATUS.ended]: 'This session is ended. Its comments and Linear links stay here.',
};

export function SessionView({ id, onBack }: { id: string; onBack: () => void }) {
  const session = useLive(() => getSession(id), id);
  const items = useLive(() => listComments(id), id);
  const s = session.value;
  const config = useConfiguration(s?.configuration_id);
  const destination = useDestination(config?.teamId, config?.projectId);
  const [error, setError] = useState<string>();
  const [name, setName] = useState<string>();
  const { ask, dialog } = useSwitch(id);

  // The session was deleted (here or in another window): go back to the list.
  const gone = !session.error && session.value === undefined && items.value !== undefined;
  useEffect(() => {
    if (gone) onBack();
  }, [gone, onBack]);
  if (!s)
    return session.error ? <p className="text-sm text-danger">{session.error.message}</p> : null;

  const run = (action: () => Promise<unknown>) => () =>
    void action().then(
      () => setError(undefined),
      (e: Error) => setError(`Could not save: ${e.message}`),
    );

  const unsent = items.value?.filter((i) => i.status !== 'sent').length ?? 0;
  const sent = items.value?.some((i) => i.status === 'sent');
  const remove = run(async () => {
    const what = unsent
      ? `${unsent} comment${unsent > 1 ? 's' : ''} not sent to Linear will be lost.`
      : 'All its comments were sent to Linear.';
    if (!confirm(`Delete "${sessionName(s)}"? ${what} Issues already in Linear are not affected.`))
      return;
    await deleteSession(id);
    onBack();
  });

  return (
    <div className="flex flex-col gap-4">
      <Header
        title={sessionName(s)}
        subtitle={
          s.status === SESSION_STATUS.ended && s.ended_at
            ? `Ended · ${sent ? 'sent ' : ''}${ago(s.ended_at)}`
            : STATUS_LABEL[s.status]
        }
        onBack={onBack}
        action={
          s.status === SESSION_STATUS.in_progress ? (
            <Button
              isIconOnly
              size="sm"
              variant="ghost"
              aria-label="Pause the session"
              onPress={run(() => setSessionStatus(id, SESSION_STATUS.paused))}
            >
              <Pause size={16} />
            </Button>
          ) : (
            s.status === SESSION_STATUS.paused && (
              <Button
                isIconOnly
                size="sm"
                variant="ghost"
                aria-label="Resume the session"
                onPress={() =>
                  ask(
                    run(() => setSessionStatus(id, SESSION_STATUS.in_progress)),
                    'Pause and resume',
                  )
                }
              >
                <Play size={16} />
              </Button>
            )
          )
        }
      />
      <TextField
        value={name ?? s.name ?? ''}
        onChange={setName}
        onBlur={run(async () => name !== undefined && (await renameSession(id, name.trim())))}
      >
        <Label>Session name</Label>
        <Input placeholder={sessionName(s)} />
      </TextField>
      <div className="flex flex-col gap-1 text-sm">
        <p>Issues go to {destination}.</p>
        <p className="text-muted">{STATUS_HELP[s.status]}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {s.status !== SESSION_STATUS.ended ? (
          <Button
            size="sm"
            variant="secondary"
            onPress={run(() => setSessionStatus(id, SESSION_STATUS.ended))}
          >
            End session
          </Button>
        ) : (
          <Button
            size="sm"
            onPress={() =>
              ask(
                run(() => setSessionStatus(id, SESSION_STATUS.in_progress)),
                'Pause and reopen',
              )
            }
          >
            Reopen
          </Button>
        )}
        <Button size="sm" variant="danger-soft" onPress={remove}>
          Delete session
        </Button>
      </div>
      {dialog}
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      {s.status === SESSION_STATUS.in_progress && (
        <SiteAccess>{(allowed) => <Capture sessionId={id} allowed={allowed} />}</SiteAccess>
      )}
      {items.value && <SendToLinear session={s} items={items.value} />}
      {items.value && <FeedbackList items={items.value} titleTemplate={config?.titleTemplate} />}
    </div>
  );
}
