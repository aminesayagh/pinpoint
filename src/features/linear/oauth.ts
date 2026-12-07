// Sign in to Linear with OAuth 2 and PKCE (MAS-191, UC-01, UC-133, UC-04).
// PKCE needs no client secret: an extension can't hide one. Tokens stay on the board record
// of the local database (MAS-211).
import { deleteUsers, getBoard, saveBoard, saveUser } from '../../lib/db.ts';
import { ENDED, getViewer, LinearError } from './api.ts';

/** The Pinpoint OAuth application in Linear (Settings → API). Public, not a secret. */
export const LINEAR_CLIENT_ID = 'd1648b7d4d26ce60f2ed968bd870e1c5';
const AUTHORIZE = 'https://linear.app/oauth/authorize';
const TOKEN = 'https://api.linear.app/oauth/token';
const REVOKE = 'https://api.linear.app/oauth/revoke';
// read: teams, members, issues. issues:create: issues, their attachments and file uploads.
const SCOPE = 'read,issues:create';

export interface LinearAuth {
  access_token: string;
  refresh_token: string;
  /** ms since epoch */
  expires_at: number;
}

async function readAuth(): Promise<LinearAuth | undefined> {
  const b = await getBoard();
  return b?.access_token && b.refresh_token
    ? {
        access_token: b.access_token,
        refresh_token: b.refresh_token,
        expires_at: Date.parse(b.token_expires_at ?? '') || 0,
      }
    : undefined;
}

/**
 * Every change of the tokens takes its turn (MAS-208): a refresh, a sign-in, a disconnect. Web
 * Locks are shared by all of the extension's pages and its background, so two side panels never
 * spend the same single-use refresh token, and a disconnect never lands mid-refresh.
 */
let chain: Promise<unknown> = Promise.resolve(); // where Web Locks are missing (tests)
function withAuthLock<T>(fn: () => Promise<T>): Promise<T> {
  if (globalThis.navigator?.locks) return navigator.locks.request('pinpoint-linear-auth', fn);
  const run = chain.then(fn);
  chain = run.catch(() => undefined);
  return run;
}

async function writeAuth(auth: LinearAuth | undefined, connected?: boolean) {
  await saveBoard({
    access_token: auth?.access_token,
    refresh_token: auth?.refresh_token,
    token_expires_at: auth && new Date(auth.expires_at).toISOString(),
    ...(connected !== undefined && {
      connected_at: connected ? new Date().toISOString() : undefined,
    }),
  });
}

const b64url = (bytes: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
const random = (n: number) => b64url(crypto.getRandomValues(new Uint8Array(n)));
/** S256 code challenge for a PKCE verifier (RFC 7636). */
export const pkceChallenge = async (verifier: string) =>
  b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));

/** Opens Linear's consent page; on approval, stores the tokens. */
export async function connectLinear() {
  if (!LINEAR_CLIENT_ID) throw new Error('Pinpoint has no Linear client ID yet.');
  const verifier = random(48);
  const state = random(16);
  const challenge = await pkceChallenge(verifier);
  const redirect = browser.identity.getRedirectURL();
  const url = new URL(AUTHORIZE);
  for (const [k, v] of Object.entries({
    client_id: LINEAR_CLIENT_ID,
    redirect_uri: redirect,
    response_type: 'code',
    scope: SCOPE,
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  }))
    url.searchParams.set(k, v);

  let back: string | undefined;
  try {
    back = await browser.identity.launchWebAuthFlow({ url: url.href, interactive: true });
  } catch {
    throw new Error('Linear sign-in was closed before it finished.');
  }
  const q = new URL(back ?? redirect).searchParams;
  if (q.get('state') !== state) throw new Error('Linear sign-in was interrupted. Try again.');
  const code = q.get('code');
  if (!code) throw new Error(q.get('error_description') ?? 'Linear sign-in was cancelled.');
  const auth = await requestToken({
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirect,
    client_id: LINEAR_CLIENT_ID,
    code_verifier: verifier,
  });
  await withAuthLock(() => writeAuth(auth, true));
  // Their name and picture, for comments and pins. ponytail: none if it fails; the settings
  // read them again on their next opening.
  await getViewer(auth.access_token)
    .then(saveUser)
    .catch(() => {});
}

