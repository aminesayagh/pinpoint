// Minimal Linear GraphQL client: an OAuth access token (oauth.ts) and fetch, no SDK.
const ENDPOINT = 'https://api.linear.app/graphql';
import { i18n } from '#i18n';
import type { Member } from './mentions.ts';

/**
 * auth: the connection expired or was revoked.
 * rejected: Linear answered and refused; nothing was created.
 * network / server: no clear answer; a write may or may not have happened.
 */
export type LinearErrorKind = 'auth' | 'rejected' | 'network' | 'server';

export const ENDED = i18n.t('linear.ended');

export class LinearError extends Error {
  readonly kind: LinearErrorKind;
  constructor(message: string, kind: LinearErrorKind) {
    super(message);
    this.kind = kind;
  }
}

interface GqlBody<T> {
  data?: T;
  errors?: { message: string; extensions?: { type?: string; code?: string } }[];
}

export async function gql<T>(
  token: string,
  query: string,
  variables: Record<string, unknown> = {},
  fetchImpl: typeof fetch = fetch,
): Promise<T> {
  let res: Response;
  try {
    res = await fetchImpl(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(30_000),
    });
  } catch (e) {
    throw new LinearError(i18n.t('linear.unreachable', [(e as Error).message]), 'network');
  }
  const body = (await res.json().catch(() => undefined)) as GqlBody<T> | undefined;
  const errors = body?.errors ?? [];
  const authFailed =
    res.status === 401 ||
    errors.some(
      (e) =>
        /authentication/i.test(e.extensions?.type ?? '') ||
        e.extensions?.code === 'AUTHENTICATION_ERROR',
    );
  if (authFailed) {
    throw new LinearError(ENDED, 'auth');
  }
  if (res.status >= 500)
    throw new LinearError(i18n.t('linear.serverError', [res.status]), 'server');
  if (errors.length) throw new LinearError(errors.map((e) => e.message).join('; '), 'rejected');
  // Accepted but unreadable: the change may have been made, so it is uncertain, never refused.
  if (res.ok && !body?.data)
    throw new LinearError(i18n.t('linear.unreadable', [res.status]), 'server');
  if (!res.ok || !body?.data) {
    throw new LinearError(i18n.t('linear.unexpected', [res.status]), 'rejected');
  }
  return body.data;
}

export interface Named {
  id: string;
  name: string;
}
export interface Team extends Named {
  key: string;
}

/** The connected person, with their picture when they have one (MAS-221). */
export async function getViewer(token: string) {
  const d = await gql<{ viewer: Named & { avatarUrl?: string | null } }>(
    token,
    'query { viewer { id name avatarUrl } }',
  );
  const { id, name, avatarUrl } = d.viewer;
  return { id, name, avatar_url: avatarUrl ?? undefined };
}

export async function getTeams(token: string) {
  const d = await gql<{ teams: { nodes: Team[] } }>(
    token,
    'query { teams(first: 100) { nodes { id key name } } }',
  );
  return d.teams.nodes.sort((a, b) => a.name.localeCompare(b.name));
}

type Page<T> = { nodes: T[]; pageInfo?: { hasNextPage: boolean } };

/** A team's estimate scale, as Linear shows it (MAS-243): points, or t-shirt sizes for points. */
export function estimateScale(type: string, allowZero: boolean, extended: boolean): Named[] {
  const points: Record<string, number[]> = {
    exponential: [1, 2, 4, 8, 16, ...(extended ? [32, 64] : [])],
    fibonacci: [1, 2, 3, 5, 8, ...(extended ? [13, 21] : [])],
    linear: [1, 2, 3, 4, 5, ...(extended ? [6, 7] : [])],
    tShirt: [1, 2, 3, 5, 8, ...(extended ? [13, 21] : [])],
  };
  const sizes = ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL'];
  const scale = points[type];
  if (!scale) return []; // notUsed: the team doesn't estimate
  return [...(allowZero ? [0] : []), ...scale].map((n) => ({
    id: String(n),
    name: type === 'tShirt' && n ? (sizes[scale.indexOf(n)] ?? String(n)) : String(n),
  }));
}

