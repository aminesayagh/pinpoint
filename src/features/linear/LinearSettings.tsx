import { LogOut, Ellipsis } from 'lucide-react';
import {
  Button,
  Description,
  Dropdown,
  Input,
  Label,
  Tabs,
  TextField,
  Tooltip,
} from '@heroui/react';
import { useEffect, useRef, useState } from 'react';
import { DEFAULT_TITLE_TEMPLATE, generatedTitle } from '@/features/feedback/issue';
import {
  saveUser,
  SETTING,
  updateConfigurationSettings,
  type ConfigurationSetting,
  type SettingInput,
  type SettingType,
} from '@/lib/db';
import { useBoard, useConfiguration } from '@/lib/useConfiguration';
import {
  getTeamOptions,
  getTeams,
  getViewer,
  LinearError,
  PRIORITIES,
  type Named,
  type Team,
} from './api';
import { connectLinear, disconnectLinear, linearToken } from './oauth';
import { AllowedSites } from './SiteAccess';
import { fromFile, toFile } from './configFile';
import { SearchSelect } from './SearchSelect';

/** Settings, in two tabs: Issues (team and field values, UC-134, UC-104) and Account (UC-01, UC-04). */
export function LinearSettings({ tab = 'issues' }: { tab?: 'issues' | 'account' }) {
  const board = useBoard();
  const config = useConfiguration();
  const [viewer, setViewer] = useState<Named>();
  const [teams, setTeams] = useState<Team[]>([]);
  const [error, setError] = useState<LinearError>();

  useEffect(() => {
    if (!board?.connected) return;
    let live = true;
    linearToken()
      .then((t) => Promise.all([getViewer(t), getTeams(t)]))
      .then(([v, t]) => {
        if (!live) return; // disconnected meanwhile: no one to save
        void saveUser(v).catch(() => {}); // a new name or picture since last time
        setViewer(v);
        setTeams(t);
        setError(undefined);
      })
      .catch((e: LinearError) => live && (setViewer(undefined), setError(e)));
    return () => void (live = false);
    // A new sign-in or a refresh changes the refresh token: reload the account then.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- auth is read through linearToken()
  }, [board?.refresh_token]);

  if (!board || !config) return null;
  if (!board.connected || error?.kind === 'auth') return <ConnectForm error={error} />;

  return (
    // The footer menu opens one tab or the other (MAS-215); the reviewer can still switch.
    <Tabs key={tab} defaultSelectedKey={tab}>
      <Tabs.ListContainer>
        <Tabs.List aria-label="Settings">
          <Tabs.Tab id="issues">
            Issues
            <Tabs.Indicator />
          </Tabs.Tab>
          <Tabs.Tab id="account">
            Account
            <Tabs.Indicator />
          </Tabs.Tab>
        </Tabs.List>
      </Tabs.ListContainer>
      <Tabs.Panel id="issues" className="flex flex-col gap-4 pt-3">
        {error && <p className="text-sm text-danger">{error.message}</p>}
        {viewer ? (
          <IssuesTab config={config} teams={teams} />
        ) : (
          !error && <p className="text-sm">Connecting to Linear…</p>
        )}
      </Tabs.Panel>
      <Tabs.Panel id="account" className="flex flex-col gap-4 pt-3">
        <section className="flex items-center justify-between gap-2">
          <p className="text-sm">
            {viewer ? (
              <>
                Connected to Linear as <strong>{viewer.name}</strong>.
              </>
            ) : error ? (
              <span className="text-danger">{error.message}</span>
            ) : (
              'Connecting to Linear…'
            )}
          </p>
          <Tooltip delay={300}>
            <Button
              isIconOnly
              size="sm"
              variant="ghost"
              aria-label="Disconnect Linear"
              onPress={() => void disconnectLinear()}
            >
              <LogOut size={16} />
            </Button>
            <Tooltip.Content>Disconnect Linear</Tooltip.Content>
          </Tooltip>
        </section>
        <AllowedSites />
      </Tabs.Panel>
    </Tabs>
  );
}

