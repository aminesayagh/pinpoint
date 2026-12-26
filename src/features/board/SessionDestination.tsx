// The session's destination on the board, in its footer: its name or parent issue (UC-06,
// UC-68), and its own settings (UC-124).
import { i18n } from '#i18n';
import { SlidersHorizontal } from 'lucide-react';
import { Hint } from '@/components/IconButton';
import { Show } from '@/components/Show';
import { Button, ComboBox, Input, ListBox, Popover, Spinner } from '@/components/ui';
import { useEffect, useState } from 'react';
import {
  renameSession,
  setSessionParent,
  SETTING,
  trailWaiting,
  updateConfigurationSettings,
  type CommentView,
  type ConfigurationSetting,
  type SessionView,
} from '@/lib/db';
import { useConfiguration } from './useConfiguration';
import { useLive } from '@/lib/useLive';
import { finishSession } from './submit';
import { stopRecording } from '@/features/selection/useRecording';
import { getIssues, issueFilter, type BoardIssue } from './linear/api';
import { getTeamOptions } from './linear/linearCache';
import { FieldValues, fromValue, toValue, type Options } from './LinearSettings';
import { linearToken } from './linear/oauth';
import { linearClient } from './linear/client';
import { NAME_OPTION } from '@/lib/messageNames';

/** Typing offers "Name it …" first, then the board's issues that match (filtered as typed). */
export function NameField({
  session,
  connected,
  onError,
}: {
  session: SessionView;
  connected: boolean;
  onError: (message?: string) => void;
}) {
  // The name or issue chosen is the field's own text, not a gray placeholder: it reads as chosen.
  const current = session.parent?.external_id
    ? `${session.parent.external_id} · ${session.parent.title}`
    : (session.name ?? '');
  const [text, setText] = useState(current);
  const [shown, setShown] = useState(current);
  if (shown !== current) {
    setShown(current);
    setText(current);
  }
  const issues = useBoardIssues(session.configuration_id, connected, onError);
  const typed = text.trim();
  const changed = typed && typed !== current;
  const save = (action: Promise<unknown>) =>
    void action.then(
      () => onError(undefined),
      (e: Error) => onError(i18n.t('settings.saveFailed', [e.message])),
    );
  const name = () => changed && save(renameSession(session.id, typed));

  return (
    <form
      className="min-w-0 flex-1"
      onSubmit={(e) => {
        e.preventDefault();
        name();
      }}
    >
      <ComboBox
        aria-label={i18n.t('destination.nameOrPick')}
        className="w-full"
        allowsCustomValue
        menuTrigger="input"
        inputValue={text}
        onInputChange={setText}
        selectedKey={null}
        onSelectionChange={(key) => {
          if (key == null) return;
          if (key === NAME_OPTION) return name();
          const issue = issues?.find((i) => i.id === key);
          if (issue)
            save(
              setSessionParent(session.id, {
                id: issue.id,
                external_id: issue.identifier,
                title: issue.title,
                url: issue.url,
              }),
            );
        }}
      >
        <ComboBox.InputGroup>
          <Input
            placeholder={i18n.t('destination.nameOrIssue')}
            // All selected: typing replaces the name, and the issues match what is typed.
            onFocus={(e) => e.currentTarget.select()}
            onBlur={() => !changed && setText(current)}
          />
        </ComboBox.InputGroup>
        {/* As wide as the field, about ten lines, then it scrolls: it never spills out of the panel. */}
        <ComboBox.Popover className="max-h-64 w-(--trigger-width) max-w-(--trigger-width)">
          <div className="scroll-box">
            <ListBox className="scroller max-h-64 overflow-y-auto">
              {[
                ...(changed
                  ? [{ id: NAME_OPTION, label: i18n.t('destination.nameIt', [typed]), text: typed }]
                  : []),
                ...(issues ?? []).map((i) => ({
                  id: i.id,
                  label: `${i.identifier} · ${i.title}`,
                  text: `${i.identifier} ${i.title}`,
                })),
              ].map((o) => (
                <ListBox.Item
                  key={o.id}
                  id={o.id}
                  textValue={o.text}
                  className="min-h-0 rounded-lg py-1 text-xs"
                >
                  <span className="min-w-0 truncate" title={o.label}>
                    {o.label}
                  </span>
                </ListBox.Item>
              ))}
            </ListBox>
          </div>
        </ComboBox.Popover>
      </ComboBox>
    </form>
  );
}

