import { useEffect, useState } from 'react';
import { listSessions, SESSION_STATUS } from '@/lib/db';
import { useBoard, useConfiguration } from '@/lib/useConfiguration';
import { useLive } from '@/lib/useLive';
import { getMembers } from './api';
import { validToken } from './oauth';
import type { Member } from './mentions';

/** The members of the team that the session in progress sends to (UC-80). Empty until known. */
export function useTeamMembers() {
  const connected = !!useBoard()?.connected;
  const session = useLive(listSessions).value?.find((s) => s.status === SESSION_STATUS.in_progress);
  const teamId = useConfiguration(session?.configuration_id)?.teamId;
  const [loaded, setLoaded] = useState<{ teamId: string; members: Member[] }>();
  useEffect(() => {
    if (!connected || !teamId) return;
    let live = true;
    // Never a refresh from here: the comment box can close before it is saved. The side panel
    // refreshes; until then, no list ("@username" typed by hand still works).
    validToken()
      .then((t) => (t ? getMembers(t, teamId) : undefined))
      .then(
        (members) => {
          if (live && members) setLoaded({ teamId, members });
        },
        () => {},
      );
    return () => void (live = false);
  }, [connected, teamId]);
  // Another team's list, or one kept after a disconnect, is no list.
  return connected && loaded && loaded.teamId === teamId ? loaded.members : [];
}
