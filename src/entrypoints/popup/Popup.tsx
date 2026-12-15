import { Settings } from 'lucide-react';
import { Show, Variant } from '@/components/Show';
import { Button } from '@heroui/react';
import { useEffect, useState } from 'react';
import { Hint, IconButton } from '@/components/IconButton';
import { commentCounts, listSessions, SESSION_STATUS, setSessionStatus } from '@/lib/db';
import {
  anyBusy,
  BUSY_ELSEWHERE,
  BUSY_MESSAGE,
  busyIn,
  captureBusy,
  openSession,
  pendingStart,
  useStored,
} from '@/lib/store';
import {
  allowIfGranted,
  blockedByChrome,
  injectContentScript,
  requestSiteAccess,
  sitePattern,
} from '@/lib/sites';
import { useLive } from '@/lib/useLive';
import { toBackground } from '@/lib/background';
import { holdRecording } from '@/lib/recorder';
import { plural, reviewState, suggestedName } from '@/lib/reviewState';
import type { OpenSessionRequest } from '@/lib/messages';

// The popup of Pinpoint's icon (MAS-289, UC-148): start, follow and end a session without the side
// panel. Four states, two actions each (session-status on the board). The side panel opens only to
// list the sessions, read the comments, and send them.

/** A request, with when it was made: the side panel and the background drop old ones. */
const stamped = <T extends object>(request: T) => ({ ...request, at: Date.now() });

type Tab = { id?: number; windowId: number; url?: string };

async function load() {
  const [sessions, counts] = await Promise.all([listSessions(), commentCounts()]);
  return reviewState(sessions, counts);
}

