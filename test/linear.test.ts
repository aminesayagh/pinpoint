import assert from 'node:assert/strict';
import { test } from 'node:test';
import { estimateScale, gql, issueFilter, LinearError } from '../src/features/board/linear/api.ts';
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

test("a team's options: label groups, milestones per project, active members to mention", async () => {
  const { getTeamOptions } = await import('../src/features/board/linear/api.ts');
  const page = <T>(nodes: T[], more = false) => ({ nodes, pageInfo: { hasNextPage: more } });
  const team = (labelsMore: boolean) => ({
    data: {
      team: {
        projects: page([
          {
            id: 'p1',
            name: 'Shop',
            projectMilestones: page([
              { id: 'm2', name: 'Beta' },
              { id: 'm1', name: 'Alpha' },
            ]),
          },
        ]),
        members: page([
          {
            id: 'u2',
            name: 'Sara',
            displayName: 'sara',
            url: 'https://l/sara',
            avatarUrl: null,
            active: true,
          },
          {
            id: 'u1',
            name: 'Adam',
            displayName: 'adam',
            url: 'https://l/adam',
            avatarUrl: 'a.png',
            active: true,
          },
          {
            id: 'u3',
            name: 'Gone',
            displayName: 'gone',
            url: 'https://l/gone',
            avatarUrl: null,
            active: false,
          },
        ]),
        states: page([
          { id: 's2', name: 'Todo', position: 2 },
          { id: 's1', name: 'Backlog', position: 1 },
        ]),
        cycles: page([{ id: 'c1', number: 4, name: null }]),
        issueEstimationType: 'notUsed',
        issueEstimationAllowZero: false,
        issueEstimationExtended: false,
      },
      issueLabels: page(
        [
          { id: 'l1', name: 'Bug', parent: null },
          { id: 'l2', name: 'Senior', parent: { id: 'g1', name: 'Level', groupType: null } },
          { id: 'l3', name: 'UI', parent: { id: 'g2', name: 'Area', groupType: 'multiSelect' } },
          { id: 'l4', name: 'Junior', parent: { id: 'g1', name: 'Level', groupType: null } },
        ],
        labelsMore,
      ),
    },
  });
  const real = globalThis.fetch;
  try {
    globalThis.fetch = (async () => Response.json(team(false))) as unknown as typeof fetch;
    const o = await getTeamOptions('key', 't');
    assert.deepEqual(o.groups, [
      { id: 'g2', name: 'Area', single: false },
      { id: 'g1', name: 'Level', single: true },
    ]);
    assert.deepEqual(
      o.labels.map((l) => [l.name, l.group]),
      [
        ['Bug', undefined],
        ['Junior', 'g1'],
        ['Senior', 'g1'],
        ['UI', 'g2'],
      ],
    );
    assert.deepEqual(o.milestones, {
      p1: [
        { id: 'm1', name: 'Alpha' },
        { id: 'm2', name: 'Beta' },
      ],
    });
    assert.deepEqual(o.members, [
      { id: 'u1', name: 'Adam', displayName: 'adam', url: 'https://l/adam', avatarUrl: 'a.png' },
      { id: 'u2', name: 'Sara', displayName: 'sara', url: 'https://l/sara', avatarUrl: undefined },
    ]);
    assert.deepEqual(
      o.states.map((s) => s.name),
      ['Backlog', 'Todo'],
    );
    assert.equal(o.cycles[0]?.id, 'c1');
    assert.deepEqual(o.estimates, []);
    assert.equal(o.complete, true);
    globalThis.fetch = (async () => Response.json(team(true))) as unknown as typeof fetch;
    assert.equal((await getTeamOptions('key', 't')).complete, false, 'a cut list is not whole');
  } finally {
    globalThis.fetch = real;
  }
});
