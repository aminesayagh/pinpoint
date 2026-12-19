// Relative .ts import: the unit tests run this file in Node, which has no @/ alias.
import { SETTING, type ConfigurationSetting } from '../../lib/db.ts';

/** MAS-243: every field Linear offers on a new issue, besides the team. */
export const BASE_FIELDS = [
  'project',
  'priority',
  'label',
  'assignee',
  'state',
  'cycle',
  'estimate',
  'dueDate',
  'milestone',
] as const;
export type BaseField = (typeof BASE_FIELDS)[number];

/**
 * A configuration's settings, read as the Linear destination: team, project, priority,
 * labels, the other issue fields (MAS-243) and the title template. */
export function readConfiguration(rows: ConfigurationSetting[] = []) {
  const values = rows.filter((r) => r.type === SETTING.issue_value);
  const one = (f: string) => values.find((r) => r.field === f)?.value;
  return {
    teamId: one('team') as string | undefined,
    projectId: one('project') as string | undefined,
    priority: one('priority') as number | undefined,
    labelIds: values.filter((r) => r.field === 'label').map((r) => r.value as string),
    assigneeId: one('assignee') as string | undefined,
    stateId: one('state') as string | undefined,
    cycleId: one('cycle') as string | undefined,
    estimate: one('estimate') as number | undefined,
    dueDate: one('dueDate') as string | undefined,
    milestoneId: one('milestone') as string | undefined,
    titleTemplate: rows.find((r) => r.type === SETTING.title_template)?.value as string | undefined,
  };
}
