import { Header } from '@/components/Header';
import { ago } from '@/lib/time';
import { useEffect, useState } from 'react';
import { SESSION_STATUS, getSession, listComments, setSessionStatus } from '@/lib/db';
import { useLive } from '@/lib/useLive';
import { FeedbackList } from '@/features/feedback/FeedbackList';
import { SendScreen } from '@/features/linear/SendScreen';
import { Capture } from '@/features/selection/Capture';
import { SiteAccess } from '@/features/linear/SiteAccess';
import { SessionFooter } from './SessionFooter';
import { firstPage, suggestedName } from './SessionList';

export function SessionView({ id, onBack }: { id: string; onBack: () => void }) {
  const session = useLive(() => getSession(id), id);
  const items = useLive(() => listComments(id), id);
  const s = session.value;
  const [error, setError] = useState<string>();
  const [sending, setSending] = useState(false);
  // The header's right side, where the session's actions show (header.session).
  const [actions, setActions] = useState<HTMLElement | null>(null);
  // After the comments' filter, where + shows.
  const [addSlot, setAddSlot] = useState<HTMLElement | null>(null);

  // The session was deleted (here or in another window): go back to the list.
  const gone = !session.error && session.value === undefined && items.value !== undefined;
  useEffect(() => {
    if (gone) onBack();
  }, [gone, onBack]);
  // No pause (MAS-228): the session shown in the panel is the one in progress, the one that takes
  // the comments, the right-click menu and the console. Opening it makes it so.
  // Once, when it opens: a panel in another window that opens another session takes the role then,
  // and the two windows must not take it back from each other.
  useEffect(() => {
    void getSession(id)
      .then((x) => {
        if (x?.status === SESSION_STATUS.paused)
          return setSessionStatus(id, SESSION_STATUS.in_progress);
      })
      .catch((e: Error) => setError(`Could not open the session: ${e.message}`));
  }, [id]);

  if (!s)
    return session.error ? <p className="text-sm text-danger">{session.error.message}</p> : null;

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
    <div className="flex flex-1 flex-col gap-4">
      <Header
        title={
          s.name || (
            <span className="font-normal">{suggestedName(s, firstPage(items.value ?? []))}</span>
          )
        }
        subtitle={
          s.status === SESSION_STATUS.ended &&
          s.ended_at &&
          `Ended · ${sent ? 'sent ' : ''}${ago(s.ended_at)}`
        }
        onBack={onBack}
        action={<div ref={setActions} className="flex items-center gap-1" />}
      />
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      {s.status !== SESSION_STATUS.ended && (
        <SiteAccess>
          {(allowed) => (
            <Capture
              sessionId={id}
              allowed={allowed}
              paused={s.status !== SESSION_STATUS.in_progress}
              actions={actions}
              addSlot={addSlot}
            />
          )}
        </SiteAccess>
      )}
      {items.value && (
        <FeedbackList
          items={items.value}
          ended={s.status === SESSION_STATUS.ended}
          onActions={setAddSlot}
        />
      )}
      {items.value && (
        <SessionFooter session={s} items={items.value} onSend={() => setSending(true)} />
      )}
    </div>
  );
}
