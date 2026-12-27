// The chat's parts together, to try before they are wired (#184): every answer here is written in
// advance, nothing calls the AI and nothing is saved.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { i18n } from '#i18n';
import { SessionTabs } from '@/features/sessions/SessionTabs';
import { useImageInput } from '@/features/feedback/PastedImages';
import {
  clients as known,
  LONG,
  meriam,
  now,
  plan,
  withProblems,
} from '../../../.storybook/chatFakes';
import { ClientCard, type ClientLine } from './ClientCard';
import { nextFace } from './faces';
import { Message, TextLink, type Client, type Speaker } from './Message';
import { MessageField } from './MessageField';
import { ClientMenu } from './ObjectMenu';
import { OnlyPage, PageDivider, PageFilter } from './Pages';
import { ClientProposal, Proposal, Proposals } from './Proposals';
import { StoryCard, type Step } from './StoryCard';

type Said = {
  id: string;
  page: string;
  at: string;
  from: 'me' | 'ai' | Client;
  text?: string;
  tone?: 'muted';
  tag?: string;
  quote?: string;
  images?: Blob[];
  link?: boolean;
  /** What can be clicked under it, while it is the last message. */
  offers?: 'start' | 'clients' | 'stories';
  card?: boolean;
  steps?: Step[];
  /** With steps: what the client came to do. */
  story?: string;
  ended?: boolean;
};
const PAGES = ['Checkout', 'Cart'];
const START = [
  'Find problems on this page',
  'Describe one of my clients',
  'See a client use my site',
];
const STORIES = [
  'Buy running shoes in size 42',
  'Return a pair of shoes',
  'Find the delivery price',
];
/** Run in an earlier review: in the list of stories, not in this chat. */
const EARLIER: Said = {
  id: 'earlier',
  page: PAGES[0]!,
  at: new Date(Date.now() - 8 * 86_400_000).toISOString(),
  from: known[2]!,
  story: STORIES[2]!,
  text: 'Nothing got in my way.',
  steps: plan(),
  ended: true,
};
const FIVE = '5 things got in my way.';
const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

/** What was said before: `n` questions with their answers, a plan every tenth. */
const before = (n: number): Said[] =>
  Array.from({ length: n }, (_, i): Said[] => {
    const at = now();
    const page = PAGES[Math.floor(i / 10) % PAGES.length]!;
    return [
      {
        id: `q${i}`,
        page,
        at,
        from: 'me',
        text: i % 10 ? 'Is the delivery fee right?' : STORIES[0],
      },
      i % 10
        ? { id: `a${i}`, page, at, from: 'ai', text: '3 wrong prices on this page.', link: true }
        : {
            id: `a${i}`,
            page,
            at,
            from: known[0]!,
            story: STORIES[0]!,
            text: FIVE,
            steps: withProblems(),
            ended: true,
          },
    ];
  }).flat();