async function requestToken(form: Record<string, string>): Promise<LinearAuth> {
  let res: Response;
  try {
    res = await fetch(TOKEN, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(form),
      signal: AbortSignal.timeout(30_000),
    });
  } catch (e) {
    throw new LinearError(`Could not reach Linear: ${(e as Error).message}`, 'network');
  }
  if (res.status >= 500)
    throw new LinearError(`Linear had a server error (HTTP ${res.status}).`, 'server');
  // 400/401: the grant expired or was revoked. Anything else (429…) is worth retrying later.
  if (res.status === 400 || res.status === 401) throw new LinearError(ENDED, 'auth');
  if (!res.ok) throw new LinearError(`Linear is busy (HTTP ${res.status}). Try again.`, 'server');
  const t = (await res.json()) as {
    access_token: string;
    refresh_token: string;
    expires_in: number;
  };
  return {
    access_token: t.access_token,
    refresh_token: t.refresh_token,
    expires_at: Date.now() + t.expires_in * 1000,
  };
}

/**
 * The access token if it is still valid, never refreshed: for frames on the reviewed page, which
 * can close mid-refresh and lose the new single-use refresh token.
 */
export async function validToken() {
  const auth = await readAuth();
  return auth && auth.expires_at - 60_000 > Date.now() ? auth.access_token : undefined;
}

/** A valid access token, refreshed when it is about to expire. Throws `auth` when disconnected. */
export async function linearToken(): Promise<string> {
  const auth = await readAuth();
  if (!auth) throw new LinearError('Connect Linear first.', 'auth');
  if (auth.expires_at - 60_000 > Date.now()) return auth.access_token;
  // One attempt per page, shared by its callers; one refresh at a time across panels: a refresh
  // token is single-use.
  refreshing ??= withAuthLock(async () => {
    const now = await readAuth();
    if (!now) throw new LinearError('Connect Linear first.', 'auth');
    // Another panel refreshed while this one waited: use its token.
    if (now.expires_at - 60_000 > Date.now()) return now.access_token;
    return refresh(now.refresh_token);
  }).finally(() => (refreshing = undefined));
  return refreshing;
}
let refreshing: Promise<string> | undefined;

async function refresh(used: string) {
  const current = readAuth;
  try {
    const next = await requestToken({
      grant_type: 'refresh_token',
      refresh_token: used,
      client_id: LINEAR_CLIENT_ID,
    });
    // A disconnect doesn't wait for the lock (it clears at once): don't bring the old grant back.
    if ((await current())?.refresh_token !== used) throw new LinearError(ENDED, 'auth');
    await writeAuth(next);
    return next.access_token;
  } catch (e) {
    // Safety net for a page without Web Locks: another one spent the token first, use its result.
    const now = await current();
    if (now && now.refresh_token !== used && now.expires_at > Date.now()) return now.access_token;
    throw e;
  }
}

/** Revokes the authorization (best effort) and forgets the tokens. Sessions and comments stay. */
export async function disconnectLinear() {
  // At once, so the panel shows it right away, even while a refresh holds the lock.
  const auth = await readAuth();
  await writeAuth(undefined, false);
  await deleteUsers();
  // Again after any refresh in flight, in case it saved in the moment between its check and save.
  await withAuthLock(() => writeAuth(undefined, false));
  if (auth)
    await fetch(REVOKE, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        token: auth.refresh_token,
        token_type_hint: 'refresh_token',
        client_id: LINEAR_CLIENT_ID,
      }),
    }).catch(() => undefined); // ponytail: not retried; revoking from Linear's settings works too
}