/** UC-01: sign in to Linear and approve Pinpoint, no key to copy. UC-133: the same, after Linear ended it. */
function ConnectForm({ error }: { error?: LinearError }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(error?.message);

  async function connect() {
    setBusy(true);
    setMessage(undefined);
    try {
      await connectLinear();
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="flex flex-col items-start gap-3">
      <p className="text-sm">
        Sign in to Linear and approve Pinpoint. The issues are created under your name.
      </p>
      {message && (
        <p role="alert" className="text-sm text-danger">
          {message}
        </p>
      )}
      <Button isPending={busy} onPress={() => void connect()}>
        Connect Linear
      </Button>
    </section>
  );
}

/** The team, then the values every new issue gets. Each change saves on its own. */
type Config = NonNullable<ReturnType<typeof useConfiguration>>;

/** The team, the values every new issue gets, the filter and the title. Each change saves on its own. */
function IssuesTab({ config, teams }: { config: Config; teams: Team[] }) {
  const { teamId } = config;
  const [options, setOptions] = useState<{ teamId: string; projects: Named[]; labels: Named[] }>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (!teamId) return;
    let live = true;
    linearToken()
      .then((t) => getTeamOptions(t, teamId))
      .then(async (o) => {
        if (!live) return;
        setOptions({ teamId, ...o });
        setError(undefined);
        // Forget values no longer offered: an archived project, a label group chosen earlier.
        const stale = (r: ConfigurationSetting) =>
          r.type !== SETTING.title_template && r.field !== 'team' && !isKnown(toValue(r), o);
        if (config.rows.some(stale))
          await updateConfigurationSettings(config.id, (rows) => rows.filter((r) => !stale(r)));
      })
      .catch((e: Error) => live && setError(e.message));
    return () => void (live = false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- pruned once per team load
  }, [teamId]);

  const list = (type: SettingType) => ({
    values: config.rows.filter((r) => r.type === type && r.field !== 'team').map(toValue),
    onChange: (update: (prev: Value[]) => Value[]) =>
      updateConfigurationSettings(config.id, (rows) => {
        const mine = (r: ConfigurationSetting) => r.type === type && r.field !== 'team';
        return [
          ...rows.filter((r) => !mine(r)),
          ...update(rows.filter(mine).map(toValue)).map((v) => ({ type, ...fromValue(v) })),
        ];
      }),
  });

  return (
    <>
      <ConfigurationFile config={config} teams={teams} />
      <SearchSelect
        label="Team"
        placeholder="Pick a team"
        items={teams.map((t) => ({ id: t.id, name: `${t.name} (${t.key})` }))}
        selected={teamId}
        onChange={(id) =>
          id !== teamId &&
          // Projects and labels belong to a team: values and filters go with it.
          updateConfigurationSettings(config.id, (rows) => [
            ...rows.filter((r) => r.type === SETTING.title_template),
            { type: SETTING.issue_value, field: 'team', value: id },
          ])
        }
      />
      {error && <p className="text-sm text-danger">{error}</p>}
      {teamId && options?.teamId === teamId && (
        <>
          <FieldValues
            heading="Every new issue gets"
            empty="Nothing yet. Add a field to give every issue the same value, such as a label."
            add="Add field"
            {...list(SETTING.issue_value)}
            options={options}
          />
          <FieldValues
            heading="Issues list shows"
            empty="All the issues of the team. Add a filter to show only some, such as a project."
            add="Add filter"
            {...list(SETTING.issue_filter)}
            options={options}
          />
        </>
      )}
      <TitleTemplate configurationId={config.id} template={config.titleTemplate} />
    </>
  );
}

/**
 * The ⋯ menu of the Issues tab: export the settings to a file (UC-135), or replace them with a
 * file's, after a confirmation that names what isn't on the reviewer's board (UC-136).
 */
