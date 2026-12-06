import { Settings } from 'lucide-react';
import { Button } from '@heroui/react';
import { useEffect, useState } from 'react';
import { Header } from '@/components/Header';
import logo from '@/assets/logo.svg';
import { LinearSettings } from '@/features/linear/LinearSettings';
import { SiteAccess } from '@/features/linear/SiteAccess';
import { SessionList } from '@/features/sessions/SessionList';
import { SessionView } from '@/features/sessions/SessionView';
import { useTabPause } from '@/features/sessions/useTabPause';
import { listSessions, SESSION_STATUS } from '@/lib/db';

type View = { name: 'sessions' | 'settings' } | { name: 'session'; id: string };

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

  return (
    <main className="flex flex-col gap-4 p-4">
      {view?.name === 'sessions' && (
        <Header
          title={
            <>
              <img src={logo} alt="" className="size-5" />
              Pinpoint
            </>
          }
          action={
            <Button
              isIconOnly
              size="sm"
              variant="ghost"
              aria-label="Settings"
              onPress={() => setView({ name: 'settings' })}
            >
              <Settings size={16} />
            </Button>
          }
        />
      )}
      {view?.name === 'settings' && (
        <Header title="Settings" onBack={() => setView({ name: 'sessions' })} />
      )}
      {view?.name === 'sessions' && (
        <SessionList
          onOpen={(id) => setView({ name: 'session', id })}
          onSettings={() => setView({ name: 'settings' })}
        />
      )}
      {view?.name === 'session' && (
        <SessionView id={view.id} onBack={() => setView({ name: 'sessions' })} />
      )}
      {view?.name === 'settings' && (
        <>
          <LinearSettings />
          <SiteAccess />
        </>
      )}
    </main>
  );
}
