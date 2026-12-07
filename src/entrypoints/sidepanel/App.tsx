import { Button, ButtonGroup } from '@heroui/react';
import { useEffect, useState } from 'react';
import { Header } from '@/components/Header';
import { SettingsMenu, type SettingsKey } from '@/components/SettingsMenu';
import { LinearSettings, type FileRequest } from '@/features/linear/LinearSettings';
import { SessionList } from '@/features/sessions/SessionList';
import { SessionView } from '@/features/sessions/SessionView';
import { createSession, listSessions, SESSION_STATUS, setSessionStatus } from '@/lib/db';
import { environment } from '@/lib/environment';
import { holdRecording } from '@/features/selection/useRecording';
import { useLive } from '@/lib/useLive';

type SettingsTab = 'issues' | 'account';
type View =
  | { name: 'sessions' }
  | { name: 'settings'; tab: SettingsTab; file?: FileRequest; from?: string }
  | { name: 'session'; id: string };

const SETTINGS_TITLE: Record<SettingsTab, string> = { issues: 'Issues', account: 'Account' };

export default function App() {
  const [view, setView] = useState<View>();
  const [error, setError] = useState<string>();
  const [starting, setStarting] = useState(false);

  // Reopening the panel (or the browser) brings back the session in progress.
  useEffect(() => {
    listSessions().then(
      (all) => {
        const active = all.find((s) => s.status === SESSION_STATUS.in_progress);
        setView(active ? { name: 'session', id: active.id } : { name: 'sessions' });
      },
      () => setView({ name: 'sessions' }),
    );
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
    void setSessionStatus(id, SESSION_STATUS.paused).catch(() => {});
    void holdRecording(id).catch(() => {});
  };

  // UC-05: one click starts it, with no name and no issue; both come later, from its footer.
  async function start() {
    if (starting) return;
    setStarting(true);
    try {
      const s = await createSession({ metadata: environment() });
      setError(undefined);
      setView({ name: 'session', id: s.id });
    } catch (e) {
      setError(`Could not start the session: ${(e as Error).message}`);
    } finally {
      setStarting(false);
    }
  }

  // From the list or from a session: Back returns there.
  const openSettings = (key: SettingsKey, from?: string) =>
    setView({
      name: 'settings',
      tab: key === 'account' ? 'account' : 'issues',
      file: key === 'export' || key === 'import' ? { kind: key, at: Date.now() } : undefined,
      from,
    });

  // The same footer on the list and on the settings screens: Start session, and the settings.
  const footer = (
    <footer className="sticky bottom-0 -mx-1 -mb-1 mt-auto flex flex-col gap-1 border-t border-default bg-surface px-4 py-3">
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <ButtonGroup className="self-start">
        <Button isDisabled={starting} onPress={() => void start()}>
          Start session
        </Button>
        <SettingsMenu onAction={(k) => openSettings(k)} />
      </ButtonGroup>
    </footer>
  );

  return (
    // Chrome already titles the panel "Pinpoint": the list has no header of its own (MAS-215).
    <main className="flex min-h-dvh flex-col gap-4 p-1">
      {view?.name === 'settings' && (
        <>
          <Header
            title={SETTINGS_TITLE[view.tab]}
            onBack={() =>
              setView(view.from ? { name: 'session', id: view.from } : { name: 'sessions' })
            }
          />
          <LinearSettings tab={view.tab} file={view.file} />
          {footer}
        </>
      )}
      {view?.name === 'sessions' && (
        <>
          <SessionList onOpen={(id) => setView({ name: 'session', id })} />
          {footer}
        </>
      )}
      {view?.name === 'session' && (
        <SessionView
          key={view.id}
          id={view.id}
          onBack={() => backFrom(view.id)}
          onSettings={(k) => openSettings(k, view.id)}
        />
      )}
    </main>
  );
}
