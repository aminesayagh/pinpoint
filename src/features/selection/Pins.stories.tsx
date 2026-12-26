// The pins on the page (design: Pins on the page): the saved comments, drawn by the page script
// itself (pins.ts) over an invented shop. A click opens the real comment card, in its frame.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useEffect } from 'react';
import { expect, mocked, waitFor } from 'storybook/test';
import { i18n } from '#i18n';
import { CommentCard } from '@/entrypoints/card/CommentCard';
import { useTeamMembers } from '@/features/board/useMentions';
import { AGENT, addAiAnswer, addComment, db, saveUser, validateComment } from '@/lib/db';
import { useOpened } from '@/lib/framePort';
import type { Pin } from '@/lib/messages';
import { connect, members, seedSession } from '../../../.storybook/fakes';
import { nurse } from '../../../.storybook/chatFakes';
import { Shop } from '../../../.storybook/Shop';
import { createPins } from './pins';

/** What the story saved, drawn as pins. */
let pins: Pin[] = [];
const ME = { id: 'me', name: 'Meriam Berrada' };
const LONG =
  'The boots are too small on my phone, and I can’t see the heel. My customers ask me about it every week.';

type Said = { text: string; on: string; minutes: number; ai?: boolean; client?: boolean };
const SAID: Said[] = [
  { text: 'The boots are too small on my phone.', on: 'Boots', minutes: 29 },
  { text: 'The price has no delivery cost.', on: 'Scarf', minutes: 2, ai: true },
  { text: 'What does the sale include?', on: 'Sale', minutes: 5 },
];
const seed =
  (said = SAID) =>
  async () => {
    mocked(useTeamMembers).mockReturnValue(members);
    await connect();
    await saveUser(ME);
    const { session } = await seedSession();
    const d = await db();
    pins = [];
    for (const [n, { text, on, minutes, ai, client }] of said.entries()) {
      const made = await addComment({
        page_url: 'https://shop.example/autumn',
        metadata: { viewport_width: 1280, viewport_height: 800 },
        session_id: session.id,
        content: { text },
        ai_answer_id: ai ? (await addAiAnswer({ agent: AGENT.prices })).id : undefined,
      });
      const comment = ai ? await validateComment(made.id) : made;
      const created_at = new Date(Date.now() - minutes * 60_000).toISOString();
      await d.put('comments', { ...comment, created_at });
      pins.push({
        id: made.id,
        n: n + 1,
        selector: `[data-testid=${on}]`,
        text,
        created_at,
        author: ai ? 'ai' : client ? { name: nurse.name, avatar_url: nurse.picture, client } : ME,
      });
    }
  };

/** The page script's layer sits in a closed shadow root: opened here, for the tests to look in. */
let root: ShadowRoot | undefined;

function Page() {
  useEffect(() => {
    const script = createPins();
    script.set(pins);
    // The card's code is ready later here than in the extension: its frame then says "loaded" again.
    const ready = (e: MessageEvent) =>
      e.data === 'story-card-ready' &&
      root?.querySelector('iframe')?.dispatchEvent(new Event('load'));
    window.addEventListener('message', ready);
    return () => {
      window.removeEventListener('message', ready);
      script.set([]);
    };
  }, []);
  return <Shop />;
}

const meta = {
  title: 'Page/Pins',
  component: Page,
  parameters: { layout: 'fullscreen' },
  beforeEach: async ({ parameters }) => {
    if (parameters.frame) return; // the card, inside one of these stories
    const real = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function (init) {
      const made = real.call(this, { ...init, mode: 'open' });
      if (this.localName === 'pinpoint-pins') root = made;
      return made;
    };
    const { getURL } = browser.runtime;
    const globals = new URLSearchParams(location.search).get('globals') ?? '';
    browser.runtime.getURL = () =>
      new URL(
        `iframe.html?viewMode=story&id=page-pins--card-frame&globals=${encodeURIComponent(globals)}`,
        location.href,
      ).href;
    await seed()();
    return () => {
      Element.prototype.attachShadow = real;
      browser.runtime.getURL = getURL;
    };
  },
} satisfies Meta<typeof Page>;
export default meta;
type Story = StoryObj<typeof meta>;

const pin = (n: number) =>
  waitFor(() => {
    const found = [...(root?.querySelectorAll('button') ?? [])].find(
      (b) => b.getAttribute('aria-label') === i18n.t('pins.comment', [n]),
    );
    if (!found || found.hidden) throw new Error(`no pin ${n}`);
    return found;
  });