function ConfigurationFile({ config, teams }: { config: Config; teams: Team[] }) {
  const picker = useRef<HTMLInputElement>(null);
  const [incoming, setIncoming] = useState<{ settings: SettingInput[]; rejected: string[] }>();
  const [error, setError] = useState<string>();

  function exportFile() {
    const url = URL.createObjectURL(new Blob([toFile(config.rows)], { type: 'application/json' }));
    const a = Object.assign(document.createElement('a'), {
      href: url,
      download: 'pinpoint-configuration.json',
    });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function read(file: File) {
    setError(undefined);
    try {
      const settings = fromFile(await file.text());
      const team = settings.find((s) => s.field === 'team')?.value as string | undefined;
      const rejected: string[] = [];
      let keep = settings;
      if (team && !teams.some((t) => t.id === team)) {
        rejected.push('its team');
        // Projects and labels belong to that team: they go with it.
        keep = settings.filter((s) => s.type === SETTING.title_template);
      } else if (team) {
        const o = await getTeamOptions(await linearToken(), team);
        keep = settings.filter((s) => {
          if (s.type === SETTING.title_template || s.field === 'team') return true;
          if (isKnown({ field: s.field!, value: String(s.value) }, o)) return true;
          rejected.push(`a ${FIELD_NAMES[s.field as Field].toLowerCase()}`);
          return false;
        });
      }
      setIncoming({ settings: keep, rejected });
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <>
      <div className="flex items-center justify-end">
        <Dropdown>
          <Button isIconOnly size="sm" variant="ghost" aria-label="More actions for the settings">
            <Ellipsis size={16} />
          </Button>
          <Dropdown.Popover>
            <Dropdown.Menu
              onAction={(k) => (k === 'export' ? exportFile() : picker.current?.click())}
            >
              <Dropdown.Item id="export" textValue="Export">
                <Label>Export</Label>
              </Dropdown.Item>
              <Dropdown.Item id="import" textValue="Import">
                <Label>Import</Label>
              </Dropdown.Item>
            </Dropdown.Menu>
          </Dropdown.Popover>
        </Dropdown>
        <input
          ref={picker}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = ''; // the same file can be picked again
            if (file) void read(file);
          }}
        />
      </div>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      {incoming && (
        <section
          role="alertdialog"
          aria-labelledby="import-title"
          className="flex flex-col gap-2 rounded-lg border border-default p-3 text-sm"
        >
          <p id="import-title" className="font-semibold">
            Replace your settings with this file?
          </p>
          {incoming.rejected.length > 0 && (
            <p className="text-warning">
              Not on your board, so left out: {incoming.rejected.join(', ')}. Pick a replacement
              below once it is imported.
            </p>
          )}
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" onPress={() => setIncoming(undefined)}>
              Cancel
            </Button>
            <Button
              size="sm"
              onPress={() =>
                void updateConfigurationSettings(config.id, () => incoming.settings).then(
                  () => setIncoming(undefined),
                  (e: Error) => setError(`Could not save: ${e.message}`),
                )
              }
            >
              Replace
            </Button>
          </div>
        </section>
      )}
    </>
  );
}

type Field = 'project' | 'priority' | 'label';
const FIELD_NAMES: Record<Field, string> = {
  project: 'Project',
  priority: 'Priority',
  label: 'Label',
};
/** One setting: a field of the board and a value id (configuration_settings on the board). */
interface Value {
  field: string;
  value: string;
}
type Options = { projects: Named[]; labels: Named[] };
const PRIORITY_VALUES: Named[] = PRIORITIES.filter((p) => p.value).map((p) => ({
  id: String(p.value),
  name: p.name,
}));
const valuesOf = (field: string, o: Options) =>
  field === 'project' ? o.projects : field === 'priority' ? PRIORITY_VALUES : o.labels;
function isKnown(v: Value, o: Options) {
  return valuesOf(v.field, o).some((x) => x.id === v.value);
}

// The UI works on string values; priority is stored as a number.
const toValue = (r: ConfigurationSetting): Value => ({ field: r.field!, value: String(r.value) });
const fromValue = (v: Value) => ({
  field: v.field,
  value: v.field === 'priority' ? Number(v.value) : v.value,
});

/**
 * A list of field values (`setting-list`): UC-104 "Every new issue gets", UC-85 "Issues list
 * shows". `onChange` gets an update, applied to the values read from storage, so two quick
 * changes can't undo each other.
 */
