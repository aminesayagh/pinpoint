// A message of the chat (design: Message, M01 to M08; the list of variations is in the vault).
// Who speaks is a picture and a name: the reviewer, the AI, or one of the reviewer's clients. The
// same header row as a comment. It only shows what it is given: nothing is read or saved here.
import { i18n } from '#i18n';
import type { ReactNode } from 'react';
import { Avatar } from '@/components/Avatar';
import { tv } from '@/components/ui';
import { Entry, Head } from '@/features/feedback/CommentItem';
import { PastedImages } from '@/features/feedback/PastedImages';
import type { User } from '@/lib/db';
import { ago } from '@/lib/time';
import { AgentIcon, authorName } from './agents';
import { ClientPicture } from './ClientPicture';

/** One of the reviewer's clients, as the screens show them. */
export type Client = {
  id: string;
  name: string;
  /** Who they are, in one line. */
  who: string;
  /** What makes them leave the site. */
  leaves: string;
  /** Their picture's address. */
  picture?: string;
};

export type Speaker =
  | 'ai'
  | { user?: Pick<User, 'name' | 'avatar_url'> }
  | { client: Pick<Client, 'name' | 'picture'> };

const textClass = tv({
  base: 'break-words whitespace-pre-wrap',
  variants: { tone: { plain: '', muted: 'text-muted', danger: 'text-danger' } },
});

export function Message({
  from,
  at,
  menu,
  onPicture,
  pictureDisabled = true,
  quote,
  tag,
  card,
  text,
  tone = 'plain',
  images,
  children,
  wide,
}: {
  from: Speaker;
  /** When, as an ISO date. Unset while the answer is being written. */
  at?: string;
  /** Its ⋯. */
  menu?: ReactNode;
  /** Beside the client's card: their picture opens the faces. */
  onPicture?: (picture: string) => void;
  /** Changing the picture is turned off in the chat (2026-12-27): false brings it back. */
  pictureDisabled?: boolean;
  /** The comment it is about. */
  quote?: string;
  /** The client it is said to. */
  tag?: string;
  /** Between the name and the text: the client's card. */
  card?: ReactNode;
  text?: string;
  /** muted: the AI is working. danger: it failed. */
  tone?: 'plain' | 'muted' | 'danger';
  images?: Blob[];
  /** Under the text, in its column: a link, a button, proposals. */
  children?: ReactNode;
  /** Under it all, on the panel's whole width: the story's plan. */
  wide?: ReactNode;
}) {
  const said = (
    <Entry
      picture={
        from === 'ai' ? (
          <AgentIcon />
        ) : 'client' in from && onPicture ? (
          <ClientPicture
            name={from.client.name}
            picture={from.client.picture}
            isDisabled={pictureDisabled}
            onChange={onPicture}
          />
        ) : 'client' in from ? (
          <Avatar name={from.client.name} url={from.client.picture} />
        ) : (
          <Avatar name={from.user?.name} url={from.user?.avatar_url} />
        )
      }
      head={
        <Head
          name={
            from === 'ai'
              ? i18n.t('chat.ai')
              : 'client' in from
                ? from.client.name
                : authorName(undefined, from.user)
          }
          time={at ? ago(at) : ''}
          actions={menu}
        />
      }
    >
      {quote && <Quote className="pt-0.5 pb-0.5">{quote}</Quote>}
      {tag && <ClientTag className="mb-0.5 bg-default">{tag}</ClientTag>}
      {card && <div className="py-1.5">{card}</div>}
      {text && (
        <p
          role={tone === 'danger' ? 'alert' : tone === 'muted' ? 'status' : undefined}
          className={textClass({ tone })}
        >
          {text}
        </p>
      )}
      {!!images?.length && (
        <div className="flex pt-small">
          <PastedImages images={images} />
        </div>
      )}
      {children}
    </Entry>
  );
  return wide ? (
    <div className="flex flex-col gap-small text-sm">
      {said}
      {wide}
    </div>
  ) : (
    <div className="text-sm">{said}</div>
  );
}

const quoteClass = tv({ base: 'flex min-w-0 gap-small text-xs text-muted' });
/** The comment a message is about: one gray line, after a bar (darker in the field). */
export function Quote({
  inField,
  className,
  children,
}: {
  inField?: boolean;
  className?: string;
  children: string;
}) {
  return (
    <span className={quoteClass({ className })}>
      <span aria-hidden className={barClass({ inField: !!inField })} />
      <span className="truncate">{children}</span>
    </span>
  );
}
const barClass = tv({
  base: 'w-0.5 flex-none',
  variants: { inField: { true: 'bg-muted', false: 'bg-border' } },
});

const tagClass = tv({
  base: 'w-fit max-w-full truncate rounded-[var(--pp-radius-mark)] px-tiny font-medium',
});
/** "@Nurse on night shift", in a message and in the field. */
export const ClientTag = ({ className, children }: { className?: string; children: string }) => (
  <span className={tagClass({ className })}>@{children}</span>
);

const linkClass = tv({
  base: 'w-fit cursor-pointer rounded-[var(--pp-radius-mark)] text-sm font-medium text-accent-soft-foreground outline-none hover:underline focus-visible:ring-2 focus-visible:ring-focus',
});
/** A link that acts inside the panel: "See them in Comments", "Show all". */
export const TextLink = ({
  className,
  onPress,
  children,
}: {
  className?: string;
  onPress: () => void;
  children: string;
}) => (
  <button type="button" onClick={onPress} className={linkClass({ className })}>
    {children}
  </button>
);
