import { Button, ComboBox, Input, ListBox } from '@heroui/react';
import { useEffect, useState } from 'react';
import {
  renameSession,
  SESSION_STATUS,
  setSessionParent,
  SETTING,
  type CommentView,
  type SessionView,
} from '@/lib/db';
import { useBoard, useConfiguration } from '@/lib/useConfiguration';
import { toSend } from '@/features/feedback/issue';
import { getIssues, issueFilter, type BoardIssue } from '@/features/linear/api';
import { linearToken } from '@/features/linear/oauth';
import { finishSession } from '@/features/linear/submit';
import { stopRecording } from '@/features/selection/useRecording';

const BAR = 'sticky bottom-0 -mx-1 -mb-1 mt-auto flex flex-col gap-1 bg-surface p-1 text-sm';

/**
 * The footer of the Session screen (footer.session), like a commit box: the review's name, or an
 * issue of the board picked as its parent, at any time (UC-06, UC-68); then Send (UC-37).
 */
export function SessionFooter({
  session,
  items,
  onSend,
}: {
  session: SessionView;
  items: CommentView[];
  onSend: () => void;
}) {
  const connected = !!useBoard()?.connected;
  const [error, setError] = useState<string>();
  const drafts = toSend(items).length;
  const unsure = items.filter((i) => i.status === 'unconfirmed').length;
  if (session.status === SESSION_STATUS.ended) return null;

  // All in Linear, yet not ended: the trail couldn't be attached. Try again from here.
  if (items.length && !drafts && !unsure) {
    if (!connected) return null;
    const retry = () =>
      void linearToken()
        .then((t) => finishSession(t, session.id, () => stopRecording(session.id)))
        .then(
          () => setError(undefined),
          (e: Error) => setError(e.message),
        );
    return (
      <footer className={BAR}>
        {error && <p className="text-danger">{error}</p>}
        <Button className="w-full" variant="secondary" onPress={retry}>
          Attach the trail and end the session
        </Button>
      </footer>
    );
  }

  // Once a comment went to the board, its parent issue is set: no other name or issue then.
  const started = items.some((i) => i.status !== 'draft');
  return (
    <footer className={BAR}>
      {error && <p className="text-danger">{error}</p>}
      {!connected && items.length > 0 && (
        <p className="text-muted">Connect Linear in Settings to send these comments.</p>
      )}
      <div className="flex items-center gap-2">
        {started ? (
          <p className="min-w-0 flex-1 truncate text-muted">
            {session.parent?.external_id
              ? `Goes into ${session.parent.external_id} · ${session.parent.title}`
              : session.name}
          </p>
        ) : (
          <NameField session={session} connected={connected} onError={setError} />
        )}
        <Button
          className="shrink-0"
          isDisabled={!connected || (!drafts && !unsure)}
          onPress={onSend}
        >
          {drafts || !unsure ? 'Send' : 'Check'}
        </Button>
      </div>
    </footer>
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
  const [text, setText] = useState('');
  const issues = useBoardIssues(session.configuration_id, connected, onError);
  const typed = text.trim();
  const save = (action: Promise<unknown>) =>
    void action.then(
      () => (setText(''), onError(undefined)),
      (e: Error) => onError(`Could not save: ${e.message}`),
    );
  const name = () => typed && save(renameSession(session.id, typed));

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
          if (key === NAME) return name();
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
            placeholder={
              session.parent?.external_id
                ? `${session.parent.external_id} · ${session.parent.title}`
                : session.name || 'Name, or an issue'
            }
          />
        </ComboBox.InputGroup>
        {/* About seven lines, then it scrolls: the list never covers the whole panel. */}
        <ComboBox.Popover className="max-h-64">
          <ListBox className="max-h-64 overflow-y-auto">
            {[
              ...(typed ? [{ id: NAME, label: `Name it “${typed}”`, text: typed }] : []),
              ...(issues ?? []).map((i) => ({
                id: i.id,
                label: `${i.identifier} · ${i.title}`,
                text: `${i.identifier} ${i.title}`,
              })),
            ].map((o) => (
              <ListBox.Item key={o.id} id={o.id} textValue={o.text} className="text-xs">
                <span className="truncate" title={o.label}>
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

const NAME = 'pinpoint:name';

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
