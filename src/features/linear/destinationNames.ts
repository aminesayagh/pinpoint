import { listConfigurationSettings } from '@/lib/db';
import type { DestinationNames } from '@/features/export/exportComments';
import { PRIORITIES } from './api';
import { getTeamOptions, getTeams } from './linearCache';
import { readConfiguration } from './configuration';
import { linearToken } from './oauth';

/**
 * A session's team, project, priority and labels, by their Linear names (MAS-301). Not connected,
 * or Linear unreachable: the names it can't know stay empty, and the export goes on.
 */
export async function destinationNames(configurationId: string): Promise<DestinationNames> {
  const c = readConfiguration(await listConfigurationSettings(configurationId));
  const names: DestinationNames = {
    priority: PRIORITIES.find((p) => p.value === c.priority)?.name,
    labels: [],
  };
  if (!c.teamId) return names;
  try {
    const token = await linearToken();
    const [teams, o] = await Promise.all([getTeams(token), getTeamOptions(token, c.teamId)]);
    const name = (list: { id: string; name: string }[], id?: string) =>
      list.find((x) => x.id === id)?.name;
    return {
      ...names,
      team: name(teams, c.teamId),
      project: name(o.projects, c.projectId),
      labels: c.labelIds.map((id) => name(o.labels, id)).filter((n) => n !== undefined),
    };
  } catch {
    return names;
  }
}
