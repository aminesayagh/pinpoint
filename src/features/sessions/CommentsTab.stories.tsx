// "Comments tab" (#184): the variations of the design (design/pinpoint.figcraft, the Comments tab
// board), in its sections, rows and order, to hold beside the design. The real tabs' line, list
// and + on fake sessions. The filter's menu open (T07) is a story of its own; the handle under the
// mouse (T09) and a card being moved (T10) are to try by hand, in T02 for example.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { i18n } from '#i18n';
import {
  AGENT,
  SCREEN,
  addAiAnswer,
  addChatMessage,
  addComment,
  claimComment,
  confirmIssue,
  createSession,
  db,
  listComments,
  listDrafts,
  saveUser,
  validateComment,
} from '@/lib/db';
import { FeedbackList } from '@/features/feedback/FeedbackList';
import { Capture } from '@/features/selection/Capture';
import { cn } from '@/components/ui';
import { useLive } from '@/lib/useLive';
import { connect } from '../../../.storybook/fakes';
import { SessionTabs } from './SessionTabs';

type Item = {
  text: string;
  /** Minutes ago. */
  ago: number;
  page?: 'Home';
  phone?: true;
  /** By Prices: validated, or still a draft. */
  ai?: 'validated' | 'draft';
  status?: 'unconfirmed' | 'sent';
};
type Spec = {
  code: string;
  label: string;
  items: Item[];
  /** Paused or ended: its comments are chosen; the ones not chosen, by their place. */
  ended?: true;
  unchosen?: number[];
  /** As high as the side panel: the comments scroll. */
  scrolls?: true;
};
type Section = { title: string; rows: Spec[][] };

const size: Item = { text: 'The size list hides the last sizes when I pick a delivery.', ago: 29 };
const pay: Item = { text: 'The Pay button is hard to see on my phone.', ago: 25 };
const back: Item = { text: "I can't go back to my cart from here.", ago: 12 };
const offer: Item = { text: 'The offer of last month is still shown.', ago: 8, page: 'Home' };
const photo: Item = { text: 'The photo is blurry when it opens.', ago: 5, page: 'Home' };
const fee: Item = { text: 'The delivery fee appears only on the last step.', ago: 0, ai: 'draft' };
const returns: Item = { text: '"Free returns" has no condition next to it.', ago: 0, ai: 'draft' };
const sent = (i: Item): Item => ({ ...i, status: 'sent' });
const three = [size, pay, back];
const toSend: Item[] = [size, pay, { ...fee, ago: 10, ai: 'validated' }];

const sections: Section[] = [
  {
    title: 'While the review is in progress',
    rows: [
      [
        { code: 'T01', label: 'no comments yet', items: [] },
        { code: 'T02', label: 'comments on one page', items: three },
        { code: 'T03', label: 'several pages', items: [...three, offer, photo] },
      ],
      [
        { code: 'T04', label: "with the agents' drafts", items: [size, fee, returns] },
        { code: 'T05', label: 'only drafts', items: [fee, returns] },
        { code: 'T06', label: 'one comment open', items: three },
      ],
    ],
  },
  {
    title: 'Organizing the list',
    rows: [
      [{ code: 'T08', label: 'by screen size', items: [size, { ...pay, phone: true }, offer] }],
    ],
  },
  {
    title: 'Paused or ended: choosing what is sent',
    rows: [
      [
        { code: 'T11', label: 'all chosen, as at the start', items: toSend, ended: true },
        { code: 'T12', label: 'some not chosen', items: toSend, ended: true, unchosen: [1] },
        { code: 'T13', label: 'drafts still to validate', items: [size, pay, fee], ended: true },
      ],
      [
        { code: 'T14', label: 'some already sent', items: [sent(size), sent(pay), back] },
        { code: 'T15', label: 'all sent', items: three.map(sent) },
        {
          code: 'T16',
          label: "we're not sure it was sent",
          items: [sent(size), { ...pay, status: 'unconfirmed' }, back],
        },
        { code: 'T17', label: 'no comments', items: [] },
      ].map((s) => ({ ...s, ended: true }) as Spec),
    ],
  },
];

/** Each variation's session, and its comments not chosen, by its code. */
const made: Record<string, { id: string; unchosen: string[] }> = {};

/** Makes a variation's session and comments, through the same steps as the extension. */
async function seed(s: Spec) {
  const session = await createSession({ name: s.code });
  const m = await addChatMessage({
    session_id: session.id,
    page_url: 'https://shop.example/checkout',
    screen: SCREEN.laptop,
  });
  const answer = await addAiAnswer({ chat_message_id: m.id, agent: AGENT.prices });
  const d = await db();
  const ids: string[] = [];
  let issue = 51;
  for (const [n, i] of s.items.entries()) {
    const { id } = await addComment({
      session_id: session.id,
      page_url: `https://shop.example/${i.page ? '' : 'checkout'}`,
      page_title: i.page ?? 'Checkout',
      metadata: {
        viewport_width: i.phone ? 390 : 1280,
        viewport_height: 800,
        ...(i.phone && { screen: 'phone' as const }),
      },
      ai_answer_id: i.ai && answer.id,
      content: { text: i.text },
    });
    ids.push(id);
    if (i.ai === 'validated') await validateComment(id);
    if (i.status) await claimComment(id, () => i.text);
    if (i.status === 'sent') {
      const key = `WEB-${issue++}`;
      await confirmIssue(id, key, `https://linear.app/shop/issue/${key}`);
    }
    // Listed by their time: two in the same millisecond would come in any order.
    const at = new Date(Date.now() - i.ago * 60_000 + n).toISOString();
    await d.put('comments', { ...(await d.get('comments', id))!, created_at: at });
  }
  made[s.code] = { id: session.id, unchosen: (s.unchosen ?? []).map((n) => ids[n]!) };
}

