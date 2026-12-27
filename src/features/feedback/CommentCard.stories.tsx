// "Comment card" (#184): every card of the design (design/pinpoint.figcraft, the Comment card
// board), in its sections, rows and order, 328 px wide under its code, to hold beside the design.
// The real card (CommentRow) on fake data made through the database's own steps (validate, claim,
// confirm). C58 to C61 (after Run again) are left out: that feature isn't built yet (#191).
// A menu or a tooltip opens one at a time: C52 to C57 and C66 are stories of their own.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, mocked, userEvent, waitFor, within } from 'storybook/test';
import { i18n } from '#i18n';
import { useTeamMembers } from '@/features/board/useMentions';
import {
  AGENT,
  AI_ANSWER_STATUS,
  SCREEN,
  addAiAnswer,
  addChatMessage,
  addComment,
  claimComment,
  confirmIssue,
  createSession,
  db,
  getComment,
  getMedia,
  listCommentImages,
  MEDIA_TYPE,
  saveUser,
  setAiAnswer,
  validateComment,
  type CommentView,
} from '@/lib/db';
import { useLive } from '@/lib/useLive';
import { shortDate } from '@/lib/time';
import { connect, members, picture } from '../../../.storybook/fakes';
import { CommentRow } from './FeedbackList';

const ME = 'The size list hides the last sizes when I pick a delivery.';
const FEE = 'The delivery fee appears only on the last step.';
const WHY = 'Customers see a higher total than they expected, and may leave.';
const ANSWERS = {
  me: 'Same on mobile.',
  ask: 'Is it on every delivery?',
  ai: 'Yes: €9.90 on each of the three choices.',
};

/** A card of the design: who wrote it, where it is, what it holds, and how it is shown. */
type Spec = {
  code: string;
  label: string;
  ai?: boolean;
  /** An AI draft, not validated yet. */
  draft?: boolean;
  status?: 'unconfirmed' | 'sent';
  /** Two images and a video; or this many images. */
  media?: true | number;
  /** With a number of images: the automatic screenshot too, first. */
  shot?: boolean;
  answers?: (keyof typeof ANSWERS | 'me+images')[];
  open?: boolean;
  /** Edited from the start: the comment, or its first answer. */
  edit?: 'comment' | 'answer';
  /** The ended session: chosen or not; an AI draft gets its checkbox alone. */
  chosen?: boolean;
  /** Its page can't show it (Show on the page, disabled). */
  pageGone?: boolean;
  /** When it was written, in local time, against the story's fixed clock (C67 to C73). */
  at?: string;
};
type Section = { title: string; rows: Spec[][] };

const sections: Section[] = [
  {
    title: 'Who wrote it, its status, closed or open',
    rows: [
      ...(['not sent', 'being sent', 'sent'] as const).map((s) =>
        cards('me', s, {
          status: s === 'being sent' ? 'unconfirmed' : s === 'sent' ? 'sent' : undefined,
        }),
      ),
      ...(['draft', 'not sent', 'being sent', 'sent'] as const).map((s) =>
        cards('AI', s, {
          ai: true,
          draft: s === 'draft',
          status: s === 'being sent' ? 'unconfirmed' : s === 'sent' ? 'sent' : undefined,
        }),
      ),
      [
        { code: 'C62', label: 'more than four images: at the start', media: 6, open: true },
        { code: 'C64', label: 'after a click on the right', media: 6, open: true },
        { code: 'C65', label: 'at the last image', media: 6, open: true },
      ],
    ],
  },
  {
    title: 'With answers',
    rows: [
      [
        { code: 'C29', label: 'me, not sent', answers: ['me'], open: true },
        { code: 'C30', label: 'AI, not sent', ai: true, answers: ['ask', 'ai'], open: true },
        { code: 'C63', label: 'an answer with images', answers: ['me+images'], open: true },
      ],
      [
        {
          code: 'C31',
          label: 'me, being sent',
          status: 'unconfirmed',
          answers: ['me'],
          open: true,
        },
        {
          code: 'C32',
          label: 'AI, being sent',
          ai: true,
          status: 'unconfirmed',
          answers: ['ask', 'ai'],
          open: true,
        },
      ],
      [
        { code: 'C33', label: 'me, sent', status: 'sent', answers: ['me'], open: true },
        {
          code: 'C34',
          label: 'AI, sent',
          ai: true,
          status: 'sent',
          answers: ['ask', 'ai'],
          open: true,
        },
      ],
    ],
  },
  {
    title: 'While writing',
    rows: [
      [
        { code: 'C35', label: 'edit the text', edit: 'comment' },
        { code: 'C36', label: 'edit the text and images', media: 2, edit: 'comment' },
        { code: 'C37', label: 'edit, with answers', answers: ['me'], edit: 'comment' },
        { code: 'C38', label: 'the save failed', edit: 'comment' },
      ],
      [
        { code: 'C39', label: 'edit my answer', answers: ['me'], edit: 'answer' },
        { code: 'C40', label: 'write a reply', open: true },
        { code: 'C41', label: 'reply with images', open: true },
      ],
    ],
  },
  {
    title: 'Ended session: choose what is sent',
    rows: [
      [
        { code: 'C42', label: 'me, not chosen, closed', chosen: false },
        { code: 'C43', label: 'me, chosen, closed', chosen: true },
        { code: 'C44', label: 'me, not chosen, open', chosen: false, open: true },
        { code: 'C45', label: 'me, chosen, open', chosen: true, open: true },
      ],
      [
        { code: 'C46', label: 'AI, not chosen, closed', ai: true, chosen: false },
        { code: 'C47', label: 'AI, chosen, closed', ai: true, chosen: true },
        { code: 'C48', label: 'AI, not chosen, open', ai: true, chosen: false, open: true },
        { code: 'C49', label: 'AI, chosen, open', ai: true, chosen: true, open: true },
      ],
      [
        {
          code: 'C50',
          label: 'AI draft, closed: choosing it validates it',
          ai: true,
          draft: true,
          chosen: false,
        },
        {
          code: 'C51',
          label: 'AI draft, open: choosing it validates it',
          ai: true,
          draft: true,
          chosen: false,
          open: true,
        },
      ],
    ],
  },
];

