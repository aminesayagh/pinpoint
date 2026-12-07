import { Pause, Play } from 'lucide-react';
import { Button } from '@heroui/react';
import { Header } from '@/components/Header';
import { ago } from '@/lib/time';
import { useEffect, useState } from 'react';
import { SESSION_STATUS, getSession, listComments, setSessionStatus } from '@/lib/db';
import { useLive } from '@/lib/useLive';
import { useConfiguration } from '@/lib/useConfiguration';
import { FeedbackList } from '@/features/feedback/FeedbackList';
import { SendBar, SendScreen } from '@/features/linear/SendScreen';
import { Capture } from '@/features/selection/Capture';
import { SiteAccess } from '@/features/linear/SiteAccess';
import { sessionName, STATUS_LABEL } from './SessionList';
import { useSwitch } from './Switch';

export function SessionView({ id, onBack }: { id: string; onBack: () => void }) {
  const session = useLive(() => getSession(id), id);
  const items = useLive(() => listComments(id), id);
  const s = session.value;
  const config = useConfiguration(s?.configuration_id);
  const [error, setError] = useState<string>();
  const { ask, dialog } = useSwitch(id);
  const [sending, setSending] = useState(false);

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

  const sent = items.value?.some((i) => i.status === 'sent');

  if (sending && items.value)
    return (
      <SendScreen
        session={s}
        items={items.value}
        onBack={() => setSending(false)}
        onDone={onBack}
      />
    );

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
      {dialog}
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      {s.status !== SESSION_STATUS.ended && (
        <SiteAccess>
          {(allowed) => (
            // Mounted while paused too: a selection or a comment box open on the page keeps
            // working. New ones wait for Resume, in the header.
            <Capture
              sessionId={id}
              allowed={allowed}
              paused={s.status !== SESSION_STATUS.in_progress}
            />
          )}
        </SiteAccess>
      )}
      {items.value && <FeedbackList items={items.value} titleTemplate={config?.titleTemplate} />}
      {items.value && <SendBar session={s} items={items.value} onOpen={() => setSending(true)} />}
    </div>
  );
}
