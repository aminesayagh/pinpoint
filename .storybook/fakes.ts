// What the page widgets' stories share: a clean local database and fake Chrome before each story,
// a fake background that answers and records the messages, and data to start from.
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { addComment, BOARD_ID, createSession, db, saveUser, type NewComment } from '@/lib/db';
import type { Member } from '@/features/board/mentions';
import { inBackground } from '@/lib/background';

/** Before each story: the database emptied (the real IndexedDB of this page) and Chrome reset. */
export async function resetAll() {
  // The library allows one listener per request: the last story's go first.
  stopRequests.splice(0).forEach((stop) => stop());
  fakeBrowser.reset();
  fakePage();
  const d = await db();
  const stores = [...d.objectStoreNames];
  const tx = d.transaction(stores, 'readwrite');
  await Promise.all([...stores.map((s) => tx.objectStore(s).clear()), tx.done]);
  // What the database makes when it opens (ensureDefaults in db.ts): the board, disconnected,
  // and the reviewer's default configuration.
  await d.put('boards', { id: BOARD_ID, name: 'Linear' });
  await d.put('configurations', { id: crypto.randomUUID(), board_id: BOARD_ID });
}

type Message = { type: string; [k: string]: unknown };

/**
 * The background, faked: `answers` says what to answer each message type (a function gets the
 * message). Returns every message received, in order, for the tests to read.
 */
export function fakeBackground(answers: Record<string, unknown> = {}) {
  const received: Message[] = [];
  fakeBrowser.runtime.onMessage.addListener((m: Message, _sender, reply) => {
    received.push(m);
    if (!(m?.type in answers)) return;
    const a = answers[m.type];
    reply(typeof a === 'function' ? a(m) : a);
    return true;
  });
  return received;
}

export const members: Member[] = [
  { id: 'u1', name: 'Sara Benali', displayName: 'sara', url: 'https://linear.app/x/profiles/sara' },
  {
    id: 'u2',
    name: 'Yassine Alami',
    displayName: 'yassine',
    url: 'https://linear.app/x/profiles/yassine',
  },
  { id: 'u3', name: 'Lina Haddad', displayName: 'lina', url: 'https://linear.app/x/profiles/lina' },
];

/** The connected person: a Linear board connected, and its user. */
export async function connect() {
  await (
    await db()
  ).put('boards', { id: BOARD_ID, name: 'Linear', connected_at: new Date().toISOString() });
  await saveUser({ id: 'me', name: 'Amine' });
}

const page: Pick<NewComment, 'page_url' | 'page_title' | 'metadata'> = {
  page_url: 'https://shop.example/checkout',
  page_title: 'Checkout',
  metadata: { viewport_width: 1280, viewport_height: 800 },
};

/** A session in progress, with these comments (text, and optional media) in order. */
export async function seedSession(
  comments: {
    text: string;
    shot?: Blob;
    images?: Blob[];
    video?: Blob;
    answers?: string[];
    /** The toolkit size it was made at (none: laptop). */
    screen?: 'tablet' | 'phone';
  }[] = [],
) {
  const session = await createSession({ name: 'Checkout review' });
  const made = [];
  for (const c of comments) {
    const comment = await addComment(
      {
        ...page,
        metadata: { ...page.metadata, screen: c.screen },
        session_id: session.id,
        content: { text: c.text },
      },
      c.shot,
      undefined,
      c.images,
      c.video,
    );
    for (const a of c.answers ?? []) {
      // Answers are ordered by their time: two in the same millisecond would come in any order.
      await new Promise((ok) => setTimeout(ok, 5));
      await addComment({
        ...page,
        session_id: session.id,
        parent_comment_id: comment.id,
        content: { text: a },
      });
    }
    made.push(comment);
  }
  return { session, comments: made };
}

/** A small picture, drawn on a canvas: a "screenshot" or a pasted image. */
export function picture(color = 'oklch(0.5461 0.2152 262.88)', w = 320, h = 180): Promise<Blob> {
  const c = document.createElement('canvas');
  Object.assign(c, { width: w, height: h });
  const g = c.getContext('2d')!;
  g.fillStyle = color;
  g.fillRect(0, 0, w, h);
  g.fillStyle = 'oklch(1 0 0)';
  g.fillRect(w * 0.1, h * 0.2, w * 0.5, h * 0.15);
  g.fillRect(w * 0.1, h * 0.5, w * 0.8, h * 0.3);
  return new Promise((ok) => c.toBlob((b) => ok(b!), 'image/png'));
}

const stopRequests: (() => void)[] = [];

/**
 * The background's typed requests (lib/background.ts: whoami, view, openPanel…), answered by the
 * same library over the fake Chrome. Returns the requests received, in order.
 */
export function fakeBackgroundRequests(
  answers: Partial<{ [K in 'whoami' | 'view' | 'openPanel' | 'setBusy']: () => unknown }>,
) {
  const received: { type: string; data: unknown }[] = [];
  for (const [type, answer] of Object.entries(answers))
    stopRequests.push(
      inBackground(type as 'whoami', ({ data }) => {
        received.push({ type, data });
        return answer() as never;
      }),
    );
  return received;
}

/**
 * A tab showing the reviewed page, as the toolkit's background knows it. `active`: the active tab
 * of the focused window, the one the side panel finds (useActiveTab).
 */
export async function reviewedTab(url = 'https://shop.example/checkout', active = false) {
  const windowId = active ? (await fakeBrowser.windows.create({ focused: true }))?.id : undefined;
  const tab = await fakeBrowser.tabs.create({ url, active, windowId });
  return { id: tab.id!, windowId: tab.windowId! };
}

/**
 * The page script of the reviewed tab (content.ts), faked: `answers` says what to answer each
 * message type (a function gets the message). Returns every message it received, in order.
 */
export function fakePage(answers: Record<string, unknown> = {}) {
  const received: Message[] = [];
  Object.assign(fakeBrowser.tabs, {
    sendMessage: async (_tab: number, m: Message) => {
      received.push(m);
      const a = answers[m?.type];
      return typeof a === 'function' ? a(m) : a;
    },
  });
  return received;
}
