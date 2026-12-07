import { Settings } from 'lucide-react';
import { Button, ButtonGroup, Dropdown, Label } from '@heroui/react';
import { useEffect, useState } from 'react';
import { Header } from '@/components/Header';
import { LinearSettings, type FileRequest } from '@/features/linear/LinearSettings';
import { SessionList } from '@/features/sessions/SessionList';
import { SessionView } from '@/features/sessions/SessionView';
import { createSession, listSessions, SESSION_STATUS, setSessionStatus } from '@/lib/db';
import { environment } from '@/lib/environment';
import { useLive } from '@/lib/useLive';

type SettingsTab = 'issues' | 'account';
type View =
  | { name: 'sessions' }
  | { name: 'settings'; tab: SettingsTab; file?: FileRequest }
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

  const menu = (key: string) =>
    setView(
      key === 'account'
        ? { name: 'settings', tab: 'account' }
        : key === 'export' || key === 'import'
          ? { name: 'settings', tab: 'issues', file: { kind: key, at: Date.now() } }
          : { name: 'settings', tab: 'issues' },
    );

  return (
    // Chrome already titles the panel "Pinpoint": the list has no header of its own (MAS-215).
    <main className="flex min-h-dvh flex-col gap-4 p-4">
      {view?.name === 'settings' && (
        <>
          <Header title={SETTINGS_TITLE[view.tab]} onBack={() => setView({ name: 'sessions' })} />
          <LinearSettings tab={view.tab} file={view.file} />
        </>
      )}
      {view?.name === 'sessions' && (
        <>
          <SessionList onOpen={(id) => setView({ name: 'session', id })} />
          <footer className="sticky bottom-0 -mx-4 -mb-4 mt-auto flex flex-col gap-1 border-t border-default bg-surface px-4 py-3">
            {error && (
              <p role="alert" className="text-sm text-danger">
                {error}
              </p>
            )}
            <ButtonGroup className="self-start">
              <Button isDisabled={starting} onPress={() => void start()}>
                Start session
              </Button>
              <Dropdown>
                <Button isIconOnly aria-label="Settings">
                  <ButtonGroup.Separator />
                  <Settings size={16} />
                </Button>
                <Dropdown.Popover placement="top start">
                  <Dropdown.Menu onAction={(k) => menu(String(k))}>
                    <Dropdown.Item id="issues" textValue="Manage issues">
                      <Label>Manage issues</Label>
                    </Dropdown.Item>
                    <Dropdown.Item id="account" textValue="Manage account">
                      <Label>Manage account</Label>
                    </Dropdown.Item>
                    <Dropdown.Item id="export" textValue="Export settings">
                      <Label>Export settings</Label>
                    </Dropdown.Item>
                    <Dropdown.Item id="import" textValue="Import settings">
                      <Label>Import settings</Label>
                    </Dropdown.Item>
                  </Dropdown.Menu>
                </Dropdown.Popover>
              </Dropdown>
            </ButtonGroup>
          </footer>
        </>
      )}
      {view?.name === 'session' && (
        <SessionView key={view.id} id={view.id} onBack={() => backFrom(view.id)} />
      )}
    </main>
  );
}
