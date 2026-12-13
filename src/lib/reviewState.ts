// Where the review stands, for the popup (MAS-289 part 2) and the icon's badge (part 4): one
// reading for both, so they never disagree. Pure, so it is unit tested.
import { SESSION_STATUS, type SessionView } from './db.ts';

export type Counts = Map<string, { total: number; sent: number; firstPage?: string }>;

export type ReviewState =
  | { kind: 'none' }
  | { kind: 'active'; session: SessionView; total: number; firstPage?: string }
  /** The session ended last has comments not sent yet. */
  | { kind: 'ended'; session: SessionView; unsent: number };

/** `sessions`: newest first, as listSessions gives them. */
export function reviewState(sessions: SessionView[], counts: Counts): ReviewState {
  const active = sessions.find((s) => s.status === SESSION_STATUS.in_progress);
  if (active) {
    const n = counts.get(active.id);
    return { kind: 'active', session: active, total: n?.total ?? 0, firstPage: n?.firstPage };
  }
  // The session ended last, not the newest: a newer one may have been paused meanwhile.
  const last = sessions
    .filter((s) => s.status === SESSION_STATUS.ended)
    .sort((a, b) => (b.ended_at ?? '').localeCompare(a.ended_at ?? ''))[0];
  const n = last && counts.get(last.id);
  const unsent = n ? n.total - n.sent : 0;
  if (last && unsent > 0) return { kind: 'ended', session: last, unsent };
  return { kind: 'none' };
}

/** What the badge shows: the comment count in progress, "!" when comments wait to be sent. */
export function badgeText(state: ReviewState) {
  if (state.kind === 'active') return String(state.total);
  if (state.kind === 'ended') return '!';
  return '';
}

/**
 * Until it has a name, a session shows a suggestion: the page it was first commented on, or when
 * it started. It isn't saved: sending offers it as the name, to keep or change.
 */
export function suggestedName(s: SessionView, firstPage?: string) {
  if (firstPage) return `${firstPage} review`;
  const at = new Date(s.created_at);
  return `Review of ${at.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}, ${at.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`;
}

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
