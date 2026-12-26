// What the reviewer can click instead of writing (design: Proposals, P01 to P05), under a message
// of the AI or of a client: sentences, or their clients. Gone once they answer.
import type { ReactNode } from 'react';
import { Button } from 'react-aria-components';
import { ClientRow } from './ClientList';
import type { Client } from './Message';

const row =
  'w-full cursor-pointer rounded-field bg-surface text-left text-sm outline-none data-focus-visible:ring-2 data-focus-visible:ring-focus data-hovered:bg-default';

export const Proposals = ({ children }: { children: ReactNode }) => (
  <div className="flex flex-col gap-small pt-1.5">{children}</div>
);

/** A sentence: it becomes the reviewer's message. Never cut: a long one takes two lines. */
export const Proposal = ({ children, onPress }: { children: string; onPress: () => void }) => (
  <Button onPress={onPress} className={`${row} px-medium py-2.5`}>
    {children}
  </Button>
);

/** One of the reviewer's clients; without one, "New client". */
export const ClientProposal = ({ client, onPress }: { client?: Client; onPress: () => void }) => (
  <Button onPress={onPress} className={row}>
    <ClientRow client={client} />
  </Button>
);
