import { i18n } from '#i18n';
import { Settings } from 'lucide-react';
import { Show, Variant } from '@/components/Show';
import { Button } from '@/components/ui';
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
import { reviewState, suggestedName } from '@/lib/reviewState';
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
    // A comment open on a page: the side panel checks whether this would lose it, and says so.
    const item = openSession(tab.windowId);
    void item.setValue(stamped(request));
    void browser.sidePanel.open({ windowId: tab.windowId }).then(
      () => window.close(),
      (e: Error) => {
        void item.removeValue();
        setError(i18n.t('toolkit.panelFailed', [e.message]));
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
        setError(i18n.t('popup.allowFirst'));
      })
      .catch((e: Error) => setError(i18n.t('popup.startFailed', [e.message])))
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
      .catch((e: Error) => setError(i18n.t('toolkit.endFailed', [e.message])));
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
          {blockedByChrome(tab?.url) ? i18n.t('popup.chromePage') : i18n.t('popup.websitesOnly')}
        </p>
        <p className="text-sm text-muted">{i18n.t('popup.openWebsite')}</p>
        <div className="flex gap-2">
          {action(
            i18n.t('popup.viewSessions'),
            i18n.t('popup.viewSessionsHint'),
            () => panel({}),
            true,
          )}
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
        <p className="text-sm text-muted">{i18n.t('common.comments', total)}</p>
        <div className="flex gap-2">
          {action(i18n.t('popup.viewComments'), i18n.t('popup.viewCommentsHint'), () =>
            panel({ id: session.id }),
          )}
          {action(
            i18n.t('popup.reviewDone'),
            i18n.t('popup.reviewDoneHint'),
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
        <p className="text-sm font-medium">{i18n.t('popup.ended')}</p>
        <p className="text-sm text-muted">{i18n.t('common.notSentYet', state.unsent)}</p>
        <div className="flex gap-2">
          {action(i18n.t('popup.start'), i18n.t('popup.startNewHint'), start)}
          {action(
            i18n.t('popup.send'),
            i18n.t('popup.sendHint'),
            () => panel({ id: state.session.id }),
            true,
          )}
        </div>
      </>
    );
  else
    body = (
      <>
        <p className="text-sm font-medium">{i18n.t('popup.reviewSite')}</p>
        <p className="text-sm text-muted">{i18n.t('popup.reviewSiteHint')}</p>
        <div className="flex gap-2">
          {action(i18n.t('popup.viewSessions'), i18n.t('popup.viewSessionsHint'), () => panel({}))}
          {action(i18n.t('popup.start'), i18n.t('popup.startHint'), start, true)}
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
          label={i18n.t('common.settings')}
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