type TeamMember = Named & { active: boolean };
type State = Named & { position: number };
type Cycle = { id: string; number: number; name: string | null };

/** A label group of the board, such as "Level": Pinpoint shows it as a field of its own. */
export type LabelGroup = Named & { single: boolean };
type Label = Named & { parent: (Named & { groupType: string | null }) | null };

/**
 * What a new issue of the team can be given: its projects (with their milestones), the labels usable
 * in it (workspace and team labels, each with its group if it has one), and, since MAS-243, its active members,
 * statuses, current and coming cycles, and estimate scale. `complete`: Linear gave all the projects
 * and labels. Otherwise one missing here may still exist (past the first page), so it must not be
 * taken for gone.
 */
export async function getTeamOptions(token: string, teamId: string) {
  const d = await gql<{
    team: {
      projects: Page<Named & { projectMilestones: Page<Named> }>;
      members: Page<TeamMember>;
      states: Page<State>;
      cycles: Page<Cycle>;
      issueEstimationType: string;
      issueEstimationAllowZero: boolean;
      issueEstimationExtended: boolean;
    };
    issueLabels: Page<Label>;
  }>(
    token,
    `query($teamId: String!, $teamIdFilter: ID!) {
      team(id: $teamId) {
        projects(first: 100) {
          # ponytail: 25 milestones a project keeps the query light; past that, the list is partial.
          nodes { id name projectMilestones(first: 25) { nodes { id name } pageInfo { hasNextPage } } }
          pageInfo { hasNextPage }
        }
        members(first: 250) { nodes { id name active } pageInfo { hasNextPage } }
        states(first: 50) { nodes { id name position } pageInfo { hasNextPage } }
        cycles(first: 20, filter: { isPast: { eq: false } }) {
          nodes { id number name }
          pageInfo { hasNextPage }
        }
        issueEstimationType
        issueEstimationAllowZero
        issueEstimationExtended
      }
      issueLabels(
        first: 250
        # Group labels (like "Focus") only hold other labels; Linear refuses them on an issue.
        filter: { isGroup: { eq: false }, or: [{ team: { null: true } }, { team: { id: { eq: $teamIdFilter } } }] }
      ) {
        nodes { id name parent { id name groupType } }
        pageInfo { hasNextPage }
      }
    }`,
    // Same id twice: team(id:) takes a String, the label filter an ID.
    { teamId, teamIdFilter: teamId },
  );
  const byName = (a: Named, b: Named) => a.name.localeCompare(b.name);
  const { projects, members, states, cycles } = d.team;
  const labels = d.issueLabels;
  return {
    projects: projects.nodes.map(({ id, name }) => ({ id, name })).sort(byName),
    // Each label with its group: "Senior" belongs to "Level".
    labels: labels.nodes.map((l) => ({ id: l.id, name: l.name, group: l.parent?.id })).sort(byName),
    // A group without a type picks one label, as on the board.
    groups: [
      ...new Map(
        labels.nodes.flatMap((l) =>
          l.parent
            ? [
                [
                  l.parent.id,
                  {
                    id: l.parent.id,
                    name: l.parent.name,
                    single: l.parent.groupType !== 'multiSelect',
                  },
                ],
              ]
            : [],
        ),
      ).values(),
    ].sort(byName) as LabelGroup[],
    members: members.nodes
      .filter((m) => m.active)
      .map(({ id, name }) => ({ id, name }))
      .sort(byName),
    // In the board's order: Backlog, Todo, In Progress…
    states: states.nodes
      .sort((a, b) => a.position - b.position)
      .map(({ id, name }) => ({ id, name })),
    cycles: cycles.nodes
      .sort((a, b) => a.number - b.number)
      .map((c) => ({ id: c.id, name: c.name || i18n.t('settings.cycleNumber', [c.number]) })),
    estimates: estimateScale(
      d.team.issueEstimationType,
      d.team.issueEstimationAllowZero,
      d.team.issueEstimationExtended,
    ),
    // A milestone belongs to a project: offered once the issue has that project.
    milestones: Object.fromEntries(
      projects.nodes.map((p) => [p.id, p.projectMilestones.nodes.sort(byName)]),
    ) as Record<string, Named[]>,
    // Every list whole: a value missing from a cut list may still be on the board.
    complete: [
      projects,
      labels,
      members,
      states,
      cycles,
      ...projects.nodes.map((p) => p.projectMilestones),
    ].every((list) => !list.pageInfo?.hasNextPage),
  };
}

