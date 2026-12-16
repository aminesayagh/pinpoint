import { i18n } from '#i18n';
import { Show, Variant } from '@/components/Show';
import { Button, ButtonGroup } from '@heroui/react';
import { useState } from 'react';
import { SESSION_STATUS, type CommentView, type SessionView } from '@/lib/db';
import { useBoard } from '@/features/linear/useConfiguration';
import { BUSY_ELSEWHERE, BUSY_MESSAGE, useCaptureBusy } from '@/lib/store';
import { AttachTrail, NameField, SendSettings } from '@/features/linear/SessionDestination';
import { ExportButton } from '@/features/export/ExportButton';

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
  /** The unsent comments checked, by id: sent, or exported (MAS-301). */
  checked: string[];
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
              {i18n.t('popup.reviewDone')}
            </Button>
          </>
        ),
        ended: () => (
          <>
            <Show when={error} as="p" className="text-danger">
              {error}
            </Show>
            {/* MAS-263: an unsaved comment or edit would be sent as it was, or lost. */}
            <Show when={busy} as="p" className="text-muted">
              {i18n.t('footer.unsaved')}
            </Show>
            <AttachTrail session={session} connected={connected} items={items} />
            <Show when={!connected && items.length > 0} as="p" className="text-muted">
              {i18n.t('footer.connect')}
            </Show>
            <div className="flex items-center gap-2">
              <Show
                when={started}
                className="min-w-0 flex-1"
                fallback={<NameField session={session} connected={connected} onError={setError} />}
              >
                <p className="truncate text-muted">
                  {session.parent?.external_id
                    ? i18n.t('footer.goesInto', [session.parent.external_id, session.parent.title])
                    : session.name}
                </p>
              </Show>
              <ButtonGroup className="shrink-0">
                <ExportButton
                  session={session}
                  comments={items.filter((i) => checked.includes(i.id))}
                  onError={setError}
                />
                <SendSettings session={session} connected={connected} onError={setError} />
                {/* Something unsaved: Send waits. Nothing checked: it waits too, unless some issues wait
                    to be checked on Linear. */}
                <Button
                  isDisabled={busy || !connected || (!checked.length && !unsure)}
                  onPress={onSend}
                >
                  <ButtonGroup.Separator />
                  {checked.length
                    ? i18n.t('footer.sendN', [checked.length])
                    : unsure
                      ? i18n.t('footer.check')
                      : i18n.t('footer.send')}
                </Button>
              </ButtonGroup>
            </div>
          </>
        ),
      }}
    />
  );
}
