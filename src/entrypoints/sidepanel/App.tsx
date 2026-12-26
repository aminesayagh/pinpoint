import { i18n } from '#i18n';
import { Button, ButtonGroup } from '@/components/ui';
import { useEffect, useRef, useState } from 'react';
import { Header } from '@/components/Header';
import { PanelScroll } from '@/components/PanelScroll';
import { Show, Variant } from '@/components/Show';
import { SettingsMenu, type SettingsKey } from '@/components/SettingsMenu';
import { LinearSettings, type FileRequest } from '@/features/board/LinearSettings';
import { refreshFromLinear } from '@/features/board/linear/linearCache';
import { linearToken } from '@/features/board/linear/oauth';
import { listen, type FromPage } from '@/lib/messages';
import { MSG } from '@/lib/messageNames';
import { held } from '@/lib/panelHold';
import { SessionList } from '@/features/sessions/SessionList';
import { SessionView } from '@/features/sessions/SessionView';
import { createSession, listSessions, SESSION_STATUS, setSessionStatus } from '@/lib/db';
import { environment } from '@/lib/environment';
import { holdRecording } from '@/features/selection/useRecording';
import { useLive } from '@/lib/useLive';
import { busyReason, openSession, takeRequest } from '@/lib/store';

type SettingsTab = 'issues' | 'account';
type View =
  | { name: 'sessions' }
  | { name: 'settings'; tab: SettingsTab; file?: FileRequest }
  | { name: 'session'; id: string };

const SETTINGS_TITLE: Record<SettingsTab, string> = {
  issues: i18n.t('menu.issuesTitle'),
  account: i18n.t('menu.accountTitle'),
};

