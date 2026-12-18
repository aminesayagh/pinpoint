import assert from 'node:assert/strict';
import { test } from 'node:test';
import { estimateScale, gql, issueFilter, LinearError } from '../src/features/linear/api.ts';
import { blockedByChrome, sitePattern } from '../src/lib/sites.ts';

const answer = (status: number, body: unknown) =>
  (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
const kindOf = (fetchImpl: typeof fetch) =>
  gql('key', 'query { viewer { id } }', {}, fetchImpl).then(
    () => 'ok',
    (e: LinearError) => e.kind,
  );

test('gql sorts failures by what they mean for a write', async () => {
  assert.equal(await kindOf(answer(200, { data: { viewer: { id: '1' } } })), 'ok');
  assert.equal(await kindOf(answer(401, {})), 'auth');
  assert.equal(
    await kindOf(
      answer(400, { errors: [{ message: 'x', extensions: { type: 'authentication error' } }] }),
    ),
    'auth',
  );
  assert.equal(await kindOf(answer(400, { errors: [{ message: 'Invalid team' }] })), 'rejected');
  assert.equal(await kindOf(answer(503, { errors: [{ message: 'busy' }] })), 'server');
  const offline = (async () => {
    throw new TypeError('Failed to fetch');
  }) as unknown as typeof fetch;
  assert.equal(await kindOf(offline), 'network');
});

test('sitePattern covers the whole host, any port, http(s) only', () => {
  assert.equal(sitePattern('http://localhost:5173/a?b#c'), 'http://localhost/*');
  assert.equal(sitePattern('https://staging.example.com/x'), 'https://staging.example.com/*');
  assert.equal(sitePattern('chrome://extensions'), undefined);
  assert.equal(sitePattern(undefined), undefined);
});

test("Chrome's own pages and the Web Store are blocked; websites are not", () => {
  for (const url of [
    'chrome://extensions/',
    'chrome-extension://abc/sidepanel.html',
    'https://chromewebstore.google.com/detail/x',
    'https://chrome.google.com/webstore/category',
  ])
    assert.ok(blockedByChrome(url), url);
  for (const url of [
    'https://acme.test/',
    'http://localhost:3000/',
    'https://google.com/',
    undefined,
  ])
    assert.equal(blockedByChrome(url), false, url);
});

test('more pages Chrome blocks: its other schemes, and the Web Store with a query', () => {
  for (const url of [
    'chrome-untrusted://terminal/',
    'chrome-search://local-ntp/',
    'https://chromewebstore.google.com?hl=fr',
    'https://chrome.google.com/webstore#top',
  ])
    assert.ok(blockedByChrome(url), url);
});

test('the issues list filter: the team, then each filtered field', () => {
  assert.deepEqual(issueFilter(undefined, []), {});
  assert.deepEqual(
    issueFilter('t1', [
      { field: 'project', value: 'p1' },
      { field: 'label', value: 'l1' },
      { field: 'label', value: 'l2' },
      { field: 'priority', value: 2 },
    ]),
    {
      team: { id: { eq: 't1' } },
      project: { id: { in: ['p1'] } },
      priority: { in: [2] },
      labels: { some: { id: { in: ['l1', 'l2'] } } },
    },
  );
});

test("MAS-243: a team's estimate scale, as Linear shows it", () => {
  const ids = (type: string, zero = false, extended = false) =>
    estimateScale(type, zero, extended).map((e) => e.id);
  assert.deepEqual(ids('fibonacci'), ['1', '2', '3', '5', '8']);
  assert.deepEqual(ids('exponential', true, true), ['0', '1', '2', '4', '8', '16', '32', '64']);
  assert.deepEqual(ids('notUsed'), []);
  assert.deepEqual(
    estimateScale('tShirt', true, true).map((e) => e.name),
    ['0', 'XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL'],
  );
});

test('MAS-243: the issues list filters on every field of the board', () => {
  assert.deepEqual(
    issueFilter('t1', [
      { field: 'assignee', value: 'u1' },
      { field: 'state', value: 's1' },
      { field: 'cycle', value: 'c1' },
      { field: 'estimate', value: 3 },
      { field: 'dueDate', value: '2027-01-15' },
      { field: 'milestone', value: 'm1' },
    ]),
    {
      team: { id: { eq: 't1' } },
      assignee: { id: { in: ['u1'] } },
      state: { id: { in: ['s1'] } },
      cycle: { id: { in: ['c1'] } },
      projectMilestone: { id: { in: ['m1'] } },
      estimate: { in: [3] },
      dueDate: { eq: '2027-01-15' },
    },
  );
});

test('label groups: one of each group must match, any label within a group', () => {
  const group: Record<string, string> = { senior: 'level', junior: 'level', bug: 'type' };
  assert.deepEqual(
    issueFilter(
      undefined,
      [
        { field: 'label', value: 'senior' },
        { field: 'label', value: 'junior' },
        { field: 'label', value: 'bug' },
      ],
      (id) => group[id],
    ),
    {
      and: [
        { labels: { some: { id: { in: ['senior', 'junior'] } } } },
        { labels: { some: { id: { in: ['bug'] } } } },
      ],
    },
  );
});
