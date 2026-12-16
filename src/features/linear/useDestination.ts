import { i18n } from '#i18n';
import { useEffect, useState } from 'react';
import { useBoard } from '@/features/linear/useConfiguration';
import { getTeamOptions, getTeams } from './linearCache';
import { linearToken } from './oauth';

/** Human-readable "Team › Project" for stored Linear ids. Falls back to "Linear" while loading or offline. */
export function useDestination(teamId?: string, projectId?: string) {
  const connected = !!useBoard()?.connected;
  const [label, setLabel] = useState<string>();
  useEffect(() => {
    if (!connected || !teamId) return;
    let live = true;
    linearToken()
      .then((t) => Promise.all([getTeams(t), projectId ? getTeamOptions(t, teamId) : undefined]))
      .then(([teams, options]) => {
        const team = teams.find((t) => t.id === teamId)?.name ?? i18n.t('destination.unknownTeam');
        const project = options?.projects.find((p) => p.id === projectId)?.name;
        if (live) setLabel(project ? `${team} › ${project}` : team);
      })
      .catch(() => {});
    return () => void (live = false);
  }, [connected, teamId, projectId]);
  return label ?? 'Linear';
}
