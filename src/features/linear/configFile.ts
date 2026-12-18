// A configuration as a file, to keep or give to a teammate (MAS-194, UC-135, UC-136). Only the
// settings: never the Linear connection, which lives on the board record.
import { i18n } from '#i18n';
import { SETTING, type ConfigurationSetting, type SettingInput } from '../../lib/db.ts';

const KIND = 'pinpoint-configuration';

export function toFile(rows: ConfigurationSetting[]) {
  const settings = rows.map(({ type, field, value }) => ({ type, ...(field && { field }), value }));
  return JSON.stringify({ kind: KIND, version: 1, settings }, null, 2);
}

const FIELDS = new Set([
  'team',
  'project',
  'priority',
  'label',
  // MAS-243
  'assignee',
  'state',
  'cycle',
  'estimate',
  'dueDate',
  'milestone',
]);
const TYPES = new Set<number>(Object.values(SETTING));

/** The settings of a file, checked one by one. Throws when it isn't a Pinpoint configuration. */
export function fromFile(text: string): SettingInput[] {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    data = undefined;
  }
  const d = data as { kind?: unknown; settings?: unknown } | undefined;
  if (d?.kind !== KIND || !Array.isArray(d.settings))
    throw new Error(i18n.t('errors.notAConfigFile'));
  return d.settings.flatMap(
    (s: { type?: unknown; field?: unknown; value?: unknown }): SettingInput[] => {
      const { type, field, value } = s ?? {};
      if (typeof type !== 'number' || !TYPES.has(type)) return [];
      const t = type as SettingInput['type'];
      if (type === SETTING.title_template)
        return typeof value === 'string' ? [{ type: SETTING.title_template, value }] : [];
      if (typeof field !== 'string' || !FIELDS.has(field)) return [];
      if (field === 'priority')
        return typeof value === 'number' && value >= 1 && value <= 4
          ? [{ type: t, field, value }]
          : [];
      if (field === 'estimate')
        return typeof value === 'number' && Number.isInteger(value) && value >= 0
          ? [{ type: t, field, value }]
          : [];
      if (field === 'dueDate')
        return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
          ? [{ type: t, field, value }]
          : [];
      return typeof value === 'string' && value ? [{ type: t, field, value }] : [];
    },
  );
}