/** UC-68: the board's issues that match the session's filter, listed once per filter. */
function useBoardIssues(
  configurationId: string,
  connected: boolean,
  onError: (message: string) => void,
) {
  const config = useConfiguration(configurationId);
  const filterKey = JSON.stringify(config && [config.teamId, config.rows]);
  // Kept with the filter they were listed for: after a change, the old list is never offered.
  const [listed, setListed] = useState<{ key: string; issues: BoardIssue[] }>();
  useEffect(() => {
    if (!connected || !config) return;
    let live = true;
    const rows = config.rows.filter((r) => r.type === SETTING.issue_filter);
    const { teamId } = config;
    linearToken()
      .then(async (t) => {
        // The label groups, so that "Level: Senior" and "Type: Bug" both have to match.
        const o = teamId ? await getTeamOptions(t, teamId).catch(() => undefined) : undefined;
        const groupOf = (id: string) => o?.labels.find((l) => l.id === id)?.group;
        return getIssues(t, issueFilter(teamId, rows, groupOf));
      })
      .then(
        (list) => live && setListed({ key: filterKey, issues: list }),
        (e: Error) => live && onError(i18n.t('destination.issuesFailed', [e.message])),
      );
    return () => void (live = false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the filter is in filterKey
  }, [connected, filterKey]);
  // Before the configuration loads, both keys are undefined: no list yet, rather than a match.
  return listed && listed.key === filterKey ? listed.issues : undefined;
}

/**
 * This session's own settings, beside Send: the values its issues get, started from the
 * reviewer's (the session's copy, UC-124). They also filter the issues offered as its parent.
 */
export function SendSettings({
  session,
  connected,
  onError,
}: {
  session: SessionView;
  connected: boolean;
  onError: (message?: string) => void;
}) {
  const config = useConfiguration(session.configuration_id);
  const teamId = config?.teamId;
  const [options, setOptions] = useState<Options>();
  // Asked again on each opening while not listed yet: one failed request doesn't leave it empty.
  const [opened, setOpened] = useState(0);
  useEffect(() => {
    if (!connected || !teamId || options) return;
    let live = true;
    linearToken()
      .then((t) => getTeamOptions(t, teamId))
      .then(
        (o) => live && setOptions(o),
        (e: Error) => live && onError(i18n.t('destination.fieldsFailed', [e.message])),
      );
    return () => void (live = false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- onError changes each render
  }, [connected, teamId, opened]);

  const isValue = (r: ConfigurationSetting) => r.type === SETTING.issue_value && r.field !== 'team';
  const values = (config?.rows ?? []).filter(isValue).map(toValue);

  return (
    <Popover onOpenChange={(open) => open && setOpened((n) => n + 1)}>
      {/* No size or variant here: the ButtonGroup around it sets them. */}
      <Hint label={i18n.t('destination.settings')}>
        <Button
          isIconOnly
          aria-label={i18n.t('destination.settings')}
          isDisabled={!connected || !teamId}
        >
          <SlidersHorizontal size={16} />
        </Button>
      </Hint>
      <Popover.Content placement="top end" className="w-72 max-w-[calc(100vw-1rem)]">
        <Popover.Dialog>
          <Show when={options} fallback={<Spinner size="sm" />}>
            {(options) => (
              <FieldValues
                add={i18n.t('settings.addField')}
                values={values}
                options={options}
                onChange={(update) =>
                  updateConfigurationSettings(session.configuration_id, (rows) => {
                    const next = update(rows.filter(isValue).map(toValue)).map(fromValue);
                    // A field set here also filters the parent list; the reviewer's other filters stay.
                    const set = new Set(next.map((v) => v.field));
                    // A milestone filter goes with its project's: a new project drops the old one.
                    if (set.has('project')) set.add('milestone');
                    const keptFilter = (r: ConfigurationSetting) =>
                      r.type === SETTING.issue_filter && !set.has(r.field!);
                    return [
                      ...rows.filter(
                        (r) =>
                          !isValue(r) &&
                          (r.type !== SETTING.issue_filter || keptFilter(r) || r.field === 'team'),
                      ),
                      ...next.map((v) => ({ type: SETTING.issue_value, ...v })),
                      ...next.map((v) => ({ type: SETTING.issue_filter, ...v })),
                    ];
                  })
                }
              />
            )}
          </Show>
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}

/**
 * MAS-257: all is in Linear, but the trail, console log or recording couldn't be attached to the
 * parent issue: tried again from here, until it is.
 */
export function AttachTrail({
  session,
  connected,
  items,
}: {
  session: SessionView;
  connected: boolean;
  items: CommentView[];
}) {
  // Asked again when the comments change: a sending just ended.
  const key = `${session.id}:${items.map((i) => i.status).join()}`;
  const waiting = useLive(() => trailWaiting(session.id), key).value;
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle');
  const [error, setError] = useState<string>();
  const retry = () => {
    setState('busy');
    void linearToken()
      .then((t) => finishSession(linearClient(t), session.id, () => stopRecording(session.id)))
      .then(
        () => (setError(undefined), setState('done')),
        (e: Error) => (setError(e.message), setState('idle')),
      );
  };
  return (
    <Show when={waiting && state !== 'done'} className="flex flex-col gap-1">
      <p className="text-muted">{error ?? i18n.t('destination.notAttached')}</p>
      <Button
        className="w-full"
        variant="secondary"
        isDisabled={!connected || state === 'busy'}
        onPress={retry}
      >
        {error ? i18n.t('destination.attachAgain') : i18n.t('destination.attach')}
      </Button>
    </Show>
  );
}
