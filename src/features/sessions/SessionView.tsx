import { i18n } from '#i18n';
import { Header } from '@/components/Header';
import { Show, Variant } from '@/components/Show';
import { ago } from '@/lib/time';
import { Button } from '@/components/ui';
import { useEffect, useState } from 'react';
import { SESSION_STATUS, getSession, listComments, listSessions, setSessionStatus } from '@/lib/db';
import { useLive } from '@/lib/useLive';
import { BUSY_ELSEWHERE, BUSY_MESSAGE, useCaptureBusy } from '@/lib/store';
import { FeedbackList } from '@/features/feedback/FeedbackList';
import { SendScreen } from '@/features/linear/SendScreen';
import { Capture } from '@/features/selection/Capture';
import { holdRecording } from '@/features/selection/useRecording';
import { SiteAccess } from './SiteAccess';
import { SessionFooter } from './SessionFooter';
import { firstPage, suggestedName } from './SessionList';

export function SessionView({ id, onBack }: { id: string; onBack: () => void }) {
  const session = useLive(() => getSession(id), id);
  const items = useLive(() => listComments(id), id);
  // A session in progress has its toolkit on the page, which draws its pins (MAS-289); with none,
  // the panel draws this session's.
  const anyInProgress = useLive(async () =>
    (await listSessions()).some((x) => x.status === SESSION_STATUS.in_progress),
  ).value;
  const s = session.value;
  const [error, setError] = useState<string>();
  // MAS-254: the comments checked in the ended session, then the ones being sent. MAS-266: all
  // unsent ones start checked, so the ones unchecked are kept (a new one comes in checked).
  const [unchecked, setUnchecked] = useState<Set<string>>(() => new Set());
  const [sending, setSending] = useState<string[]>();
  // The header's right side, where the session's actions show (header.session).
  const [actions, setActions] = useState<HTMLElement | null>(null);
  // After the comments' filter, where + shows.
  const [addSlot, setAddSlot] = useState<HTMLElement | null>(null);
  // Leaving the session in progress pauses it, which closes the comment box on the page, in any
  // window, and loses what is written there. An ended or paused one stays as it is: nothing lost.
  const marks = useCaptureBusy();
  const here = marks.here;
  const busy = marks.anywhere && s?.status === SESSION_STATUS.in_progress;
  const back = () => (busy ? setError(here ? BUSY_MESSAGE : BUSY_ELSEWHERE) : onBack());
  // The comment or recording is finished: why Back waited no longer holds.
  if (!busy && (error === BUSY_MESSAGE || error === BUSY_ELSEWHERE)) setError(undefined);

  // The session was deleted (here or in another window): go back to the list.
  const gone = !session.loading && !session.error && session.value === undefined;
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
      .catch((e: Error) => setError(i18n.t('sessions.openFailed', [e.message])));
  }, [id]);
  // MAS-253: the recording waits whenever the session isn't in progress (ended from the toolkit
  // too, where the capture tools are no longer here to hold it).
  const ended = s?.status === SESSION_STATUS.ended;
  useEffect(() => {
    if (ended) void holdRecording(id).catch(() => {});
  }, [ended, id]);

  if (!s)
    return (
      <Show when={session.error} as="p" className="text-sm text-danger">
        {(e) => e.message}
      </Show>
    );

  const change = (status: (typeof SESSION_STATUS)[keyof typeof SESSION_STATUS]) =>
    void setSessionStatus(id, status).then(
      () => setError(undefined),
      (e: Error) => setError(i18n.t('settings.saveFailed', [e.message])),
    );

  // Only unsent comments can be checked: a sent one leaves the checks.
  const drafts = new Set(items.value?.filter((c) => c.status === 'draft').map((c) => c.id));
  const checked = new Set([...drafts].filter((c) => !unchecked.has(c)));
  const toSend = [...checked];
  const setChecked = (next: Set<string>) =>
    setUnchecked(new Set([...drafts].filter((c) => !next.has(c))));

  // The session, or the screen that sends it: one fades into the other.
  return (
    <Variant
      value={sending && items.value ? 'send' : 'session'}
      className="flex flex-1 flex-col"
      views={{
        send: () =>
          sending &&
          items.value && (
            <SendScreen
              session={s}
              items={items.value}
              ids={sending}
              onBack={() => setSending(undefined)}
              // What was left unchecked stays so: the sent ones leave the drafts by themselves.
              onDone={() => setSending(undefined)}
            />
          ),
        session: () => (
          <div className="flex flex-1 flex-col gap-4">
            <Header
              title={
                s.name || (
                  <span className="font-normal">
                    {suggestedName(s, firstPage(items.value ?? []))}
                  </span>
                )
              }
              subtitle={ended && s.ended_at && i18n.t('sessions.endedAgo', [ago(s.ended_at)])}
              onBack={back}
              action={
                <Show
                  when={ended}
                  fallback={<div ref={setActions} className="flex items-center gap-1" />}
                >
                  {/* MAS-253: back in progress; another session in progress is paused. */}
                  <Button
                    size="sm"
                    variant="outline"
                    onPress={() => change(SESSION_STATUS.in_progress)}
                  >
                    {i18n.t('sessions.continue')}
                  </Button>
                </Show>
              }
            />
            <Show when={error} as="p" role="alert" className="text-sm text-danger">
              {error}
            </Show>
            <Show when={!ended} className="flex flex-col gap-4">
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
            </Show>
            <Show when={items.value} className="flex flex-1 flex-col gap-4">
              {(items) => (
                <>
                  <FeedbackList
                    items={items}
                    onActions={setAddSlot}
                    pins={
                      s.status === SESSION_STATUS.in_progress
                        ? 'toolkit'
                        : anyInProgress === false
                          ? 'draw'
                          : 'none'
                    }
                    select={ended ? { checked, onChange: setChecked } : undefined}
                  />
                  <SessionFooter
                    session={s}
                    items={items}
                    checked={toSend}
                    onReviewDone={() => change(SESSION_STATUS.ended)}
                    onSend={() => setSending(toSend)}
                  />
                </>
              )}
            </Show>
          </div>
        ),
      }}
    />
  );
}