/** The tab as the session view gives it, read live, on the side panel's width. */
function Panel({ spec }: { spec: Spec }) {
  const { id, unchosen: first } = made[spec.code]!;
  const items = useLive(() => listComments(id), id).value;
  const drafts = useLive(() => listDrafts(id), id).value;
  const [unchosen, setUnchosen] = useState(new Set(first));
  const [filterSlot, setFilterSlot] = useState<HTMLElement | null>(null);
  const [addSlot, setAddSlot] = useState<HTMLElement | null>(null);
  const all = (items ?? []).filter((c) => c.status === 'draft').map((c) => c.id);
  return (
    <div
      className={cn(
        'flex min-h-100 flex-1 flex-col border border-border p-medium',
        spec.scrolls && 'h-180 flex-none',
      )}
    >
      {!spec.ended && <Capture sessionId={id} allowed addSlot={addSlot} />}
      <SessionTabs
        selected="comments"
        onSelect={() => {}}
        onFilterSlot={setFilterSlot}
        onAddSlot={setAddSlot}
        chat={null}
        comments={
          items && (
            <FeedbackList
              items={items}
              drafts={drafts}
              pins="none"
              filterSlot={filterSlot}
              select={
                spec.ended && {
                  checked: new Set(all.filter((c) => !unchosen.has(c))),
                  onChange: (next) => setUnchosen(new Set(all.filter((c) => !next.has(c)))),
                }
              }
            />
          )
        }
      />
    </div>
  );
}

function Board({ sections }: { sections: Section[] }) {
  return (
    <div className="flex flex-col gap-12 bg-background p-10 text-sm text-foreground">
      {sections.map((s) => (
        <section key={s.title} className="flex flex-col gap-6">
          <h2 className="text-xl font-medium">{s.title}</h2>
          {s.rows.map((row) => (
            <div key={row[0]!.code} className="grid grid-cols-[repeat(4,360px)] gap-8">
              {row.map((spec) => (
                <figure key={spec.code} data-testid={spec.code} className="flex flex-col gap-2">
                  <figcaption className="flex gap-1 text-xs">
                    <span className="font-semibold">{spec.code}</span>
                    <span className="text-muted">{spec.label}</span>
                  </figcaption>
                  <Panel spec={spec} />
                </figure>
              ))}
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}

const meta = {
  title: 'Side panel/Comments tab',
  component: Board,
  args: { sections },
  parameters: { layout: 'fullscreen' },
  beforeEach: async ({ args }) => {
    await connect();
    await saveUser({ id: 'me', name: 'Meriam Benali' });
    for (const s of args.sections.flatMap((x) => x.rows.flat())) await seed(s);
  },
} satisfies Meta<typeof Board>;
export default meta;
type Story = StoryObj<typeof meta>;

const inside = (code: string) =>
  within(document.querySelector<HTMLElement>(`[data-testid="${code}"]`)!);
const openFilter = async (code: string) =>
  userEvent.click(await inside(code).findByRole('button', { name: i18n.t('list.groupSortLong') }));

/** Every variation at once. The play opens a comment (T06) and groups by screen size (T08). */
export const AllVariations: Story = {
  play: async () => {
    const add = { name: i18n.t('capture.add') };
    const filter = { name: i18n.t('list.groupSortLong') };
    // Empty: + alone while in progress; nothing once ended, and a text that doesn't name +.
    await inside('T01').findByText(i18n.t('list.empty'));
    await inside('T01').findByRole('button', add);
    await expect(inside('T01').queryByRole('button', filter)).toBeNull();
    await inside('T17').findByText(i18n.t('list.emptyEnded'));
    await expect(inside('T17').queryAllByRole('button')).toHaveLength(0);
    // Ended with comments: the filter, no +.
    await inside('T11').findByRole('button', filter);
    await expect(inside('T11').queryByRole('button', add)).toBeNull();

    await userEvent.click(
      await inside('T06').findByRole('button', { name: i18n.t('list.open', [pay.text]) }),
    );
    await openFilter('T08');
    await userEvent.click(
      await within(document.body).findByRole('menuitem', { name: i18n.t('toolkit.screenSize') }),
    );
    // The groups bear the toolkit's names.
    await inside('T08').findByText(i18n.t('toolkit.laptop'));
    await inside('T08').findByText(i18n.t('toolkit.phone'));
    await waitFor(() => expect(within(document.body).queryByRole('menu')).toBeNull());
  },
};

export const T07FilterMenu: Story = {
  name: "T07 the filter's menu open",
  args: {
    sections: [
      {
        title: 'Organizing the list',
        rows: [[{ code: 'T07', label: "the filter's menu open", items: three }]],
      },
    ],
  },
  play: async () => {
    await openFilter('T07');
    await within(document.body).findByRole('menuitem', { name: i18n.t('list.position') });
  },
};

/** To see how it holds (the Performance tab). */
export const AHundredComments: Story = {
  args: {
    sections: [
      {
        title: 'A long review',
        rows: [
          [
            {
              code: 'T03',
              label: '100 comments',
              scrolls: true,
              items: Array.from({ length: 100 }, (_, n) => ({
                ...[size, pay, back, offer, photo][n % 5]!,
                text: `${n + 1}. ${[size, pay, back, offer, photo][n % 5]!.text}`,
                ago: 200 - n,
              })),
            },
          ],
        ],
      },
    ],
  },
};