function Conversation({ pace = 900, past = 0 }: { pace?: number; past?: number }) {
  const [page, setPage] = useState(PAGES[0]!);
  const [only, setOnly] = useState<string>();
  const [tab, setTab] = useState<'comments' | 'chat'>('chat');
  const [clients, setClients] = useState(known);
  const [text, setText] = useState('');
  const [tagged, setTagged] = useState<Client>();
  const [open, setOpen] = useState<string>();
  const [editing, setEditing] = useState<{ id: string; line: ClientLine }>();
  const [running, setRunning] = useState<string>();
  const stopped = useRef(false);
  const describing = useRef(false);
  const images = useImageInput();
  const bottom = useRef<HTMLDivElement>(null);
  const chat = useRef<HTMLDivElement>(null);
  const [earlier, setEarlier] = useState([EARLIER]);
  const [said, setSaid] = useState<Said[]>(() => [
    ...before(past),
    {
      id: 'welcome',
      page: PAGES[0]!,
      at: now(),
      from: 'ai',
      text: 'Hi! What do you want to do? When you ask, I see this page.',
      offers: 'start',
    },
  ]);
  useEffect(() => void bottom.current?.scrollIntoView({ block: 'end' }), [said.length, tab]);

  const say = (m: Omit<Said, 'id' | 'page' | 'at'>) => {
    const id = crypto.randomUUID();
    setSaid((all) => [...all, { id, page, at: now(), ...m }]);
    return id;
  };
  const change = (id: string, more: Partial<Said>) =>
    setSaid((all) => all.map((m) => (m.id === id ? { ...m, ...more } : m)));

  async function run(id: string, again: boolean) {
    stopped.current = false;
    setRunning(id);
    setOpen(undefined);
    const all = withProblems((c) =>
      !again ? c : c.id === LONG ? { ...c, validated: true } : { ...c, gone: true },
    );
    for (let i = 0; i <= all.length; i++) {
      change(id, {
        text: undefined,
        ended: false,
        steps: all.map((s, n) =>
          n < i
            ? s
            : {
                ...s,
                comments: undefined,
                state: n === i ? 'doing' : 'todo',
                note: n === i ? 'Looking at the page…' : undefined,
              },
        ),
      });
      if (i < all.length) await wait(pace);
      if (stopped.current) {
        change(id, {
          ended: true,
          text: `You stopped me at “${all[Math.min(i, 4)]!.name}”.`,
          steps: all.map((s, n) => (n < i ? s : { ...s, comments: undefined, state: 'todo' })),
        });
        return setRunning(undefined);
      }
    }
    change(id, { ended: true, text: again ? '1 thing is still in my way.' : FIVE });
    setRunning(undefined);
  }
  const story = (client: Client, text: string) =>
    void run(say({ from: client, story: text, steps: plan() }), false);
  /** Goes up to the plan; one of an earlier review comes at the bottom, under its sentence. */
  function show(id: string) {
    setOnly(undefined);
    const old = earlier.find((m) => m.id === id);
    if (old && !said.includes(old)) {
      say({ from: 'me', text: old.story });
      setSaid((all) => [...all, old]);
      return setEarlier((all) => all.filter((m) => m !== old));
    }
    requestAnimationFrame(() =>
      chat.current
        ?.querySelector(`[data-said="${id}"]`)
        ?.scrollIntoView({ block: 'start', behavior: 'smooth' }),
    );
  }

  async function answer(asked: string, to?: Client, quote?: string) {
    const last = said.at(-1);
    const client = to ?? (typeof last?.from === 'object' && last.offers ? last.from : undefined);
    if (quote) {
      const nurse = said.find((m) => m.steps && typeof m.from === 'object')!.from as Client;
      const id = say({ from: nurse, tone: 'muted', text: 'Thinking…' });
      await wait(pace);
      return change(id, {
        tone: undefined,
        text: 'I expected to see 42 in the list, as on my shoes.',
      });
    }
    if (client) return story(client, asked);
    if (describing.current) {
      describing.current = false;
      const id = say({ from: 'ai', tone: 'muted', text: 'Writing your client…' });
      await wait(pace);
      const made: Client = {
        id: crypto.randomUUID(),
        name: 'Busy shop owner',
        who: asked,
        leaves: 'Losing time',
        picture: nextFace(clients.map((c) => c.picture)),
      };
      setClients((all) => [...all, made]);
      return change(id, {
        from: made,
        tone: undefined,
        card: true,
        text: 'What should I come to do on this site?',
        offers: 'stories',
      });
    }
    if (asked === START[1]) {
      describing.current = true;
      return say({ from: 'ai', text: 'Who is this client? Describe them in your own words.' });
    }
    if (asked === START[2]) return say({ from: 'ai', text: 'Who does it?', offers: 'clients' });
    const id = say({ from: 'ai', tone: 'muted', text: i18n.t('chat.checking') });
    await wait(pace);
    change(id, { tone: undefined, text: '3 wrong prices on this page.', link: true });
  }
  function send(words: string, to = tagged) {
    say({ from: 'me', text: words, tag: to?.name, quote: open, images: images.images });
    void answer(words, to, open);
    setText('');
    setTagged(undefined);
    setOpen(undefined);
    images.reset([]);
  }

  const last = said.at(-1)!;
  const offers = (m: Said): ReactNode =>
    m === last &&
    m.offers &&
    editing?.id !== m.id && (
      <Proposals>
        {m.offers === 'clients' ? (
          <>
            {clients.map((c) => (
              <ClientProposal
                key={c.id}
                client={c}
                onPress={() => {
                  say({ from: 'me', text: c.name });
                  say({
                    from: c,
                    text: 'What should I come to do on this site?',
                    offers: 'stories',
                  });
                }}
              />
            ))}
            <ClientProposal onPress={() => send(START[1]!)} />
          </>
        ) : (
          (m.offers === 'start' ? START : STORIES).map((t) => (
            <Proposal key={t} onPress={() => send(t)}>
              {t}
            </Proposal>
          ))
        )}
      </Proposals>
    );

  const row = (m: Said) => {
    const client =
      typeof m.from === 'object'
        ? (clients.find((c) => c.id === (m.from as Client).id) ?? m.from)
        : undefined;
    const from: Speaker = client ? { client } : m.from === 'ai' ? 'ai' : { user: meriam };
    const correcting = editing?.id === m.id;
    return (
      <Message
        key={m.id}
        from={from}
        at={m.tone ? undefined : m.at}
        tone={m.tone}
        tag={m.tag}
        quote={m.quote}
        images={m.images}
        text={correcting ? undefined : m.text}
        onPicture={
          client && m.card
            ? (picture) =>
                setClients(clients.map((c) => (c.id === client.id ? { ...c, picture } : c)))
            : undefined
        }
        menu={
          client &&
          m.card &&
          !correcting && (
            <ClientMenu
              onEdit={() => setEditing({ id: m.id, line: 'name' })}
              onDelete={() => {
                setClients(clients.filter((c) => c.id !== client.id));
                setSaid(said.filter((x) => x.id !== m.id));
              }}
            />
          )
        }
        card={
          client &&
          m.card && (
            <ClientCard
              client={client}
              editing={correcting ? editing.line : undefined}
              onEditing={(line) => setEditing(line && { id: m.id, line })}
              onSave={(line, value) =>
                setClients(clients.map((c) => (c.id === client.id ? { ...c, [line]: value } : c)))
              }
            />
          )
        }
        wide={
          m.steps && (
            <StoryCard
              steps={m.steps}
              open={open}
              onOpen={setOpen}
              onSee={() => setTab('comments')}
              onValidate={(id) =>
                change(m.id, {
                  steps: m.steps!.map((s) => ({
                    ...s,
                    comments: s.comments?.map((c) => (c.id === id ? { ...c, validated: true } : c)),
                  })),
                })
              }
              actions={
                m.ended
                  ? {
                      onRunAgain: () => void run(m.id, true),
                      onEdit: () => {
                        setTagged(client);
                        setText(m.story!);
                      },
                      onDelete: () => setSaid(said.filter((x) => x.id !== m.id)),
                    }
                  : undefined
              }
            />
          )
        }
      >
        {m.link && <TextLink onPress={() => setTab('comments')}>{i18n.t('chat.seeThem')}</TextLink>}
        {offers(m)}
      </Message>
    );
  };

  const seen = PAGES.filter((p) => said.some((m) => m.page === p));
  return (
    <div className="flex flex-col gap-large">
      <button
        type="button"
        className="self-start text-sm underline"
        onClick={() => setPage(PAGES[(PAGES.indexOf(page) + 1) % PAGES.length]!)}
      >
        She is on: {page}. Go to the other page
      </button>
      <div className="flex h-180 w-90 flex-col border border-border bg-background">
        <div className="flex min-h-0 flex-1 flex-col px-medium pt-small">
          <SessionTabs
            selected={tab}
            onSelect={(t) => setTab(t as typeof tab)}
            onFilterSlot={() => {}}
            chatActions={
              <PageFilter
                pages={seen.map((p) => ({ id: p, name: p }))}
                only={only}
                onOnly={setOnly}
              />
            }
            comments={<p className="text-sm text-muted">The Comments tab opens here.</p>}
            chat={
              <div ref={chat} className="flex flex-col gap-large">
                {only && <OnlyPage name={only} onAll={() => setOnly(undefined)} />}
                {said.map((m, i) =>
                  only && m.page !== only ? null : (
                    <div
                      key={m.id}
                      // A story's sentence is the message before its plan.
                      data-said={said[i + 1]?.story ? said[i + 1]!.id : undefined}
                      className="flex scroll-mt-small flex-col gap-large"
                    >
                      {!only && m.page !== said[i - 1]?.page && <PageDivider name={m.page} />}
                      {row(m)}
                    </div>
                  ),
                )}
                <div ref={bottom} />
              </div>
            }
          />
        </div>
        {tab === 'chat' && (
          <div className="bg-surface p-medium">
            <MessageField
              text={text}
              setText={setText}
              images={images}
              clients={clients}
              tagged={tagged}
              onTag={setTagged}
              onNewClient={() => send(START[1]!)}
              stories={[...said, ...earlier]
                .filter((m) => m.story && m.page === page)
                .map((m) => ({
                  id: m.id,
                  text: m.story!,
                  client: m.from as Client,
                  at: m.at,
                  running: m.id === running,
                }))
                .sort((a, b) => b.at.localeCompare(a.at))}
              onStory={show}
              onNewStory={() => say({ from: 'ai', text: 'Who does it?', offers: 'clients' })}
              asked={
                last.offers === 'stories'
                  ? 'client'
                  : last.text?.startsWith('Who is this client') // the AI's question
                    ? 'ai'
                    : undefined
              }
              quote={open}
              onDetach={() => setOpen(undefined)}
              onSend={() => send(text.trim())}
              onStop={running ? () => (stopped.current = true) : undefined}
            />
          </div>
        )}
      </div>
    </div>
  );
}

