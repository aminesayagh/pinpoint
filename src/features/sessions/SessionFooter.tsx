import { SlidersHorizontal } from 'lucide-react';
import { Hint } from '@/components/IconButton';
import { Show, Variant } from '@/components/Show';
import { Button, ButtonGroup, ComboBox, Input, ListBox, Popover, Spinner } from '@heroui/react';
import { useEffect, useState } from 'react';
import {
  renameSession,
  SESSION_STATUS,
  setSessionParent,
  SETTING,
  trailWaiting,
  updateConfigurationSettings,
  type CommentView,
  type ConfigurationSetting,
  type SessionView,
} from '@/lib/db';
import { useBoard, useConfiguration } from '@/lib/useConfiguration';
import { useLive } from '@/lib/useLive';
import { BUSY_ELSEWHERE, BUSY_MESSAGE, useCaptureBusy } from '@/lib/store';
import { finishSession } from '@/features/linear/submit';
import { stopRecording } from '@/features/selection/useRecording';
import { getIssues, getTeamOptions, issueFilter, type BoardIssue } from '@/features/linear/api';
import { FieldValues, fromValue, toValue, type Options } from '@/features/linear/LinearSettings';
import { linearToken } from '@/features/linear/oauth';
import { NAME_OPTION } from '@/lib/messageNames';

const BAR = 'sticky bottom-0 -mx-1 -mb-1 mt-auto flex flex-col gap-1 bg-surface p-1 text-sm';

/**
 * The footer of the Session screen. In progress (footer.session): only Review done, which ends
 * the session (MAS-253). Ended (footer.ended): like a commit box, the review's name or an issue
 * of the board picked as its parent (UC-06, UC-68), its settings, then Send n for the comments
 * checked above (MAS-254).
 */
export function SessionFooter({
  session,
  items,
  checked,
  onReviewDone,
  onSend,
}: {
  session: SessionView;
  items: CommentView[];
  /** How many unsent comments are checked. */
  checked: number;
  onReviewDone: () => void;
  onSend: () => void;
}) {
  const connected = !!useBoard()?.connected;
  const [error, setError] = useState<string>();
  const unsure = items.filter((i) => i.status === 'unconfirmed').length;
  // A comment being written on the page would be lost: it is saved or thrown away first.
  // In any window: ending the session would close a comment written in another one too.
  const { here, anywhere: busy } = useCaptureBusy();

  // Once a comment went to the board, its parent issue is set: no other name or issue then.
  const started = items.some((i) => i.status !== 'draft');
  // The footer itself fades from one state to the other: a wrapper around it would keep it from
  // sticking to the bottom.
  return (
    <Variant
      as="footer"
      className={BAR}
      value={session.status === SESSION_STATUS.ended ? 'ended' : 'in progress'}
      views={{
        'in progress': () => (
          <>
            <Show when={busy} as="p" className="text-muted">
              {here ? BUSY_MESSAGE : BUSY_ELSEWHERE}
            </Show>
            <Button className="w-full" isDisabled={busy} onPress={onReviewDone}>
              Review done
            </Button>
          </>
        ),
        ended: () => (
          <>
            <Show when={error} as="p" className="text-danger">
              {error}
            </Show>
            <AttachTrail session={session} connected={connected} items={items} />
            <Show when={!connected && items.length > 0} as="p" className="text-muted">
              Connect Linear in Settings to send these comments.
            </Show>
            <div className="flex items-center gap-2">
              <Show
                when={started}
                className="min-w-0 flex-1"
                fallback={<NameField session={session} connected={connected} onError={setError} />}
              >
                <p className="truncate text-muted">
                  {session.parent?.external_id
                    ? `Goes into ${session.parent.external_id} · ${session.parent.title}`
                    : session.name}
                </p>
              </Show>
              <ButtonGroup className="shrink-0">
                <SendSettings session={session} connected={connected} onError={setError} />
                {/* Nothing checked: Send waits, unless some issues wait to be checked on Linear. */}
                <Button isDisabled={!connected || (!checked && !unsure)} onPress={onSend}>
                  <ButtonGroup.Separator />
                  {checked ? `Send ${checked}` : unsure ? 'Check' : 'Send'}
                </Button>
              </ButtonGroup>
            </div>
          </>
        ),
      }}
    />
  );
}

/**
 * MAS-257: all is in Linear, but the trail, console log or recording couldn't be attached to the
 * parent issue: tried again from here, until it is.
 */
function AttachTrail({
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
      .then((t) => finishSession(t, session.id, () => stopRecording(session.id)))
      .then(
        () => (setError(undefined), setState('done')),
        (e: Error) => (setError(e.message), setState('idle')),
      );
  };
  return (
    <Show when={waiting && state !== 'done'} className="flex flex-col gap-1">
      <p className="text-muted">
        {error ?? "The trail and recordings aren't attached to the parent issue."}
      </p>
      <Button
        className="w-full"
        variant="secondary"
        isDisabled={!connected || state === 'busy'}
        onPress={retry}
      >
        {error ? 'Attach them again' : 'Attach them'}
      </Button>
    </Show>
  );
}

/** Typing offers "Name it …" first, then the board's issues that match (filtered as typed). */
function NameField({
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
      (e: Error) => onError(`Could not save: ${e.message}`),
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
        aria-label="Name, or pick an issue"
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
            placeholder="Name, or an issue"
            // All selected: typing replaces the name, and the issues match what is typed.
            onFocus={(e) => e.currentTarget.select()}
            onBlur={() => !changed && setText(current)}
          />
        </ComboBox.InputGroup>
        {/* As wide as the field, about ten lines, then it scrolls: it never spills out of the panel. */}
        <ComboBox.Popover className="max-h-64 w-(--trigger-width) max-w-(--trigger-width)">
          <ListBox className="max-h-64 overflow-y-auto">
            {[
              ...(changed ? [{ id: NAME_OPTION, label: `Name it “${typed}”`, text: typed }] : []),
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
    const filter = issueFilter(
      config.teamId,
      config.rows.filter((r) => r.type === SETTING.issue_filter),
    );
    linearToken()
      .then((t) => getIssues(t, filter))
      .then(
        (list) => live && setListed({ key: filterKey, issues: list }),
        (e: Error) => live && onError(`Could not list the issues: ${e.message}`),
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
function SendSettings({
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
        (e: Error) => live && onError(`Could not list the fields: ${e.message}`),
      );
    return () => void (live = false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- onError changes each render
  }, [connected, teamId, opened]);

  const isValue = (r: ConfigurationSetting) => r.type === SETTING.issue_value && r.field !== 'team';
  const values = (config?.rows ?? []).filter(isValue).map(toValue);

  return (
    <Popover onOpenChange={(open) => open && setOpened((n) => n + 1)}>
      {/* No size or variant here: the ButtonGroup around it sets them. */}
      <Hint label="This session's settings">
        <Button isIconOnly aria-label="This session's settings" isDisabled={!connected || !teamId}>
          <SlidersHorizontal size={16} />
        </Button>
      </Hint>
      <Popover.Content placement="top end" className="w-72 max-w-[calc(100vw-1rem)]">
        <Popover.Dialog>
          <Show when={options} fallback={<Spinner size="sm" />}>
            {(options) => (
              <FieldValues
                add="Add field"
                values={values}
                options={options}
                onChange={(update) =>
                  updateConfigurationSettings(session.configuration_id, (rows) => {
                    const next = update(rows.filter(isValue).map(toValue)).map(fromValue);
                    // A field set here also filters the parent list; the reviewer's other filters stay.
                    const set = new Set(next.map((v) => v.field));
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