export function Popup() {
  const state = useLive(load).value;
  const [tab, setTab] = useState<Tab>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const marks = useStored(captureBusy);

  // UC-03, UC-148: opening the popup allows the site, when Chrome already grants all sites.
  useEffect(() => {
    void browser.tabs.query({ active: true, currentWindow: true }).then(async ([t]) => {
      if (!t) return;
      setTab(t);
      if (t.id && !blockedByChrome(t.url) && (await allowIfGranted(t.url).catch(() => false)))
        await injectContentScript(t.id).catch(() => {});
    });
  }, []);

  /**
   * Opens the side panel on a screen (UC-150 to UC-152), then closes the popup. The screen is
   * written first: the panel taking the focus may close the popup before anything after. The panel
   * is opened in the same click, which Chrome requires.
   */
  function panel(request: Omit<OpenSessionRequest, 'at'>) {
    if (!tab) return;
    // Another screen leaves the session in progress, or opens another: not while a comment is open.
    const active = state?.kind === 'active' ? state.session.id : undefined;
    if (anyBusy(marks) && request.id !== active)
      return setError(busyIn(marks, tab.windowId) ? BUSY_MESSAGE : BUSY_ELSEWHERE);
    const item = openSession(tab.windowId);
    void item.setValue(stamped(request));
    void browser.sidePanel.open({ windowId: tab.windowId }).then(
      () => window.close(),
      (e: Error) => {
        void item.removeValue();
        setError(`Could not open the side panel: ${e.message}`);
      },
    );
  }

  /** UC-05: one click starts it; the site is allowed in the same click if Chrome must ask. */
  function start() {
    if (!tab?.id || !tab.url || busy) return;
    setError(undefined);
    setBusy(true);
    // The background starts it once the site is allowed: Chrome's prompt may close the popup.
    void pendingStart.setValue(stamped({ tabId: tab.id, url: tab.url }));
    // Chrome's prompt, while the click still counts as the reviewer's action.
    void requestSiteAccess(tab.url)
      .then(async (ok) => {
        if (ok) return toBackground('startPending');
        await pendingStart.removeValue();
        setError('Pinpoint can review this site once you allow it.');
      })
      .catch((e: Error) => setError(`Could not start the session: ${e.message}`))
      .finally(() => setBusy(false));
  }

  /** UC-10: ends the session in progress, unless a comment is open on a page. */
  function reviewDone(id: string) {
    if (anyBusy(marks)) {
      return setError(tab && busyIn(marks, tab.windowId) ? BUSY_MESSAGE : BUSY_ELSEWHERE);
    }
    setError(undefined);
    // The tab recording waits too: the side panel, which would hold it, may be closed.
    void setSessionStatus(id, SESSION_STATUS.ended)
      .then(() => holdRecording(id))
      .catch((e: Error) => setError(`Could not end the session: ${e.message}`));
  }

  const blocked = !!tab && (blockedByChrome(tab.url) || !sitePattern(tab.url));
  const action = (label: string, tip: string, onPress: () => void, primary?: boolean) => (
    <Hint label={tip}>
      <Button
        size="sm"
        variant={primary ? 'primary' : 'secondary'}
        className="flex-1"
        isDisabled={!tab || (primary && busy)}
        onPress={onPress}
      >
        {label}
      </Button>
    </Hint>
  );

  let body;
  if (!state) body = null;
  else if (blocked)
    // UC-03: nothing can be reviewed here; the sessions can still be listed.
    body = (
      <>
        <p className="text-sm font-medium">
          {blockedByChrome(tab?.url)
            ? "Chrome doesn't let extensions work on this page."
            : 'Pinpoint reviews websites only.'}
        </p>
        <p className="text-sm text-muted">Open a website to review it.</p>
        <div className="flex gap-2">
          {action('View sessions', 'List your sessions in the side panel', () => panel({}), true)}
        </div>
      </>
    );
  else if (state.kind === 'active') {
    const { session, total, firstPage } = state;
    // UC-149: the session in progress.
    body = (
      <>
        <p className="truncate text-sm font-medium">
          {session.name || suggestedName(session, firstPage)}
        </p>
        <p className="text-sm text-muted">{plural(total, 'comment')}</p>
        <div className="flex gap-2">
          {action('View comments', 'Read the comments in the side panel', () =>
            panel({ id: session.id }),
          )}
          {action(
            'Review done',
            'End the review, then send its comments',
            () => reviewDone(session.id),
            true,
          )}
        </div>
      </>
    );
  } else if (state.kind === 'ended')
    // UC-151: the last session ended with comments not sent yet.
    body = (
      <>
        <p className="text-sm font-medium">Review done.</p>
        <p className="text-sm text-muted">{plural(state.unsent, 'comment')} not sent yet.</p>
        <div className="flex gap-2">
          {action('Start session', 'Start a new review of this site', start)}
          {action(
            'Send comments',
            'Send them from the side panel',
            () => panel({ id: state.session.id }),
            true,
          )}
        </div>
      </>
    );
  else
    body = (
      <>
        <p className="text-sm font-medium">Review this site.</p>
        <p className="text-sm text-muted">Start a session, then click what needs a change.</p>
        <div className="flex gap-2">
          {action('View sessions', 'List your sessions in the side panel', () => panel({}))}
          {action('Start session', 'Start a review of this site', start, true)}
        </div>
      </>
    );

  const screen = !state ? 'loading' : blocked ? 'blocked' : state.kind;

  return (
    <main className="flex flex-col gap-3 p-3">
      <header className="flex items-center gap-2">
        <img src="/icon/32.png" alt="" className="size-5" />
        <h1 className="flex-1 text-sm font-semibold">Pinpoint</h1>
        <IconButton
          label="Settings"
          size="sm"
          variant="ghost"
          isDisabled={!tab}
          onPress={() => panel({ settings: true })}
        >
          <Settings size={16} />
        </IconButton>
      </header>
      {/* One state at a time: each fades into the next (Start session, Review done). */}
      <Variant value={screen} className="flex flex-col gap-3" views={{ [screen]: () => body }} />
      <Show when={error} as="p" role="alert" className="text-sm text-danger">
        {error}
      </Show>
    </main>
  );
}