/** The design's four cards of one status: closed and open, with text only or with media. */
function cards(who: 'me' | 'AI', status: string, spec: Partial<Spec>): Spec[] {
  const first = who === 'me' ? 1 : 13;
  const n = { 'not sent': 0, 'being sent': 1, sent: 2, draft: 0 }[status]!;
  const base = first + (who === 'AI' && status !== 'draft' ? n + 1 : n) * 4;
  return [false, true].flatMap((open, o) =>
    [false, true].map((media, m) => ({
      ...spec,
      code: `C${String(base + o * 2 + m).padStart(2, '0')}`,
      label: `${who}, ${status}, ${open ? 'open' : 'closed'}, ${media ? 'images' : 'text'}`,
      open,
      media: media || undefined,
    })),
  );
}

/** Each card's comment, and its first answer's, by its code. */
const made: Record<string, { id: string; answer?: string }> = {};

const page = {
  page_url: 'https://shop.example/checkout',
  page_title: 'Checkout',
  metadata: { viewport_width: 1280, viewport_height: 800 },
};
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

/** Makes every card's comment, through the same steps as the extension. */
async function seed(all: Spec[]) {
  await connect();
  // The reviewer of the design: a first name shown, initials from the whole name.
  await saveUser({ id: 'me', name: 'Meriam Benali' });
  const session = await createSession({ name: 'Checkout review' });
  const m = await addChatMessage({
    session_id: session.id,
    page_url: page.page_url,
    screen: SCREEN.laptop,
  });
  const answer = await addAiAnswer({ chat_message_id: m.id, agent: AGENT.prices });
  // Six pictures, drawn once: a comment's own are each a different one, by a shade no one sees.
  const pictures = await Promise.all(
    Array.from({ length: 6 }, (_, i) => picture(`oklch(${0.87 - i / 1000} 0 0)`, 96, 96)),
  );
  const gray = (i: number) => pictures[i]!;
  const d = await db();
  const age = async (id: string, minutes: number) => {
    const c = (await d.get('comments', id))!;
    await d.put('comments', { ...c, created_at: ago(minutes) });
  };
  for (const s of all) {
    const media =
      s.media === true
        ? { shot: gray(0), images: [gray(1), gray(2)], video: new Blob(['x']) }
        : {
            shot: s.shot ? gray(0) : undefined,
            images: Array.from({ length: s.media ?? 0 }, (_, i) => gray(i + (s.shot ? 1 : 0))),
          };
    const c = await addComment(
      {
        ...page,
        session_id: session.id,
        ai_answer_id: s.ai ? answer.id : undefined,
        content: s.ai ? { text: FEE, why_it_matters: WHY } : { text: ME },
      },
      media.shot,
      undefined,
      media.images,
      'video' in media ? media.video : undefined,
    );
    made[s.code] = { id: c.id };
    for (const [i, a] of (s.answers ?? []).entries()) {
      const x = await addComment(
        {
          ...page,
          session_id: session.id,
          parent_comment_id: c.id,
          ai_answer_id: a === 'ai' ? answer.id : undefined,
          content: { text: a === 'me+images' ? ANSWERS.me : ANSWERS[a] },
        },
        undefined,
        undefined,
        a === 'me+images' ? [gray(3), gray(4)] : [],
      );
      made[s.code]!.answer ??= x.id;
      // In their order, five minutes ago: not on the minute, or the picture says 4 or 5.
      await age(x.id, 5.5 - i / 100);
    }
    if (s.ai && !s.draft) await validateComment(c.id);
    if (s.status) await claimComment(c.id, () => FEE);
    if (s.status === 'sent')
      await confirmIssue(c.id, 'WEB-51', 'https://linear.app/shop/issue/WEB-51');
    if (s.at)
      await d.put('comments', {
        ...(await d.get('comments', c.id))!,
        created_at: new Date(s.at).toISOString(),
      });
    else await age(c.id, s.ai ? 5 : 29);
  }
  await setAiAnswer(answer.id, { status: AI_ANSWER_STATUS.answered });
}