const pill = () => root!.querySelector<HTMLElement>('.pill')!;
/** The mouse goes on a pin: its pill, once it has grown. */
async function hover(n: number) {
  (await pin(n)).dispatchEvent(new PointerEvent('pointerenter'));
  await waitFor(() => expect(getComputedStyle(pill()).opacity).toBe('1'));
  return pill();
}

/** To try by hand: the mouse on a pin, a click to open its comment, a click elsewhere or Esc to close it. */
export const TryIt: Story = {};

export const Y01Saved: Story = {
  name: 'Y01 saved comments',
  play: async () => {
    const r = (await pin(1)).getBoundingClientRect();
    const boots = document.querySelector('[data-testid=Boots]')!.getBoundingClientRect();
    await expect(Math.round(r.x + r.width / 2)).toBe(Math.round(boots.x + boots.width / 2));
  },
};

export const Y02SamePart: Story = {
  name: 'Y02 two on the same part',
  beforeEach: seed([...SAID, { text: 'And show the heel.', on: 'Boots', minutes: 1 }]),
  play: async () => {
    const [a, b] = [await pin(1), await pin(4)].map((p) => p.getBoundingClientRect());
    await expect(b!.x - a!.x).toBe(34); // in order, 2 px apart
    await expect(a!.y).toBe(b!.y);
  },
};

export const Y03Hover: Story = {
  name: 'Y03 the mouse is on it',
  play: async () => {
    const p = await hover(1);
    await expect(p.querySelector('b')).toHaveTextContent(/^Meriam$/);
    await expect(p.querySelector('.first')).toHaveTextContent(SAID[0]!.text);
  },
};

export const Y04LongText: Story = {
  name: 'Y04 a long text',
  beforeEach: seed([{ ...SAID[0]!, text: LONG }, ...SAID.slice(1)]),
  play: async () => {
    const p = await hover(1);
    const first = p.querySelector('.first')!;
    await expect(first.scrollWidth).toBeGreaterThan(first.clientWidth);
    await expect(p.offsetWidth).toBeLessThanOrEqual(340);
  },
};

export const Y05RightEdge: Story = {
  name: 'Y05 near the right edge',
  play: async () => {
    const p = await hover(3);
    await expect(p.classList.contains('right')).toBe(true);
    await expect(p.getBoundingClientRect().right).toBeLessThanOrEqual(innerWidth);
  },
};

export const Y06FoundByTheAI: Story = {
  name: 'Y06 found by the AI',
  play: async () => {
    const p = await hover(2);
    await expect(p.querySelector('b')).toHaveTextContent(i18n.t('chat.ai'));
    await expect(p.querySelector('.face svg')).not.toBeNull();
  },
};

export const Y07FoundByAClient: Story = {
  name: 'Y07 found by a client',
  beforeEach: seed([
    { text: "I can't see if my size is left.", on: 'Boots', minutes: 2, client: true },
    ...SAID.slice(1),
  ]),
  play: async () => {
    const p = await hover(1);
    await expect(p.querySelector('b')).toHaveTextContent(nurse.name);
    await expect(p.querySelector('img.face')).not.toBeNull();
  },
};

/** Its card open, the pin is gone; a click elsewhere closes the card, and the pin is back. */
export const OpenAndClose: Story = {
  play: async () => {
    const one = await pin(1);
    one.click();
    await waitFor(() => expect(one.checkVisibility()).toBe(false));
    await expect((await pin(2)).checkVisibility()).toBe(true);
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    await waitFor(() => expect(one.checkVisibility()).toBe(true));
  },
};

/** Not a state: the card's frame, which a click on a pin of the stories above opens. */
export const CardFrame: Story = {
  tags: ['!dev', '!test', '!autodocs'],
  parameters: { frame: true },
  beforeEach: () => {
    mocked(useTeamMembers).mockReturnValue(members);
  },
  render: function Card() {
    const open = useOpened<{ id: string; edit: boolean }>();
    useEffect(() => {
      document.body.style.background = document.documentElement.style.background = 'transparent';
      parent.postMessage('story-card-ready', location.origin);
    }, []);
    return (
      <div className="-m-1">
        {/* 12 px around it, as card/index.html. */}
        {open && <CommentCard key={open.gen} id={open.data.id} edit={open.data.edit} />}
      </div>
    );
  },
};
