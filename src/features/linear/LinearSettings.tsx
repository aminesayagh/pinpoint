import { ArrowRightFromSquare, Ellipsis } from '@gravity-ui/icons';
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
import { useEffect, useState } from 'react';
import { DEFAULT_TITLE_TEMPLATE, generatedTitle } from '@/features/feedback/issue';
import { getSettings, saveSettings, useSettings, type Settings } from '@/lib/settings';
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
import { SearchSelect } from './SearchSelect';

/** Settings, in two tabs: Issues (team and field values, UC-134, UC-104) and Account (UC-01, UC-04). */
export function LinearSettings() {
  const settings = useSettings();
  const auth = settings?.linear_auth;
  const [viewer, setViewer] = useState<Named>();
  const [teams, setTeams] = useState<Team[]>([]);
  const [error, setError] = useState<LinearError>();

  useEffect(() => {
    if (!auth) return;
    let live = true;
    linearToken()
      .then((t) => Promise.all([getViewer(t), getTeams(t)]))
      .then(([v, t]) => live && (setViewer(v), setTeams(t), setError(undefined)))
      .catch((e: LinearError) => live && (setViewer(undefined), setError(e)));
    return () => void (live = false);
    // A new sign-in or a refresh changes the refresh token: reload the account then.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- auth is read through linearToken()
  }, [auth?.refresh_token]);

  if (!settings) return null;
  if (!auth || error?.kind === 'auth') return <ConnectForm error={error} />;

  return (
    <Tabs>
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
          <IssuesTab settings={settings} teams={teams} />
        ) : (
          !error && <p className="text-sm">Connecting to Linear…</p>
        )}
      </Tabs.Panel>
      <Tabs.Panel id="account" className="pt-3">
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
              <ArrowRightFromSquare />
            </Button>
            <Tooltip.Content>Disconnect Linear</Tooltip.Content>
          </Tooltip>
        </section>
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
function IssuesTab({ settings, teams }: { settings: Settings; teams: Team[] }) {
  const teamId = settings.default_linear_team_id;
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
        // Forget saved labels that are no longer offered (e.g. a label group chosen earlier).
        const saved = (await getSettings()).default_linear_label_ids ?? [];
        const usable = saved.filter((id) => o.labels.some((l) => l.id === id));
        if (usable.length !== saved.length)
          await saveSettings({ default_linear_label_ids: usable });
        // Same for a project that is archived, deleted or no longer listed.
        const project = (await getSettings()).default_linear_project_id;
        if (project && !o.projects.some((p) => p.id === project))
          await saveSettings({ default_linear_project_id: undefined });
        // And filters on a project or label that is gone.
        const filters = (await getSettings()).issue_filters ?? [];
        const known = filters.filter((f) => isKnown(f, o));
        if (known.length !== filters.length) await saveSettings({ issue_filters: known });
      })
      .catch((e: Error) => live && setError(e.message));
    return () => void (live = false);
  }, [teamId]);

  return (
    <>
      <SearchSelect
        label="Team"
        placeholder="Pick a team"
        items={teams.map((t) => ({ id: t.id, name: `${t.name} (${t.key})` }))}
        selected={teamId}
        onChange={(id) =>
          id !== teamId &&
          // Project and labels belong to a team: reset them with it.
          saveSettings({
            default_linear_team_id: id,
            default_linear_project_id: undefined,
            default_linear_label_ids: undefined,
            issue_filters: undefined,
          })
        }
      />
      {error && <p className="text-sm text-danger">{error}</p>}
      {teamId && options?.teamId === teamId && (
        <>
          <FieldValues
            heading="Every new issue gets"
            empty="Nothing yet. Add a field to give every issue the same value, such as a label."
            add="Add field"
            values={defaultsOf(settings)}
            onChange={async (update) =>
              saveSettings(defaultsToSettings(update(defaultsOf(await getSettings()))))
            }
            options={options}
          />
          <FieldValues
            heading="Issues list shows"
            empty="All the issues of the team. Add a filter to show only some, such as a project."
            add="Add filter"
            values={settings.issue_filters ?? []}
            onChange={async (update) =>
              saveSettings({ issue_filters: update((await getSettings()).issue_filters ?? []) })
            }
            options={options}
          />
        </>
      )}
      <TitleTemplate template={settings.title_template} />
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

// The issue values still live in their first settings keys.
function defaultsOf(s: Settings): Value[] {
  return [
    ...(s.default_linear_project_id
      ? [{ field: 'project', value: s.default_linear_project_id }]
      : []),
    ...(s.default_linear_priority
      ? [{ field: 'priority', value: String(s.default_linear_priority) }]
      : []),
    ...(s.default_linear_label_ids ?? []).map((value) => ({ field: 'label', value })),
  ];
}
function defaultsToSettings(v: Value[]): Partial<Settings> {
  const one = (f: string) => v.find((x) => x.field === f)?.value;
  const labels = v.filter((x) => x.field === 'label').map((x) => x.value);
  return {
    default_linear_project_id: one('project'),
    default_linear_priority: one('priority') ? Number(one('priority')) : undefined,
    default_linear_label_ids: labels.length ? labels : undefined,
  };
}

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
                <Ellipsis />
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
function TitleTemplate({ template = DEFAULT_TITLE_TEMPLATE }: { template?: string }) {
  const [draft, setDraft] = useState<string>();
  const example = generatedTitle(
    { description: 'Price is wrong', page_title: 'Checkout' },
    template,
  );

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
        void saveSettings({
          title_template: t && t !== DEFAULT_TITLE_TEMPLATE ? t : undefined,
        }).then(() => setDraft(undefined));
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