/** One card, read live; `frozen` keeps the first one read (C38: its comment goes, the card stays). */
function Card({ spec, frozen }: { spec: Spec; frozen?: boolean }) {
  const ids = made[spec.code]!;
  const live = useLive(() => getComment(ids.id), ids.id).value;
  const [first, setFirst] = useState<CommentView>();
  if (frozen && live && !first) setFirst(live);
  const c = frozen ? (first ?? live) : live;
  if (!c) return null;
  return (
    <CommentRow
      comment={c}
      onShow={spec.pageGone ? false : () => {}}
      startOpen={spec.open}
      startEditing={spec.edit && (spec.edit === 'answer' ? ids.answer : ids.id)}
      check={
        spec.chosen === undefined || spec.draft
          ? undefined
          : { on: spec.chosen, onChange: () => {} }
      }
      ended={spec.chosen !== undefined}
    />
  );
}

/** The design's board: each section's title, then its rows of cards, 4 per row, 328 px wide. */
function Board({ sections }: { sections: Section[] }) {
  return (
    <div className="flex flex-col gap-12 bg-background p-10 text-sm text-foreground">
      {sections.map((s) => (
        <section key={s.title} className="flex flex-col gap-6">
          <h2 className="text-xl font-medium">{s.title}</h2>
          {s.rows.map((row) => (
            <div key={row[0]!.code} className="grid grid-cols-[repeat(4,328px)] items-start gap-8">
              {row.map((spec) => (
                <figure key={spec.code} data-testid={spec.code} className="flex flex-col gap-2">
                  <figcaption className="flex gap-1 text-xs">
                    <span className="font-semibold">{spec.code}</span>
                    <span className="text-muted">{spec.label}</span>
                  </figcaption>
                  <Card spec={spec} frozen={spec.code === 'C38'} />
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
  title: 'Comment card',
  component: Board,
  args: { sections },
  parameters: { layout: 'fullscreen' },
  beforeEach: async ({ args }) => {
    mocked(useTeamMembers).mockReturnValue(members);
    await seed(args.sections.flatMap((s) => s.rows.flat()));
  },
} satisfies Meta<typeof Board>;
export default meta;
type Story = StoryObj<typeof meta>;

const card = (code: string) =>
  within(document.querySelector<HTMLElement>(`[data-testid="${code}"]`)!);
const press = (code: string, name: string) =>
  card(code)
    .findAllByRole('button', { name })
    .then(([b]) => userEvent.click(b!));

/**
 * Every card at once. The play brings the few states a click makes: the strip moved (C64, C65),
 * a reply written (C40, C41), and a save that failed (C38: its comment is gone meanwhile).
 */
export const AllVariations: Story = {
  play: async () => {
    // Some sixty comments and their images are read first.
    await waitFor(() => expect(document.querySelector('[data-testid="C65"] li')).not.toBeNull(), {
      timeout: 15_000,
    });
    await press('C64', i18n.t('images.next'));
    await press('C65', i18n.t('images.next'));
    await press('C65', i18n.t('images.next'));
    // Pasted in one step: typed letter by letter, the cards were unfinished for seconds.
    for (const code of ['C40', 'C41']) {
      await userEvent.click(
        await card(code).findByRole('textbox', { name: i18n.t('field.reply') }),
      );
      await userEvent.paste(ANSWERS.me);
    }
    const files = await Promise.all(
      [0, 1].map(
        async (i) =>
          new File([await picture('oklch(0.8711 0.0055 286.29)', 96, 96)], `${i}.png`, {
            type: 'image/png',
          }),
      ),
    );
    await userEvent.upload(
      document.querySelector<HTMLInputElement>('[data-testid="C41"] input[type="file"]')!,
      files,
    );
    await (await db()).delete('comments', made.C38!.id);
    await press('C38', i18n.t('common.save'));
    await card('C38').findByRole('alert');
  },
};

/** A single card, for a menu or a tooltip. */
const one = (spec: Spec): Section[] => [{ title: 'Its menu open', rows: [[spec]] }];
const more = i18n.t('common.more');

export const C52MyComment: Story = {
  name: 'C52 my comment',
  args: { sections: one({ code: 'C52', label: 'my comment' }) },
  play: () => press('C52', more),
};

export const C53ByAI: Story = {
  name: 'C53 a comment by AI',
  args: { sections: one({ code: 'C53', label: 'a comment by AI', ai: true }) },
  play: () => press('C53', more),
};

export const C54PageGone: Story = {
  name: 'C54 its page is gone',
  args: { sections: one({ code: 'C54', label: 'its page is gone', pageGone: true }) },
  play: () => press('C54', more),
};

export const C55AfterDelete: Story = {
  name: 'C55 after Delete',
  args: { sections: one({ code: 'C55', label: 'after Delete' }) },
  play: async () => {
    await press('C55', more);
    const body = within(document.body);
    await userEvent.click(await body.findByRole('menuitem', { name: i18n.t('common.delete') }));
    await body.findByRole('menuitem', { name: i18n.t('common.sure') });
  },
};

export const C56MyAnswer: Story = {
  name: 'C56 on my answer',
  args: { sections: one({ code: 'C56', label: 'on my answer', answers: ['me'], open: true }) },
  play: async () => {
    const [, answer] = await card('C56').findAllByRole('button', { name: more });
    await userEvent.click(answer!);
    await within(document.body).findByRole('menuitem', { name: i18n.t('comment.split') });
  },
};

export const C57AIAnswer: Story = {
  name: 'C57 on an answer by AI',
  args: {
    sections: one({
      code: 'C57',
      label: 'on an answer by AI',
      ai: true,
      answers: ['ask', 'ai'],
      open: true,
    }),
  },
  play: async () => {
    const menus = await card('C57').findAllByRole('button', { name: more });
    await userEvent.click(menus.at(-1)!);
    const body = within(document.body);
    await body.findByRole('menuitem', { name: i18n.t('common.delete') });
    await expect(body.queryByRole('menuitem', { name: i18n.t('comment.edit') })).toBeNull();
  },
};

export const C66IssueTooltip: Story = {
  name: 'C66 sent: the mouse over its icon',
  args: {
    sections: one({
      code: 'C66',
      label: 'sent: the mouse over its icon',
      status: 'sent',
      open: true,
    }),
  },
  play: async () => {
    // React Aria shows a tooltip on hover once it has seen the mouse pressed: a fresh page has
    // not yet. A click on the caption, which does nothing, tells it.
    await userEvent.click(card('C66').getByText('C66'));
    await userEvent.hover(
      await card('C66').findByRole('button', { name: i18n.t('comment.openIssue') }),
    );
    await within(document.body).findByRole('tooltip');
  },
};

/** The story's clock: Christmas 2026 at 15:00, so that the times don't change with the day. */
const NOW = new Date('2026-12-25T15:00').getTime();
const times: [string, string, string, string][] = [
  ['C67', 'under a minute', '2026-12-25T14:59:30', i18n.t('common.justNow')],
  ['C68', 'under an hour', '2026-12-25T14:31', i18n.t('common.minutesAgo', ['29'])],
  ['C69', 'under a day', '2026-12-25T12:00', i18n.t('common.hoursAgo', ['3'])],
  ['C70', 'the day before', '2026-12-24T10:00', i18n.t('common.yesterday')],
  ['C71', 'under a week', '2026-12-22T10:00', i18n.t('common.daysAgo', ['3'])],
  ['C72', 'a week or more', '2026-09-12T10:00', ''],
  ['C73', 'another year', '2025-09-12T10:00', ''],
];

/** C67 to C73: how long ago a comment was written, against a fixed clock. */
export const C67To73Time: Story = {
  name: 'C67 to C73: the time',
  args: {
    sections: [
      { title: 'The time', rows: times.map(([code, label, at]) => [{ code, label, at }]) },
    ],
  },
  beforeEach: () => {
    const real = Date.now;
    Date.now = () => NOW;
    return () => {
      Date.now = real;
    };
  },
  play: async () => {
    for (const [code, , at, text] of times)
      await card(code).findByText(text || shortDate(new Date(at), new Date(NOW)));
  },
};

/** Editing a comment: its screenshot and video stay in the strip, with no × (only added images). */
const edited = (spec: Omit<Spec, 'edit' | 'open'>): Section[] => [
  { title: 'Edited', rows: [[{ ...spec, edit: 'comment', open: true }]] },
];
const squares = (code: string) => document.querySelectorAll(`[data-testid="${code}"] li`).length;
// Hidden until hover or focus: found by their label, not by their role.
const removers = (code: string) =>
  [
    ...document.querySelectorAll<HTMLElement>(`[data-testid="${code}"] li button[aria-label]`),
  ].filter((b) => b.getAttribute('aria-label')!.startsWith(i18n.t('images.remove')));

/** A screenshot and two images: three squares, × on the two images. Removing one keeps the rest. */
export const EditScreenshot: Story = {
  args: {
    sections: edited({ code: 'E1', label: 'a screenshot and two images', shot: true, media: 2 }),
  },
  play: async () => {
    await waitFor(() => expect(removers('E1')).toHaveLength(2));
    await expect(squares('E1')).toBe(3);
    const xs = removers('E1');
    await expect(xs.map((b) => b.getAttribute('aria-label'))).toEqual([
      i18n.t('images.removeN', ['2']),
      i18n.t('images.removeN', ['3']),
    ]);
    const { id } = made.E1!;
    const shot = await getMedia(id, MEDIA_TYPE.element_screenshot);
    const second = (await listCommentImages(id))[1]!.file;
    await userEvent.hover(document.querySelectorAll('[data-testid="E1"] li')[1]!);
    await userEvent.click(xs[0]!);
    await waitFor(() => expect(squares('E1')).toBe(2));
    await userEvent.click(card('E1').getByRole('button', { name: i18n.t('common.save') }));
    await waitFor(async () => expect(await listCommentImages(id)).toHaveLength(1));
    const [left] = await listCommentImages(id);
    const bytes = async (b: Blob) => [...new Uint8Array(await b.arrayBuffer())].join();
    // The second image is the one left; the screenshot is untouched, and not saved as an image.
    await expect(await bytes(left!.file)).toBe(await bytes(second));
    await expect(await getMedia(id, MEDIA_TYPE.element_screenshot)).toEqual(shot);
  },
};

/** A recorded comment: its two images, then its video (the screenshot is its picture), no × on it. */
export const EditVideo: Story = {
  args: { sections: edited({ code: 'E2', label: 'two images and a video', media: true }) },
  play: async () => {
    await waitFor(() => expect(removers('E2')).toHaveLength(2));
    await expect(squares('E2')).toBe(3);
    await expect(
      card('E2').getByRole('button', { name: i18n.t('field.playFull') }),
    ).toBeInTheDocument();
  },
};

/** Five squares: the arrows count the screenshot too, as when the comment is read. */
export const EditFiveSquares: Story = {
  args: {
    sections: edited({ code: 'E3', label: 'a screenshot and four images', shot: true, media: 4 }),
  },
  play: async () => {
    // The first four, the right arrow: the screenshot and three of the four images.
    await waitFor(() => expect(removers('E3')).toHaveLength(3));
    await expect(squares('E3')).toBe(4);
    await expect(card('E3').getByRole('button', { name: i18n.t('images.next') })).toBeVisible();
  },
};

/** A recorded comment: its video's square opens the series on the video, the last ("3 of 3"). */
export const VideoInSeries: Story = {
  args: {
    sections: [
      {
        title: 'One series',
        rows: [[{ code: 'S1', label: 'two images and a video', media: true, open: true }]],
      },
    ],
  },
  play: async () => {
    await userEvent.click(
      await card('S1').findByRole('button', { name: i18n.t('field.playFull') }),
    );
    const page = within(document.documentElement);
    await page.findByText(`3 ${i18n.t('media.of')} 3`, undefined, { timeout: 5000 });
    await expect(page.queryByRole('button', { name: i18n.t('media.next') })).toBeNull();
    // Once it has faded in: the previous arrow, back to the images.
    await waitFor(() =>
      expect(page.getByRole('button', { name: i18n.t('media.previous') })).toBeVisible(),
    );
  },
};