const meta = {
  title: 'Chat/8 Try it',
  component: Conversation,
} satisfies Meta<typeof Conversation>;
export default meta;
type Story = StoryObj<typeof meta>;

export const TryIt: Story = {};

/** 100 questions and answers, 10 plans among them: to see how it holds (the Performance tab). */
export const ALongChat: Story = { args: { past: 100 } };

/** The whole way: a client described, their story run, a comment validated and asked about. */
export const TheWholeWay: Story = {
  args: { pace: 30 },
  play: async ({ canvas }) => {
    const click = async (name: string | RegExp) =>
      userEvent.click(await canvas.findByRole('button', { name }));
    await click(START[1]!);
    await userEvent.type(
      await canvas.findByPlaceholderText(i18n.t('chat.answer')),
      'Runs a shop alone{Enter}',
    );
    await click(STORIES[0]!);
    await canvas.findByText(FIVE);
    await click(LONG);
    await click(i18n.t('list.validateIt', [LONG]));
    await userEvent.type(
      canvas.getByPlaceholderText(i18n.t('chat.askClient')),
      'What did you expect?{Enter}',
    );
    await canvas.findByText(/^I expected to see 42/);
    // Run again: the same card, what is gone is gray.
    await userEvent.click(canvas.getAllByRole('button', { name: i18n.t('common.more') }).at(-1)!);
    await userEvent.click(
      await within(document.body).findByRole('menuitem', { name: i18n.t('story.runAgain') }),
    );
    await canvas.findByText('1 thing is still in my way.');
    await waitFor(() => expect(canvas.getAllByRole('article')).toHaveLength(1));
    // What was validated in the first run stays in view after the second.
    await expect(canvas.getByRole('button', { name: LONG })).toBeVisible();
  },
};

