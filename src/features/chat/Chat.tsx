// The chat of a session (board W05, W08): the agents' answers about the page, and the draft
// comments they wrote. The panel never calls the AI: it asks the background to run an agent
// (MSG.runAgent) and reads the local tables live.
import { i18n } from '#i18n';
import { RotateCw } from 'lucide-react';
import { useState } from 'react';
import { For, Show } from '@/components/Show';
import { Button } from '@/components/ui';
import {
  AI_ANSWER_STATUS,
  listChat,
  type Agent,
  type AiAnswerView,
  type CommentView,
} from '@/lib/db';
import { CommentRow, useShowOnPage } from '@/features/feedback/FeedbackList';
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
  items,
  pins,
}: {
  sessionId: string;
  /** The session's comments: their pins stay on the page while the chat is shown. */
  items: CommentView[];
  /** Who draws the pins on the page, as for the comment list, which isn't there with the chat. */
  pins: 'toolkit' | 'draw' | 'none';
}) {
  const chat = useLive(() => listChat(sessionId), sessionId);
  const tab = useActiveTab();
  const [error, setError] = useState('');
  const answers = (chat.value ?? []).flatMap((m) => m.answers);
  const show = useShowOnPage(items, pins);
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
              busy={!!a.agent && checking.has(a.agent)}
              onRetry={() => a.agent && run(a.agent)}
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
  busy = false,
  onRetry,
}: {
  answer: AiAnswerView;
  show: ShowIt;
  /** The same agent is already checking again. */
  busy?: boolean;
  onRetry: () => void;
}) {
  const pending = a.status === AI_ANSWER_STATUS.pending;
  const failed = a.status === AI_ANSWER_STATUS.failed;
  return (
    <article className="flex gap-2.5 text-sm">
      <AgentIcon agent={a.agent} />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex min-h-7 items-center">
          <p className="flex min-w-0 items-baseline gap-2">
            <span className="font-medium">{agentOf(a.agent)?.name()}</span>
            <span className="text-xs text-muted">
              {pending ? i18n.t('chat.ai') : i18n.t('chat.aiAgo', [ago(a.created_at)])}
            </span>
          </p>
        </div>
        {pending ? (
          <p className="text-sm text-muted">{i18n.t('chat.checking')}</p>
        ) : failed ? (
          <div className="flex flex-col items-start gap-2">
            <p className="text-sm">{i18n.t('chat.notAnswered')}</p>
            <Button size="sm" isDisabled={busy} onPress={onRetry}>
              <RotateCw size={14} />
              {i18n.t('chat.tryAgain')}
            </Button>
          </div>
        ) : a.comments.length ? (
          <>
            <p className="text-sm">{agentOf(a.agent)?.found()}</p>
            <ul className="flex flex-col gap-2">
              <For each={a.comments} by={(c) => c.id} as="li">
                {(c) => <CommentRow comment={c} onShow={show.canShow(c) && (() => show.open(c))} />}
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
