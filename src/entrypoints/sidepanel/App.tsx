import { i18n } from '#i18n';
import { Button, ButtonGroup } from '@/components/ui';
import { useEffect, useRef, useState } from 'react';
import { Header } from '@/components/Header';
import { Show, Variant } from '@/components/Show';
import { SettingsMenu, type SettingsKey } from '@/components/SettingsMenu';
import { LinearSettings, type FileRequest } from '@/features/linear/LinearSettings';
import { refreshFromLinear } from '@/features/linear/linearCache';
import { linearToken } from '@/features/linear/oauth';
import { listen, type FromPage } from '@/lib/messages';
import { MSG } from '@/lib/messageNames';
import { held } from '@/lib/panelHold';
import { SessionList } from '@/features/sessions/SessionList';
import { SessionView } from '@/features/sessions/SessionView';
import {
  createSession,
  getSession,
  listSessions,
  SESSION_STATUS,
  setSessionStatus,
} from '@/lib/db';
import { environment } from '@/lib/environment';
import { holdRecording } from '@/features/selection/useRecording';
import { useLive } from '@/lib/useLive';
import { busyReason, openSession, takeRequest } from '@/lib/store';

type SettingsTab = 'issues' | 'account';
type View =
  | { name: 'sessions' }
  | { name: 'settings'; tab: SettingsTab; file?: FileRequest }
  | { name: 'session'; id: string };

/**
 * Leaves a session: paused, its recording held (Back, or the popup's other screens). Only one in
 * progress: an ended or paused one stays as it is.
 */
/**
 * Whether going from the session shown (`from`) to another screen (`to`, a session) changes the
 * session in progress: leaving the one in progress pauses it, opening a paused one makes it the
 * one in progress. Only then would a comment being written be lost (busyReason). An ended
 * session, or the list, changes nothing.
 */
async function changesActive(from?: string, to?: string) {
  const [left, opened] = await Promise.all([
    from && from !== to ? getSession(from) : undefined,
    to ? getSession(to) : undefined,
  ]);
  return left?.status === SESSION_STATUS.in_progress || opened?.status === SESSION_STATUS.paused;
}

function leave(id: string) {
  void setSessionStatus(id, SESSION_STATUS.paused, SESSION_STATUS.in_progress).catch(() => {});
  void holdRecording(id).catch(() => {});
}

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
      const shown = viewRef.current;
      const from = shown?.name === 'session' ? shown.id : undefined;
      // Not while a comment is open, if it changes the session in progress: said here, as the
      // popup that asked has closed.
      if (await changesActive(from, request.id)) {
        const why = await busyReason(windowId);
        if (why) return setError(why);
      }
      setError(undefined);
      // Leaving the session shown for the list or the settings: as Back, it no longer takes the
      // comments nor records.
      if (from && from !== request.id) leave(from);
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

  // Back to the list: no session is open, so none takes comments (UC-11). It stays open, without
  // a pause of its own: "paused" only means "not the one shown" now (MAS-228).
  const backFrom = (id: string) => {
    setView({ name: 'sessions' });
    leave(id);
  };

  // Opening another session makes it the one in progress: not while a comment is open.
  async function open(id: string) {
    const why =
      (await changesActive(undefined, id)) &&
      (await busyReason((await browser.windows.getCurrent()).id));
    if (why) return setError(why);
    setError(undefined);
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
    <footer className="sticky bottom-0 -mx-1 -mb-1 mt-auto flex flex-col gap-1 bg-surface p-1">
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
    // Chrome already titles the panel "Pinpoint": the list has no header of its own (MAS-215).
    <main className="flex min-h-dvh flex-col gap-4 p-1">
      {/* One screen at a time: each fades into the next. A session is keyed by its id, so
          another session fades in too. */}
      <Variant
        value={screen}
        className="flex flex-1 flex-col gap-4"
        views={{
          settings: () =>
            view?.name === 'settings' && (
              <>
                <Header
                  title={SETTINGS_TITLE[view.tab]}
                  onBack={() => setView({ name: 'sessions' })}
                />
                <LinearSettings key={refreshes} tab={view.tab} file={view.file} />
                {footer}
              </>
            ),
          sessions: () => (
            <>
              <SessionList onOpen={(id) => void open(id)} />
              {footer}
            </>
          ),
          // Added only for a session: it would replace the screen above otherwise.
          ...(view?.name === 'session' && {
            [screen]: () => (
              <>
                {/* A request from the popup refused here (a comment is open). */}
                <Show when={error} as="p" role="alert" className="text-sm text-danger">
                  {error}
                </Show>
                <SessionView id={view.id} onBack={() => backFrom(view.id)} />
              </>
            ),
          }),
        }}
      />
    </main>
  );
}
