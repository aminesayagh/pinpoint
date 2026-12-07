import { Settings } from 'lucide-react';
import { Button, Dropdown, Label } from '@heroui/react';
import { useEffect, useState } from 'react';
import { Header } from '@/components/Header';
import { LinearSettings } from '@/features/linear/LinearSettings';
import { SessionList } from '@/features/sessions/SessionList';
import { SessionView } from '@/features/sessions/SessionView';
import { useTabPause } from '@/features/sessions/useTabPause';
import { listSessions, SESSION_STATUS } from '@/lib/db';
import { useLive } from '@/lib/useLive';

type SettingsTab = 'issues' | 'account';
type View =
  { name: 'sessions' } | { name: 'settings'; tab: SettingsTab } | { name: 'session'; id: string };

const SETTINGS_TITLE: Record<SettingsTab, string> = { issues: 'Issues', account: 'Account' };

export default function App() {
  const [view, setView] = useState<View>();
  useTabPause();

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

  const openSettings = (tab: SettingsTab = 'issues') => setView({ name: 'settings', tab });

  return (
    // Chrome already titles the panel "Pinpoint": the list has no header of its own (MAS-215).
    <main className="flex min-h-dvh flex-col gap-4 p-4">
      {view?.name === 'settings' && (
        <>
          <Header title={SETTINGS_TITLE[view.tab]} onBack={() => setView({ name: 'sessions' })} />
          <LinearSettings tab={view.tab} />
        </>
      )}
      {view?.name === 'sessions' && (
        <>
          <SessionList
            onOpen={(id) => setView({ name: 'session', id })}
            onSettings={() => openSettings('issues')}
          />
          <footer className="sticky bottom-0 -mx-4 -mb-4 mt-auto border-t border-default bg-surface px-4 py-2">
            <Dropdown>
              <Button size="sm" variant="ghost">
                <Settings size={16} />
                Settings
              </Button>
              <Dropdown.Popover placement="top start">
                <Dropdown.Menu
                  disabledKeys={['how']}
                  onAction={(k) => openSettings(k === 'account' ? 'account' : 'issues')}
                >
                  <Dropdown.Item id="issues" textValue="Manage issues">
                    <Label>Manage issues</Label>
                  </Dropdown.Item>
                  <Dropdown.Item id="account" textValue="Manage account">
                    <Label>Manage account</Label>
                  </Dropdown.Item>
                  {/* ponytail: a guided tour comes later; the place is kept. */}
                  <Dropdown.Item id="how" textValue="Show me how">
                    <Label>Show me how</Label>
                  </Dropdown.Item>
                </Dropdown.Menu>
              </Dropdown.Popover>
            </Dropdown>
          </footer>
        </>
      )}
      {view?.name === 'session' && (
        <SessionView id={view.id} onBack={() => setView({ name: 'sessions' })} />
      )}
    </main>
  );
}