/** The active members of a team, to mention (UC-80). */
export async function getMembers(token: string, teamId: string): Promise<Member[]> {
  const d = await gql<{
    team: { members: { nodes: (Member & { active: boolean; avatarUrl: string | null })[] } };
  }>(
    token,
    `query($teamId: String!) {
      team(id: $teamId) { members(first: 250) { nodes { id name displayName url avatarUrl active } } }
    }`,
    { teamId },
  );
  return d.team.members.nodes
    .filter((m) => m.active)
    .map(({ id, name, displayName, url, avatarUrl }) => ({
      id,
      name,
      displayName,
      url,
      avatarUrl: avatarUrl ?? undefined,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export interface BoardIssue {
  id: string;
  identifier: string;
  title: string;
  url: string;
}

/** The board's filter for the issues list (UC-68): the team, then each filtered field. */
export function issueFilter(
  teamId: string | undefined,
  rows: { field?: string; value: string | number }[],
  groupOf: (labelId: string) => string | undefined = () => undefined,
) {
  const values = (f: string) => rows.filter((r) => r.field === f).map((r) => r.value);
  const filter: Record<string, unknown> = {};
  if (teamId) filter.team = { id: { eq: teamId } };
  if (values('project').length) filter.project = { id: { in: values('project') } };
  if (values('priority').length) filter.priority = { in: values('priority') };
  // Labels of one group: any of them. Of several groups ("Level" and "Type"): one of each.
  const byGroup = Map.groupBy(values('label'), (id) => groupOf(String(id)) ?? '');
  const some = [...byGroup.values()].map((ids) => ({ labels: { some: { id: { in: ids } } } }));
  if (some.length === 1) Object.assign(filter, some[0]);
  else if (some.length) filter.and = some;
  // MAS-243: every other field of the board filters too.
  const byId: [field: string, key: string][] = [
    ['assignee', 'assignee'],
    ['state', 'state'],
    ['cycle', 'cycle'],
    ['milestone', 'projectMilestone'],
  ];
  for (const [field, key] of byId)
    if (values(field).length) filter[key] = { id: { in: values(field) } };
  if (values('estimate').length) filter.estimate = { in: values('estimate') };
  if (values('dueDate').length) filter.dueDate = { eq: values('dueDate')[0] };
  return filter;
}

/** The latest issues that match the filter. */
export async function getIssues(token: string, filter: Record<string, unknown>) {
  // ponytail: the 100 latest, searched in the select; a search on the board if lists grow past it.
  const d = await gql<{ issues: { nodes: BoardIssue[] } }>(
    token,
    `query($filter: IssueFilter) {
      issues(filter: $filter, first: 100, orderBy: updatedAt) { nodes { id identifier title url } }
    }`,
    { filter },
  );
  return d.issues.nodes;
}

export const PRIORITIES = [
  { value: 0, name: 'No priority' },
  { value: 1, name: 'Urgent' },
  { value: 2, name: 'High' },
  { value: 3, name: 'Medium' },
  { value: 4, name: 'Low' },
];
