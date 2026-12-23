import { i18n } from '#i18n';
import { Header } from '@/components/Header';
import { Show, Variant } from '@/components/Show';
import { ago } from '@/lib/time';
import { Button } from '@/components/ui';
import { useEffect, useState } from 'react';
import {
  SESSION_STATUS,
  endIfAllSent,
  getSession,
  listComments,
  listDrafts,
  listSessions,
  setSessionStatus,
} from '@/lib/db';
import { useLive } from '@/lib/useLive';
import {
  BUSY_ELSEWHERE,
  BUSY_MESSAGE,
  panelTabs,
  useCaptureBusy,
  useStored,
  type PanelTab,
} from '@/lib/store';
import { Tab, TabList, TabPanel, Tabs } from 'react-aria-components';
import { Chat } from '@/features/chat/Chat';
import { FeedbackList } from '@/features/feedback/FeedbackList';
import { SendScreen } from '@/features/board/SendScreen';
import { Capture } from '@/features/selection/Capture';
import { holdRecording } from '@/features/selection/useRecording';
import { SiteAccess } from './SiteAccess';
import { SessionFooter } from './SessionFooter';
import { firstPage, suggestedName } from './SessionList';

// The chosen tab is underlined, the other muted (board: Comments | Chat).
const tab =
  '-mb-px cursor-default border-b-2 border-transparent pb-2 text-sm text-muted outline-none data-[focus-visible]:ring-2 data-[selected]:border-foreground data-[selected]:text-foreground';

export function SessionView({ id, onBack }: { id: string; onBack: () => void }) {
  const session = useLive(() => getSession(id), id);
  const items = useLive(() => listComments(id), id);
  const aiDrafts = useLive(() => listDrafts(id), id).value;
  // A session in progress has its toolkit on the page, which draws its pins (MAS-289); with none,
  // the panel draws this session's.
  const anyInProgress = useLive(async () =>
    (await listSessions()).some((x) => x.status === SESSION_STATUS.in_progress),
  ).value;
  const s = session.value;
  const tabs = useStored(panelTabs);
  const [error, setError] = useState<string>();
  // MAS-254: the comments checked in the ended session, then the ones being sent. MAS-266: all
  // unsent ones start checked, so the ones unchecked are kept (a new one comes in checked).
  const [unchecked, setUnchecked] = useState<Set<string>>(() => new Set());
  const [sending, setSending] = useState<string[]>();
  // The header's right side, where the session's actions show (header.session).
  const [actions, setActions] = useState<HTMLElement | null>(null);
  // After the comments' filter, where + shows.
  const [addSlot, setAddSlot] = useState<HTMLElement | null>(null);
  // Back changes no status, but leaving this screen drops the capture it holds: a comment box
  // opened from here would lose what is written in it. So Back waits while a comment is open on a
  // session in progress; a paused or ended one takes no comments, so nothing can be lost.
  const marks = useCaptureBusy();
  const here = marks.here;
  const busy = marks.anywhere && s?.status === SESSION_STATUS.in_progress;
  const back = () => (busy ? setError(here ? BUSY_MESSAGE : BUSY_ELSEWHERE) : onBack());
  // The comment or recording is finished: why Back waited no longer holds.
  if (!marks.anywhere && (error === BUSY_MESSAGE || error === BUSY_ELSEWHERE)) setError(undefined);

  // The session was deleted (here or in another window): go back to the list.
  const gone = !session.loading && !session.error && session.value === undefined;
  useEffect(() => {
    if (gone) onBack();
  }, [gone, onBack]);
  // Opening a session shows it, nothing more: a paused one stays paused, to read and send its
  // comments (Play in the list continues it). MAS-253: the recording waits whenever the session
  // isn't in progress (paused from the popup, ended from the toolkit).
  const stopped = !!s && s.status !== SESSION_STATUS.in_progress;
  useEffect(() => {
    if (stopped) void holdRecording(id).catch(() => {});
  }, [stopped, id]);
  // UC-157: a paused session with every comment on the board ends, however that came about: a
  // sending, a later Check, or a session paused with nothing left to send.
  const pausedAllSent =
    s?.status === SESSION_STATUS.paused &&
    !!items.value?.length &&
    items.value.every((c) => c.status === 'sent');
  useEffect(() => {
    if (pausedAllSent) void endIfAllSent(id).catch(() => {});
  }, [pausedAllSent, id]);

  if (!s)
    return (
      <Show when={session.error} as="p" className="text-sm text-danger">
        {(e) => e.message}
      </Show>
    );

  // Who draws the pins on the page: the toolkit, this panel, or nobody (another session's show).
  const pins =
    s.status === SESSION_STATUS.in_progress ? 'toolkit' : anyInProgress === false ? 'draw' : 'none';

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
              subtitle={
                s.status === SESSION_STATUS.ended &&
                s.ended_at &&
                i18n.t('sessions.endedAgo', [ago(s.ended_at)])
              }
              onBack={back}
              action={
                <Show
                  when={stopped}
                  fallback={<div ref={setActions} className="flex items-center gap-1" />}
                >
                  {/* MAS-253: back in progress (paused or ended); another one in progress is paused. */}
                  <Button
                    size="sm"
                    variant="outline"
                    onPress={() =>
                      // It pauses the session in progress: not while a comment is open.
                      marks.anywhere
                        ? setError(here ? BUSY_MESSAGE : BUSY_ELSEWHERE)
                        : change(SESSION_STATUS.in_progress)
                    }
                  >
                    {i18n.t('sessions.continue')}
                  </Button>
                </Show>
              }
            />
            <Show when={error} as="p" role="alert" className="text-sm text-danger">
              {error}
            </Show>
            <Show when={!stopped} className="flex flex-col gap-4">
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
            <Tabs
              selectedKey={tabs?.[id] ?? 'comments'}
              onSelectionChange={(k) => void panelTabs.setValue({ ...tabs, [id]: k as PanelTab })}
              className="flex flex-1 flex-col gap-4"
            >
              <TabList
                aria-label={i18n.t('panel.tabs')}
                className="flex gap-4 border-b border-border"
              >
                <Tab id="comments" className={tab}>
                  {i18n.t('panel.comments')}
                </Tab>
                <Tab id="chat" className={tab}>
                  {i18n.t('panel.chat')}
                </Tab>
              </TabList>
              <TabPanel id="chat" className="flex flex-1 flex-col outline-none">
                <Chat sessionId={id} pins={pins} />
              </TabPanel>
              <TabPanel id="comments" className="flex flex-1 flex-col outline-none">
                <Show when={items.value} className="flex flex-1 flex-col gap-4">
                  {(items) => (
                    <>
                      <FeedbackList
                        items={items}
                        onActions={setAddSlot}
                        pins={pins}
                        drafts={aiDrafts}
                        select={stopped ? { checked, onChange: setChecked } : undefined}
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
              </TabPanel>
            </Tabs>
          </div>
        ),
      }}
    />
  );
}
