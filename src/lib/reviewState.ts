// Where the review stands, for the popup (MAS-289 part 2) and the icon's badge (part 4): one
// reading for both, so they never disagree. Pure, so it is unit tested.
import { i18n } from '#i18n';
import { SESSION_STATUS, type SessionView } from './db.ts';

export type Counts = Map<string, { total: number; sent: number; firstPage?: string }>;

// One action each in the popup: none starts a session, active pauses it. A paused or ended session
// is reviewed and sent from the side panel.
export type ReviewState =
  { kind: 'none' } | { kind: 'active'; session: SessionView; total: number; firstPage?: string };

/** `sessions`: newest first, as listSessions gives them. */
export function reviewState(sessions: SessionView[], counts: Counts): ReviewState {
  const active = sessions.find((s) => s.status === SESSION_STATUS.in_progress);
  if (active) {
    const n = counts.get(active.id);
    return { kind: 'active', session: active, total: n?.total ?? 0, firstPage: n?.firstPage };
  }
  return { kind: 'none' };
}

/** What the badge shows: the comment count of the session in progress. */
export function badgeText(state: ReviewState) {
  return state.kind === 'active' ? String(state.total) : '';
}

/**
 * Until it has a name, a session shows a suggestion: the page it was first commented on, or when
 * it started. It isn't saved: sending offers it as the name, to keep or change.
 * `forLinear`: the name sending gives the parent issue, in English like all Linear content
 * (MAS-302); the interface shows it in the reviewer's language.
 */
export function suggestedName(s: SessionView, firstPage?: string, forLinear = false) {
  const at = new Date(s.created_at);
  const lang = forLinear ? 'en' : undefined;
  const date = at.toLocaleDateString(lang, { day: 'numeric', month: 'short' });
  const time = at.toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' });
  if (forLinear) return firstPage ? `${firstPage} review` : `Review of ${date}, ${time}`;
  if (firstPage) return i18n.t('session.nameOfPage', [firstPage]);
  return i18n.t('session.nameOfTime', [date, time]);
}
