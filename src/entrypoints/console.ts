// UC-50 (MAS-77): runs in the reviewed page's own world, where its console is, from the start of
// each load on allowed sites (registered by lib/sites.ts). It passes every console entry, error
// and unhandled rejection to the content script, which hands them to the background. Entries
// printed before the content script listens are kept until it says it is ready.
import type { ConsoleEntry } from '@/lib/messages';

export default defineUnlistedScript(() => {
  const w = window as { __pinpointConsole?: boolean };
  if (w.__pinpointConsole) return;
  w.__pinpointConsole = true;

  let ready = false;
  const waiting: ConsoleEntry[] = [];
  const post = (e: ConsoleEntry) => window.postMessage({ __pinpointConsole: e }, location.origin);
  const add = (level: ConsoleEntry['level'], args: unknown[]) => {
    const e: ConsoleEntry = {
      level,
      message: args.map(text).join(' '),
      at: new Date().toISOString(),
    };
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
  addEventListener('message', (e) => {
    if (e.source !== window || !(e.data as { __pinpointReady?: boolean })?.__pinpointReady) return;
    ready = true;
    waiting.splice(0).forEach(post);
  });
});

function text(v: unknown): string {
  if (typeof v === 'string') return v;
  if (v instanceof Error) return v.stack ?? `${v.name}: ${v.message}`;
  try {
    return JSON.stringify(v) ?? String(v);
  } catch {
    return String(v); // circular objects and the like
  }
}
