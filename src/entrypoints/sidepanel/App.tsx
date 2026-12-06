import { Gear } from '@gravity-ui/icons';
import { Button } from '@heroui/react';
import { useEffect, useState } from 'react';
import { Header } from '@/components/Header';
import logo from '@/assets/logo.svg';
import { LinearSettings } from '@/features/linear/LinearSettings';
import { SiteAccess } from '@/features/linear/SiteAccess';
import { SessionList } from '@/features/sessions/SessionList';
import { SessionView } from '@/features/sessions/SessionView';
import { listSessions, markInterruptedSubmissions } from '@/lib/db';

type View = { name: 'sessions' | 'settings' } | { name: 'session'; id: string };

export default function App() {
  const [view, setView] = useState<View>();

  // Reopening the panel (or the browser) brings back the session in progress.
  useEffect(() => {
    // A send cut short (panel closed, crash) leaves comments "submitting": they become
    // "not confirmed" so they are checked in Linear before any retry.
    void markInterruptedSubmissions().catch(() => {});
    listSessions().then(
      (all) => {
        const active = all.find((s) => s.status === 'active');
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
              <Gear />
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
