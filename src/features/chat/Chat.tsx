// The chat of a session (board W05, W08): the agents' answers about the page, and the draft
// comments they wrote. The panel never calls the AI: it asks the background to run an agent
// (MSG.runAgent) and reads the local tables live.
import { i18n } from '#i18n';
import { Check, RotateCw } from 'lucide-react';
import { useState } from 'react';
import { IconButton } from '@/components/IconButton';
import { For, Show } from '@/components/Show';
import { Button, Card } from '@/components/ui';
import {
  AI_ANSWER_STATUS,
  listChat,
  validateComment,
  type Agent,
  type AiAnswerView,
  type CommentView,
} from '@/lib/db';
import { CommentMenu } from '@/features/feedback/CommentItem';
import { useShowOnPage } from '@/features/feedback/FeedbackList';
import { toExtension } from '@/lib/messages';
import { MSG } from '@/lib/messageNames';
import { ago } from '@/lib/time';
import { useActiveTab } from '@/lib/useActiveTab';
import { useLive } from '@/lib/useLive';
import { AGENTS, AgentIcon, agentOf } from './agents';

/** Show on the page, for a validated comment of the chat. */
type ShowIt = { canShow: (c: CommentView) => boolean; open: (c: CommentView) => void };

export function Chat({
  sessionId,
  pins,
}: {
  sessionId: string;
  /** Who draws the pins on the page, as for the comment list: the chat never draws them. */
  pins: 'toolkit' | 'draw' | 'none';
}) {
  const chat = useLive(() => listChat(sessionId), sessionId);
  const tab = useActiveTab();
  const [error, setError] = useState('');
  const answers = (chat.value ?? []).flatMap((m) => m.answers);
  const show = useShowOnPage(
    answers.flatMap((a) => a.comments).filter((c) => c.validated_at),
    pins,
    false,
  );
  const run = (agent: Agent) =>
    tab?.id &&
    void toExtension({ type: MSG.runAgent, sessionId, tabId: tab.id, agent }).then((why) =>
      // Why it couldn't start, if so.
      setError(typeof why === 'string' ? why : ''),
    );
  // An agent already checking isn't offered again until it answers.
  const checking = new Set(
    answers.filter((a) => a.status === AI_ANSWER_STATUS.pending).map((a) => a.agent),
  );

  return (
    <div className="flex flex-1 flex-col gap-4">
      <div className="flex flex-1 flex-col gap-5">
        <For each={answers} by={(a) => a.id}>
          {(a) => (
            <Answer
              answer={a}
              show={show}
              onRetry={() => a.agent && run(a.agent)}
              onError={setError}
            />
          )}
        </For>
      </div>
      <Show when={error} as="p" role="alert" className="text-sm text-danger">
        {error}
      </Show>
      {/* The agents, as a plain list: one full-width row each (board W05). */}
      <section aria-labelledby="agents-title" className="flex flex-col gap-1">
        <header className="px-1">
          <h3 id="agents-title" className="text-sm font-medium">
            {i18n.t('agents.title')}
          </h3>
          <p className="text-xs text-muted">{i18n.t('agents.what')}</p>
        </header>
        <For each={AGENTS} by={(a) => a.id}>
          {(a) => (
            <Button
              variant="ghost"
              className="h-auto w-full justify-start gap-3 px-1 py-1.5 text-left"
              isDisabled={!tab?.id || checking.has(a.id)}
              onPress={() => run(a.id)}
            >
              <AgentIcon agent={a.id} />
              <span className="flex flex-col">
                <span className="text-sm font-medium">{a.name()}</span>
                <span className="text-xs font-normal text-muted">{a.what()}</span>
              </span>
            </Button>
          )}
        </For>
      </section>
    </div>
  );
}

/** One agent's answer: checking, its drafts, nothing to report, or not answered. */
export function Answer({
  answer: a,
  show,
  onRetry,
  onError,
}: {
  answer: AiAnswerView;
  show: ShowIt;
  onRetry: () => void;
  onError: (message: string) => void;
}) {
  const pending = a.status === AI_ANSWER_STATUS.pending;
  const failed = a.status === AI_ANSWER_STATUS.failed;
  return (
    <article className="flex gap-2.5">
      <AgentIcon agent={a.agent} />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <p className="flex min-h-7 items-center gap-2">
          <span className="font-medium">{agentOf(a.agent)?.name()}</span>
          <span className="text-xs text-muted">
            {pending ? i18n.t('chat.ai') : i18n.t('chat.aiAgo', [ago(a.created_at)])}
          </span>
        </p>
        {pending ? (
          <p className="text-sm text-muted">{i18n.t('chat.checking')}</p>
        ) : failed ? (
          <div className="flex flex-col items-start gap-2">
            <p className="text-sm">{i18n.t('chat.notAnswered')}</p>
            <Button size="sm" onPress={onRetry}>
              <RotateCw size={14} />
              {i18n.t('chat.tryAgain')}
            </Button>
          </div>
        ) : a.comments.length ? (
          <>
            <p className="text-sm">{agentOf(a.agent)?.found()}</p>
            <ul className="flex flex-col gap-2">
              <For each={a.comments} by={(c) => c.id} as="li">
                {(c) => <Draft comment={c} show={show} onError={onError} />}
              </For>
            </ul>
          </>
        ) : (
          <p className="text-sm">{i18n.t('chat.nothing')}</p>
        )}
      </div>
    </article>
  );
}

/**
 * A comment the agent wrote, as a line under its answer, in the comment list's card: its author,
 * its time and its one action, then what is wrong (and why it matters once opened). A draft's
 * action is its check (UC-244); validated, its menu: Show on the page, Delete (board W16.10).
 */
export function Draft({
  comment: c,
  show,
  onError,
}: {
  comment: CommentView;
  show: ShowIt;
  onError: (message: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const fail = (e: Error) => onError(i18n.t('settings.saveFailed', [e.message]));
  return (
    <Card className="flex flex-col gap-0.5 p-2">
      <div className="flex min-h-7 items-center gap-2">
        <AgentIcon agent={c.agent} size={24} />
        <span className="truncate font-medium">{agentOf(c.agent)?.name()}</span>
        <span className="flex-none text-xs text-muted">{ago(c.created_at)}</span>
        <span className="ml-auto flex flex-none">
          {!c.validated_at ? (
            <IconButton
              label={i18n.t('chat.validate')}
              onPress={() => void validateComment(c.id).catch(fail)}
            >
              <Check size={16} />
            </IconButton>
          ) : c.status === 'draft' ? (
            <CommentMenu
              id={c.id}
              onShow={show.canShow(c) && (() => show.open(c))}
              onError={onError}
            />
          ) : null}
        </span>
      </div>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="pl-8 text-left"
      >
        <span className={open ? 'block' : 'block truncate'}>{c.content.text}</span>
      </button>
      <Show when={open && c.content.why_it_matters} as="p" className="pl-8 text-xs text-muted">
        {(why) => why}
      </Show>
    </Card>
  );
}