export default function App() {
  const [view, setView] = useState<View>();
  const [error, setError] = useState<string>();
  const [starting, setStarting] = useState(false);
  // Bumped by each "Refresh from Linear": the settings read everything again.
  const [refreshes, setRefreshes] = useState(0);
  // MAS-263: a comment box opened in this window closes the panel (nothing in it is needed then),
  // unless an edit is open here or a sending runs (panelHold).
  useEffect(() => {
    let windowId: number | undefined;
    void browser.windows.getCurrent().then((w) => (windowId = w.id));
    return listen<FromPage>((m) => {
      if (m.type === MSG.panelClose && m.windowId === windowId && !held()) window.close();
    });
  }, []);
  const viewRef = useRef(view);
  useEffect(() => {
    viewRef.current = view;
  }, [view]);

  // Reopening the panel (or the browser) brings back the session in progress.
  useEffect(() => {
    listSessions().then(
      (all) => {
        const active = all.find((s) => s.status === SESSION_STATUS.in_progress);
        // Unless a request (the toolkit's Done) chose already.
        setView((v) => v ?? (active ? { name: 'session', id: active.id } : { name: 'sessions' }));
      },
      () => setView((v) => v ?? { name: 'sessions' }),
    );
  }, []);

  // MAS-253: the toolkit's Done ended a session: the panel shows it, to send its comments. The
  // popup asks for a session, the list or the settings (MAS-289). Asked from this window only,
  // 15 s at most (the panel may only be opening).
  useEffect(() => {
    let off: (() => void) | undefined;
    let live = true;
    const take = async (item: ReturnType<typeof openSession>, windowId: number) => {
      const request = await takeRequest(item);
      if (!request) return;
      // Showing a session never changes its status: only Start, Pause and Play do. Pause is done
      // here, not in the popup, which closes as the panel opens.
      setError(undefined);
      if (request.pause && request.id) {
        // Checked again here: the popup may have read the comment marks too late.
        const why = await busyReason(windowId);
        if (why) return setError(why);
        const id = request.id;
        await setSessionStatus(id, SESSION_STATUS.paused, SESSION_STATUS.in_progress).then(
          () => void holdRecording(id).catch(() => {}),
          (e: Error) => setError(i18n.t('sessions.openFailed', [e.message])),
        );
      }
      setView(
        request.settings
          ? { name: 'settings', tab: 'issues' }
          : request.id
            ? { name: 'session', id: request.id }
            : { name: 'sessions' },
      );
    };
    void browser.windows.getCurrent().then((w) => {
      const id = w.id;
      if (!live || id === undefined) return;
      const item = openSession(id);
      void take(item, id);
      off = item.watch(() => void take(item, id));
    });
    return () => {
      live = false;
      off?.();
    };
  }, []);

  // A session started elsewhere (the right-click menu, another window) opens here when the panel
  // shows the list.
  const activeId = useLive(listSessions).value?.find(
    (s) => s.status === SESSION_STATUS.in_progress,
  )?.id;
  const [seenActive, setSeenActive] = useState(activeId);
  if (activeId !== seenActive) {
    setSeenActive(activeId);
    if (activeId && view?.name === 'sessions') setView({ name: 'session', id: activeId });
  }

  // Pause is explicit now (the popup): showing a session, or going back to the list, changes
  // nothing. A paused session shows its comments, to read and send; Play continues it.
  const backFrom = () => setView({ name: 'sessions' });

  function open(id: string) {
    setError(undefined);
    setView({ name: 'session', id });
  }

  // Play on a paused session: it takes the comments again, and pauses the one in progress, so
  // not while a comment is open.
  async function play(id: string) {
    const why = await busyReason((await browser.windows.getCurrent()).id);
    if (why) return setError(why);
    setError(undefined);
    await setSessionStatus(id, SESSION_STATUS.in_progress).catch((e: Error) =>
      setError(i18n.t('sessions.openFailed', [e.message])),
    );
    setView({ name: 'session', id });
  }

  // UC-05: one click starts it, with no name and no issue; both come later, from its footer.
  async function start() {
    if (starting) return;
    setStarting(true);
    try {
      // A new session pauses the one in progress, and with it a comment being written.
      const why = await busyReason((await browser.windows.getCurrent()).id);
      if (why) return setError(why);
      const s = await createSession({ metadata: environment() });
      setError(undefined);
      setView({ name: 'session', id: s.id });
    } catch (e) {
      setError(i18n.t('popup.startFailed', [(e as Error).message]));
    } finally {
      setStarting(false);
    }
  }

  const openSettings = (key: SettingsKey) => {
    if (key === 'refresh') {
      // Then the account, which shows the name and picture just read.
      void linearToken()
        .then(refreshFromLinear)
        .then(() => {
          setRefreshes((n) => n + 1);
          setView({ name: 'settings', tab: 'account' });
        })
        .catch((e: Error) => setError(e.message));
      return;
    }
    setView({
      name: 'settings',
      tab: key === 'account' ? 'account' : 'issues',
      file: key === 'export' || key === 'import' ? { kind: key, at: Date.now() } : undefined,
    });
  };

  // The same footer on the list and on the settings screens: Start session, and the settings.
  const footer = (
    <footer className="-mx-medium mt-auto flex flex-none flex-col gap-1 bg-surface p-medium">
      <Show when={error} as="p" role="alert" className="text-sm text-danger">
        {error}
      </Show>
      <ButtonGroup className="self-start">
        <Button isDisabled={starting} onPress={() => void start()}>
          {i18n.t('popup.start')}
        </Button>
        <SettingsMenu onAction={(k) => openSettings(k)} />
      </ButtonGroup>
    </footer>
  );

  // The screen shown: each session is its own, so moving to another one starts it afresh.
  const screen = !view ? 'none' : view.name === 'session' ? `session:${view.id}` : view.name;

  return (
    // As high as the panel: only the middle of a screen scrolls (PanelScroll).
    // Chrome already titles the panel "Pinpoint": the list has no header of its own (MAS-215).
    <main className="flex h-dvh flex-col px-medium">
      {/* One screen at a time: each fades into the next. A session is keyed by its id, so
          another session fades in too. */}
      <Variant
        value={screen}
        className="flex min-h-0 flex-1 flex-col"
        views={{
          settings: () =>
            view?.name === 'settings' && (
              <>
                <div className="pt-medium">
                  <Header
                    title={SETTINGS_TITLE[view.tab]}
                    onBack={() => setView({ name: 'sessions' })}
                  />
                </div>
                <PanelScroll>
                  <LinearSettings key={refreshes} tab={view.tab} file={view.file} />
                </PanelScroll>
                {footer}
              </>
            ),
          sessions: () => (
            <>
              <PanelScroll>
                <SessionList onOpen={open} onPlay={(id) => void play(id)} />
              </PanelScroll>
              {footer}
            </>
          ),
          // Added only for a session: it would replace the screen above otherwise.
          ...(view?.name === 'session' && {
            [screen]: () => (
              <div className="flex min-h-0 flex-1 flex-col pt-medium">
                {/* A request from the popup refused here (a comment is open). */}
                <Show when={error} as="p" role="alert" className="pb-large text-sm text-danger">
                  {error}
                </Show>
                <SessionView id={view.id} onBack={backFrom} />
              </div>
            ),
          }),
        }}
      />
    </main>
  );
}