/** From the stories icon: one of an earlier review comes at the bottom, once; then a new one. */
export const AStoryAgain: Story = {
  args: { pace: 30 },
  play: async ({ canvas }) => {
    const body = within(document.body);
    const open = async () =>
      userEvent.click(await canvas.findByRole('button', { name: i18n.t('chat.stories') }));
    const pick = async (name: RegExp) =>
      userEvent.click(await body.findByRole('menuitem', { name }));
    await open();
    await pick(new RegExp(STORIES[2]!));
    await canvas.findByText('Nothing got in my way.');
    await waitFor(() => expect(body.queryByRole('menu')).toBeNull());
    await open();
    await pick(new RegExp(STORIES[2]!));
    await waitFor(() => expect(body.queryByRole('menu')).toBeNull());
    await expect(canvas.getAllByRole('article')).toHaveLength(1);
    await open();
    await pick(new RegExp(i18n.t('story.new')));
    await userEvent.click(await canvas.findByRole('button', { name: /First-time customer/ }));
    await userEvent.click(await canvas.findByRole('button', { name: STORIES[1]! }));
    await canvas.findByText(FIVE);
    await waitFor(() => expect(body.queryByRole('menu')).toBeNull());
    await open();
    await waitFor(() => expect(body.getAllByRole('menuitem')).toHaveLength(3));
  },
};
