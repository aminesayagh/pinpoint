// What the chat's stories share: the reviewer, their clients, a story and its problems.
import type { PlanComment, Step } from '@/features/chat/StoryCard';
import { FACES } from '@/features/chat/faces';
import type { Client } from '@/features/chat/Message';

export const now = () => new Date().toISOString();
export const meriam = { name: 'Meriam Benali' };

const client = (id: string, name: string, who: string, leaves: string, face: number): Client => ({
  id,
  name,
  who,
  leaves,
  picture: FACES[face - 1],
});
export const nurse = client(
  'nurse',
  'Nurse on night shift',
  'A nurse who works at night',
  'Not knowing when it arrives',
  6,
);
export const clients: Client[] = [
  nurse,
  client('first', 'First-time customer', 'Never used this site', 'Having to create an account', 4),
  client('careful', 'Careful buyer', 'Compares before paying', 'A price that changes', 11),
];
export const manyClients: Client[] = [
  ...clients,
  client('student', 'Student on a budget', 'Looks for the lowest price', 'A delivery fee', 10),
  client(
    'parent',
    'Parent buying for three children before school starts',
    'Wants everything in one order, delivered on the same day',
    'Two deliveries',
    3,
  ),
  client('gift', 'Someone buying a gift', "Doesn't know the size", 'No way to change it', 5),
];

export const LONG =
  "I wear a 42, but I can only choose S, M or L. I don't know which one is mine, so I almost left.";
export const comment = (text: string, more: Partial<PlanComment> = {}): PlanComment => ({
  id: text,
  text,
  ...more,
});
export const problems = {
  size: comment(LONG),
  guide: comment("The size guide doesn't open."),
  cart: comment('I almost missed the link to the cart.'),
  address: comment('I had to type my address twice.'),
  fee: comment("Delivery was free, now it's 9,90 €."),
};

const NAMES = [
  'Open the running shoes',
  'Choose a size',
  'Add to the cart',
  'Fill in my details',
  'Reach the payment',
];
/** The five steps; `state` and what follows given by place, done without. */
export const plan = (more: (Partial<Step> | undefined)[] = []): Step[] =>
  NAMES.map((name, i) => ({ id: name, name, state: 'done', ...more[i] }));
/** The plan with its five problems, each changed by `change`. */
export const withProblems = (change: (c: PlanComment) => PlanComment = (c) => c) => {
  const p = problems;
  return plan([
    undefined,
    { comments: [change(p.size), change(p.guide)] },
    { comments: [change(p.cart)] },
    { comments: [change(p.address)] },
    { comments: [change(p.fee)] },
  ]);
};
