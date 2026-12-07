// UC-50 (MAS-77): runs in the reviewed page's own world, where its console is, from the start of
// each load on allowed sites (registered by lib/sites.ts). It passes every console entry, error
// and unhandled rejection to the content script, which checks it and hands it to the background.
// Entries printed before the content script listens are kept until it says it is ready.
// They travel as text on a document event of Pinpoint's own: the page's "message" listeners never
// see them. ponytail: in DevTools, each message's source shows this file, not the page's line.
import { CONSOLE_EVENT, CONSOLE_READY, MAX_LOG_TEXT, type ConsoleEntry } from '@/lib/messages';

export default defineUnlistedScript(() => {
  const w = window as { __pinpointConsole?: boolean };
  if (w.__pinpointConsole) return;
  w.__pinpointConsole = true;

  let ready = false;
  const waiting: string[] = [];
  const post = (e: string) => document.dispatchEvent(new CustomEvent(CONSOLE_EVENT, { detail: e }));
  const add = (level: ConsoleEntry['level'], args: unknown[]) => {
    const entry: ConsoleEntry = {
      level,
      message: args.map(text).join(' ').slice(0, MAX_LOG_TEXT),
      // Where it was printed: the page may change its address before it is passed on.
      page_url: location.href,
    };
    const e = JSON.stringify(entry);
    if (ready) post(e);
    else if (waiting.length < 500) waiting.push(e);
  };

  for (const level of ['debug', 'log', 'info', 'warn', 'error'] as const) {
    const original = console[level].bind(console);
    console[level] = (...args: unknown[]) => {
      try {
        add(level, args);
      } catch {
        // never break the page's own logging
      }
      original(...args);
    };
  }
  addEventListener('error', (e) =>
    add('error', [`Uncaught ${e.message}`, e.filename ? `(${e.filename}:${e.lineno})` : '']),
  );
  addEventListener('unhandledrejection', (e) => add('error', ['Unhandled rejection:', e.reason]));
  document.addEventListener(CONSOLE_READY, () => {
    ready = true;
    waiting.splice(0).forEach(post);
  });
});

const TOO_BIG = new Error('too big');

/** A console argument as text, cheaply: serializing stops past what is kept anyway. */
function text(v: unknown): string {
  if (typeof v === 'string') return v;
  if (v instanceof Error) return v.stack ?? `${v.name}: ${v.message}`;
  if (v instanceof Node) return `<${v.nodeName.toLowerCase()}>`;
  if (v instanceof Event) return `[${v.type} event]`;
  let size = 0;
  try {
    return (
      JSON.stringify(v, (_k, x: unknown) => {
        size += typeof x === 'string' ? x.length : 8;
        if (size > MAX_LOG_TEXT) throw TOO_BIG;
        return x;
      }) ?? String(v)
    );
  } catch (e) {
    if (e === TOO_BIG) return `${Object.prototype.toString.call(v)} (too large to keep)`;
    return String(v); // circular objects and the like
  }
}
