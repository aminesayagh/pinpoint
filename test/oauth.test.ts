import assert from 'node:assert/strict';
import { test } from 'node:test';

// chrome.storage.local, in memory.
const store: Record<string, unknown> = {};
(globalThis as Record<string, unknown>).browser = {
  storage: {
    local: {
      get: async () => ({ ...store }),
      set: async (o: Record<string, unknown>) => void Object.assign(store, o),
      remove: async (keys: string[]) => keys.forEach((k) => delete store[k]),
    },
  },
};
const { linearToken, pkceChallenge } = await import('../src/features/linear/oauth.ts');

test('the PKCE challenge matches the RFC 7636 example', async () => {
  assert.equal(
    await pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'),
    'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
  );
});

test('an expired token is refreshed once, even when asked for twice at the same time', async () => {
  store.linear_auth = { access_token: 'old', refresh_token: 'r1', expires_at: Date.now() };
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
  assert.equal((store.linear_auth as { refresh_token: string }).refresh_token, 'r2');
  assert.equal(await linearToken(), 'new'); // still valid: no new call
  assert.equal(calls, 1);
});

test('a refused refresh asks to connect again', async () => {
  store.linear_auth = { access_token: 'old', refresh_token: 'gone', expires_at: 0 };
  globalThis.fetch = (async () => new Response('{}', { status: 400 })) as typeof fetch;
  await assert.rejects(linearToken(), (e: { kind: string; message: string }) => {
    assert.equal(e.kind, 'auth');
    assert.match(e.message, /Connect again/);
    return true;
  });
});

test('a refresh that ends after a disconnect does not reconnect', async () => {
  store.linear_auth = { access_token: 'old', refresh_token: 'r3', expires_at: 0 };
  globalThis.fetch = (async () => {
    delete store.linear_auth; // the reviewer disconnects while the refresh is in flight
    return new Response(
      JSON.stringify({ access_token: 'new', refresh_token: 'r4', expires_in: 86399 }),
    );
  }) as typeof fetch;
  await assert.rejects(linearToken());
  assert.equal(store.linear_auth, undefined);
});

test('another panel refreshing first is not a lost connection', async () => {
  store.linear_auth = { access_token: 'old', refresh_token: 'r5', expires_at: 0 };
  globalThis.fetch = (async () => {
    // The other panel used r5 first; Linear refuses this second use.
    store.linear_auth = {
      access_token: 'theirs',
      refresh_token: 'r6',
      expires_at: Date.now() + 9e6,
    };
    return new Response('{}', { status: 400 });
  }) as typeof fetch;
  assert.equal(await linearToken(), 'theirs');
});

test('a rate limit on the token endpoint is not a lost connection', async () => {
  store.linear_auth = { access_token: 'old', refresh_token: 'r7', expires_at: 0 };
  globalThis.fetch = (async () => new Response('{}', { status: 429 })) as typeof fetch;
  await assert.rejects(linearToken(), (e: { kind: string }) => e.kind === 'server');
});
