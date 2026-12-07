// UC-71: the session in progress pauses when the reviewer leaves its tab, and resumes when they
// come back. Its tab is the one shown when it went in progress. Kept in memory: a pause the
// reviewer chose (or a session ended meanwhile) is never resumed by coming back.

export interface Watch {
  session: string;
  tab: number;
  /** Paused by leaving its tab, not by the reviewer. */
  held: boolean;
}

/** What showing `tab` does to the watched session: pause it, resume it, or nothing. */
export function tabChange(w: Watch | undefined, tab: number, inProgress?: string) {
  if (!w) return;
  if (tab !== w.tab && !w.held && inProgress === w.session) return 'pause';
  if (tab === w.tab && w.held) return 'resume';
}
