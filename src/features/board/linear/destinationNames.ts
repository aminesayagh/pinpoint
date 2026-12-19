import { listConfigurationSettings } from '@/lib/db';
import type { DestinationNames } from '@/features/export/exportComments';
import { PRIORITIES, type Named } from './api';
import { getTeamOptions, getTeams } from './linearCache';
import { readConfiguration } from '../configuration';
import { linearToken } from './oauth';

/**
 * The CSV columns of a session's destination (MAS-301): one per field set on the session, named as
 * on the board, label groups ("Level") included. Not connected, or Linear unreachable: the names it
 * can't know stay empty, and the export goes on.
 */
export async function destinationNames(configurationId: string): Promise<DestinationNames> {
  const c = readConfiguration(await listConfigurationSettings(configurationId));
  let teams: Named[] = [];
  let o: Awaited<ReturnType<typeof getTeamOptions>> | undefined;
  if (c.teamId) {
    try {
      const token = await linearToken();
      [teams, o] = await Promise.all([getTeams(token), getTeamOptions(token, c.teamId)]);
    } catch {
      // not connected: ids only, so their names stay empty
    }
  }
  const name = (list: Named[] | undefined, id?: string | number) =>
    list?.find((x) => x.id === String(id))?.name ?? '';
  const labels = c.labelIds.map((id) => o?.labels.find((l) => l.id === id) ?? { id, name: '' });
  // Columns stay in English, as the rest of the CSV.
  const columns: [string, unknown, () => string][] = [
    ['Team', c.teamId, () => name(teams, c.teamId)],
    ['Project', c.projectId, () => name(o?.projects, c.projectId)],
    [
      'Milestone',
      c.milestoneId,
      () => name(c.projectId ? o?.milestones[c.projectId] : [], c.milestoneId),
    ],
    ['Priority', c.priority, () => PRIORITIES.find((p) => p.value === c.priority)?.name ?? ''],
    ['Assignee', c.assigneeId, () => name(o?.members, c.assigneeId)],
    ['Status', c.stateId, () => name(o?.states, c.stateId)],
    ['Cycle', c.cycleId, () => name(o?.cycles, c.cycleId)],
    ['Estimate', c.estimate, () => name(o?.estimates, c.estimate) || String(c.estimate)],
    ['Due date', c.dueDate, () => c.dueDate ?? ''],
  ];
  const ungrouped = labels.filter((l) => !('group' in l && l.group));
  return [
    ...columns
      .filter(([, set]) => set !== undefined)
      .map(([column, , value]) => ({ column, value: value() })),
    ...(ungrouped.length
      ? [{ column: 'Labels', value: ungrouped.map((l) => l.name).join(', ') }]
      : []),
    ...(o?.groups ?? []).flatMap((g) => {
      const of = labels.filter((l) => 'group' in l && l.group === g.id);
      return of.length ? [{ column: g.name, value: of.map((l) => l.name).join(', ') }] : [];
    }),
  ];
}
