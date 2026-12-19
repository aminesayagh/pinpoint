import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getBoard, saveBoard } from '../src/lib/db.ts';

const { linearToken, pkceChallenge } = await import('../src/features/board/linear/oauth.ts');

// The tokens live on the board record.
type Auth = { access_token: string; refresh_token: string; expires_at: number };
const setAuth = (a?: Auth) =>
  saveBoard({
    access_token: a?.access_token,
    refresh_token: a?.refresh_token,
    token_expires_at: a && new Date(a.expires_at).toISOString(),
  });
const refreshToken = async () => (await getBoard())?.refresh_token;

test('the PKCE challenge matches the RFC 7636 example', async () => {
  assert.equal(
    await pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'),
    'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
  );
});

test('an expired token is refreshed once, even when asked for twice at the same time', async () => {
  await setAuth({ access_token: 'old', refresh_token: 'r1', expires_at: Date.now() });
  let calls = 0;
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    calls++;
    assert.match(String(init.body), /grant_type=refresh_token&refresh_token=r1/);
    return new Response(
      JSON.stringify({ access_token: 'new', refresh_token: 'r2', expires_in: 86399 }),
    );
  }) as typeof fetch;
  assert.deepEqual(await Promise.all([linearToken(), linearToken()]), ['new', 'new']);
  assert.equal(calls, 1);
  assert.equal(await refreshToken(), 'r2');
  assert.equal(await linearToken(), 'new'); // still valid: no new call
  assert.equal(calls, 1);
});

test('a refused refresh asks to connect again', async () => {
  await setAuth({ access_token: 'old', refresh_token: 'gone', expires_at: 0 });
  globalThis.fetch = (async () => new Response('{}', { status: 400 })) as typeof fetch;
  await assert.rejects(linearToken(), (e: { kind: string; message: string }) => {
    assert.equal(e.kind, 'auth');
    assert.match(e.message, /Connect again/);
    return true;
  });
});

test('a refresh that ends after a disconnect does not reconnect', async () => {
  await setAuth({ access_token: 'old', refresh_token: 'r3', expires_at: 0 });
  globalThis.fetch = (async () => {
    await setAuth(); // the reviewer disconnects while the refresh is in flight
    return new Response(
      JSON.stringify({ access_token: 'new', refresh_token: 'r4', expires_in: 86399 }),
    );
  }) as typeof fetch;
  await assert.rejects(linearToken());
  assert.equal(await refreshToken(), undefined);
});

test('another panel refreshing first is not a lost connection', async () => {
  await setAuth({ access_token: 'old', refresh_token: 'r5', expires_at: 0 });
  globalThis.fetch = (async () => {
    // The other panel used r5 first; Linear refuses this second use.
    await setAuth({ access_token: 'theirs', refresh_token: 'r6', expires_at: Date.now() + 9e6 });
    return new Response('{}', { status: 400 });
  }) as typeof fetch;
  assert.equal(await linearToken(), 'theirs');
});

test('a rate limit on the token endpoint is not a lost connection', async () => {
  await setAuth({ access_token: 'old', refresh_token: 'r7', expires_at: 0 });
  globalThis.fetch = (async () => new Response('{}', { status: 429 })) as typeof fetch;
  await assert.rejects(linearToken(), (e: { kind: string }) => e.kind === 'server');
});

test('a disconnect during a refresh shows at once, and the refresh does not undo it', async () => {
  const { disconnectLinear } = await import('../src/features/board/linear/oauth.ts');
  await setAuth({ access_token: 'old', refresh_token: 'r8', expires_at: 0 });
  let disconnected: Promise<void> | undefined;
  globalThis.fetch = (async (url: string) => {
    if (String(url).includes('revoke')) return new Response('{}');
    disconnected ??= disconnectLinear(); // clicked while the refresh is in flight
    await new Promise((r) => setTimeout(r, 5));
    assert.equal(await refreshToken(), undefined, 'cleared before the refresh ends');
    return new Response(
      JSON.stringify({ access_token: 'new', refresh_token: 'r9', expires_in: 86399 }),
    );
  }) as typeof fetch;
  await assert.rejects(linearToken());
  await disconnected;
  assert.equal(await refreshToken(), undefined, 'still disconnected');
});

test('with Web Locks, panels refresh one at a time through the shared lock', async () => {
  const names: string[] = [];
  let queue: Promise<unknown> = Promise.resolve();
  Object.defineProperty(globalThis.navigator, 'locks', {
    configurable: true,
    value: {
      request(name: string, fn: () => Promise<unknown>) {
        names.push(name);
        const run = queue.then(fn);
        queue = run.catch(() => undefined);
        return run;
      },
    },
  });
  try {
    await setAuth({ access_token: 'old', refresh_token: 'r10', expires_at: 0 });
    let calls = 0;
    globalThis.fetch = (async () => {
      calls++;
      return new Response(
        JSON.stringify({ access_token: 'new', refresh_token: 'r11', expires_in: 86399 }),
      );
    }) as typeof fetch;
    assert.deepEqual(await Promise.all([linearToken(), linearToken()]), ['new', 'new']);
    assert.equal(calls, 1);
    assert.deepEqual(names, ['pinpoint-linear-auth']);
  } finally {
    delete (globalThis.navigator as { locks?: unknown }).locks;
  }
});
