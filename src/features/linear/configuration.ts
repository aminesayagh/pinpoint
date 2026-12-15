// Relative .ts import: the unit tests run this file in Node, which has no @/ alias.
import { SETTING, type ConfigurationSetting } from '../../lib/db.ts';

/**
 * A configuration's settings, read as the Linear destination: team, project, priority,
 * labels and the title template. */
export function readConfiguration(rows: ConfigurationSetting[] = []) {
  const values = rows.filter((r) => r.type === SETTING.issue_value);
  const one = (f: string) => values.find((r) => r.field === f)?.value;
  return {
    teamId: one('team') as string | undefined,
    projectId: one('project') as string | undefined,
    priority: one('priority') as number | undefined,
    labelIds: values.filter((r) => r.field === 'label').map((r) => r.value as string),
    titleTemplate: rows.find((r) => r.type === SETTING.title_template)?.value as string | undefined,
  };
}
