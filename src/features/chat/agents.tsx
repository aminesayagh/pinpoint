// Pinpoint's agents as the screens show them, and a comment's author: the agent that wrote it,
// or the connected reviewer. The same picture and name in the chat, the list and the card.
import { i18n } from '#i18n';
import { Sparkles, Tag, type LucideIcon } from 'lucide-react';
import { Avatar } from '@/components/Avatar';
import { AGENT, type Agent, type Comment, type User } from '@/lib/db';

/** The agents built so far, in the order the chat lists them. */
export const AGENTS: {
  id: Agent;
  icon: LucideIcon;
  name: () => string;
  what: () => string;
  /** Above its drafts. */
  found: () => string;
}[] = [
  {
    id: AGENT.prices,
    icon: Tag,
    name: () => i18n.t('agents.prices'),
    what: () => i18n.t('agents.pricesWhat'),
    found: () => i18n.t('agents.pricesFound'),
  },
];
export const agentOf = (id?: Agent) => AGENTS.find((a) => a.id === id);

/** An agent's picture: its icon on a dark disc. */
export function AgentIcon({ agent, size = 28 }: { agent?: Agent; size?: number }) {
  const Icon = agentOf(agent)?.icon ?? Sparkles;
  return (
    <span
      aria-hidden
      style={{ width: size, height: size }}
      className="grid flex-none place-items-center rounded-full bg-foreground text-background"
    >
      <Icon size={size / 2} />
    </span>
  );
}

/** The picture of a comment's author. */
export function AuthorPicture({
  agent,
  user,
  size = 28,
}: {
  agent?: Agent;
  user?: User;
  size?: number;
}) {
  return agent ? (
    <AgentIcon agent={agent} size={size} />
  ) : (
    <Avatar name={user?.name} url={user?.avatar_url} size={size} />
  );
}

/** The name of a comment's author. */
export const authorName = (agent: Agent | undefined, user: User | undefined) =>
  agent
    ? (agentOf(agent)?.name() ?? i18n.t('chat.ai'))
    : (user?.name ?? i18n.t('card.you'));

/** A comment as it is read: what is wrong, then why it matters when an agent wrote it. */
export const readText = ({ content }: Pick<Comment, 'content'>) =>
  [content.text, content.why_it_matters].filter(Boolean).join('\n');