function FieldValues({
  heading,
  empty,
  add,
  values,
  onChange,
  options,
}: {
  heading: string;
  empty: string;
  add: string;
  values: Value[];
  onChange: (update: (prev: Value[]) => Value[]) => Promise<unknown>;
  options: Options;
}) {
  const [form, setForm] = useState<{ field?: Field; value?: string; editing?: Value }>();
  const [error, setError] = useState<string>();
  const rows = values
    .map((v) => ({ ...v, item: valuesOf(v.field, options).find((x) => x.id === v.value) }))
    .filter((r) => r.item);
  const has = (f: string, id?: string) =>
    values.some((v) => v.field === f && (id === undefined || v.value === id));
  // A project and a priority are single values: offered only while unset.
  const choices = (field: Field, keep?: string) =>
    valuesOf(field, options).filter((x) => x.id === keep || !has(field, x.id));
  const addable = (Object.keys(FIELD_NAMES) as Field[]).filter(
    (f) => !(f !== 'label' && has(f)) && choices(f).length,
  );
  const same = (a: Value, b: Value) => a.field === b.field && a.value === b.value;
  const change = (update: (prev: Value[]) => Value[]) =>
    onChange(update).then(
      () => (setForm(undefined), setError(undefined)),
      (e: Error) => setError(`Could not save: ${e.message}`),
    );

  function save() {
    const { field, value, editing } = form ?? {};
    if (!field || !value) return;
    void change((prev) => [...prev.filter((v) => !editing || !same(v, editing)), { field, value }]);
  }

  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-sm font-semibold">{heading}</h2>
      {rows.length === 0 && !form && <p className="text-sm text-muted">{empty}</p>}
      <ul className="flex flex-col gap-1">
        {rows.map((r) => (
          <li key={r.field + r.value} className="flex items-center justify-between text-sm">
            <span>
              {FIELD_NAMES[r.field as Field]} · {r.item!.name}
            </span>
            <Dropdown>
              <Button isIconOnly size="sm" variant="ghost" aria-label={`Change ${r.item!.name}`}>
                <Ellipsis size={16} />
              </Button>
              <Dropdown.Popover>
                <Dropdown.Menu
                  onAction={(key) =>
                    key === 'edit'
                      ? setForm({ field: r.field as Field, value: r.value, editing: r })
                      : void change((prev) => prev.filter((v) => !same(v, r)))
                  }
                >
                  <Dropdown.Item id="edit" textValue="Edit value">
                    <Label>Edit value</Label>
                  </Dropdown.Item>
                  <Dropdown.Item id="remove" textValue="Remove" variant="danger">
                    <Label>Remove</Label>
                  </Dropdown.Item>
                </Dropdown.Menu>
              </Dropdown.Popover>
            </Dropdown>
          </li>
        ))}
      </ul>
      {error && <p className="text-sm text-danger">{error}</p>}
      {form ? (
        <div className="flex flex-col gap-2 rounded-lg border border-default p-2">
          {form.editing ? (
            <p className="text-sm">{FIELD_NAMES[form.editing.field as Field]}</p>
          ) : (
            <SearchSelect
              label="Field"
              placeholder="Pick a field"
              items={addable.map((f) => ({ id: f, name: FIELD_NAMES[f] }))}
              selected={form.field}
              onChange={(id) => setForm({ field: id as Field })}
            />
          )}
          {form.field && (
            <SearchSelect
              key={form.field}
              label="Value"
              placeholder="Pick a value"
              items={choices(form.field, form.editing?.value)}
              selected={form.value}
              onChange={(id) => setForm({ ...form, value: id })}
            />
          )}
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="secondary" onPress={() => setForm(undefined)}>
              Cancel
            </Button>
            <Button size="sm" isDisabled={!form.value} onPress={save}>
              {form.editing ? 'Save value' : add}
            </Button>
          </div>
        </div>
      ) : (
        <Button size="sm" variant="secondary" className="self-start" onPress={() => setForm({})}>
          {add}
        </Button>
      )}
    </section>
  );
}

/** UC-90: how each issue title is built. */
function TitleTemplate({
  configurationId,
  template = DEFAULT_TITLE_TEMPLATE,
}: {
  configurationId: string;
  template?: string;
}) {
  const [draft, setDraft] = useState<string>();
  const example = generatedTitle('Price is wrong', 'Checkout', template);

  if (draft === undefined)
    return (
      <section className="flex flex-col items-start gap-1 text-sm">
        <h2 className="font-semibold">Issue title</h2>
        <p>{template}</p>
        <p className="text-muted">Example: {example}</p>
        <Button size="sm" variant="secondary" onPress={() => setDraft(template)}>
          Edit title
        </Button>
      </section>
    );

  return (
    <form
      className="flex flex-col gap-2 text-sm"
      onSubmit={(e) => {
        e.preventDefault();
        const t = draft.trim();
        // Back to the default: stored as unset, so a later default change applies.
        void updateConfigurationSettings(configurationId, (rows) => [
          ...rows.filter((r) => r.type !== SETTING.title_template),
          ...(t && t !== DEFAULT_TITLE_TEMPLATE
            ? [{ type: SETTING.title_template, value: t }]
            : []),
        ]).then(() => setDraft(undefined));
      }}
    >
      <TextField value={draft} onChange={setDraft} autoFocus>
        <Label>Issue title</Label>
        <Input />
        <Description>
          [page title] is the page&apos;s name. [first line] is the first line of your comment.
        </Description>
      </TextField>
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="secondary" onPress={() => setDraft(undefined)}>
          Cancel
        </Button>
        <Button size="sm" type="submit">
          Save title
        </Button>
      </div>
    </form>
  );
}
