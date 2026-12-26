import { i18n } from '#i18n';
import { Settings } from 'lucide-react';
import { Show, Variant } from '@/components/Show';
import { Button } from '@/components/ui';
import { useEffect, useState } from 'react';
import { Hint, IconButton } from '@/components/IconButton';
import { commentCounts, listSessions } from '@/lib/db';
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
import { reviewState, suggestedName } from '@/lib/reviewState';
import type { OpenSessionRequest } from '@/lib/messages';

// The popup of Pinpoint's icon (MAS-289, UC-148): start, follow and end a session without the side
// panel. One action per state (the popup on the board): Start, or Pause, which opens the side
// panel to review and send. A blocked page lists the sessions.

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
    const { id: tabId, url } = tab;
    // The background starts it once the site is allowed: Chrome's prompt closes the popup. Saved
    // before asking: sent together, the closing popup lost it one time in four, and nothing started.
    void pendingStart
      .setValue(stamped({ tabId, url }))
      // Chrome's prompt, while the click still counts as the reviewer's action (a few seconds).
      .then(() => requestSiteAccess(url))
      .then(async (ok) => {
        if (ok) return toBackground('startPending');
        await pendingStart.removeValue();
        setError(i18n.t('popup.allowFirst'));
      })
      .catch((e: Error) => setError(i18n.t('popup.startFailed', [e.message])))
      .finally(() => setBusy(false));
  }

  /**
   * Pause: the session stops taking comments, and the side panel opens on it to review and send.
   * Not while a comment is open on a page: pausing would close it. The panel pauses it (the popup
   * closes as the panel opens).
   */
  function pause(id: string) {
    if (anyBusy(marks)) {
      return setError(tab && busyIn(marks, tab.windowId) ? BUSY_MESSAGE : BUSY_ELSEWHERE);
    }
    setError(undefined);
    panel({ id, pause: true });
  }

  const blocked = !!tab && (blockedByChrome(tab.url) || !sitePattern(tab.url));
  const action = (label: string, tip: string, onPress: () => void) => (
    <Hint label={tip}>
      <Button size="sm" className="flex-1" isDisabled={!tab || busy} onPress={onPress}>
        {label}
      </Button>
    </Hint>
  );

  // One action per state: Start when no session is in progress, Pause when one is.
  let body;
  if (!state) body = null;
  else if (state.kind === 'active') {
    // Pause works on any page, a blocked one too: the side panel opens on the session.
    const { session, total, firstPage } = state;
    // UC-149: the session in progress.
    body = (
      <>
        <p className="truncate text-sm font-medium">
          {session.name || suggestedName(session, firstPage)}
        </p>
        <p className="text-sm text-muted">{i18n.t('common.comments', total)}</p>
        <div className="flex">
          {action(i18n.t('popup.pause'), i18n.t('popup.pauseHint'), () => pause(session.id))}
        </div>
      </>
    );
  } else if (blocked)
    // UC-03: nothing can be reviewed here; the sessions can still be listed.
    body = (
      <>
        <p className="text-sm font-medium">
          {blockedByChrome(tab?.url) ? i18n.t('popup.chromePage') : i18n.t('popup.websitesOnly')}
        </p>
        <p className="text-sm text-muted">{i18n.t('popup.openWebsite')}</p>
        <div className="flex">
          {action(i18n.t('popup.viewSessions'), i18n.t('popup.viewSessionsHint'), () => panel({}))}
        </div>
      </>
    );
  else
    body = (
      <>
        <p className="text-sm font-medium">{i18n.t('popup.reviewSite')}</p>
        <p className="text-sm text-muted">{i18n.t('popup.reviewSiteHint')}</p>
        <div className="flex">
          {action(i18n.t('popup.start'), i18n.t('popup.startHint'), start)}
        </div>
      </>
    );

  const screen = !state
    ? 'loading'
    : state.kind === 'active'
      ? 'active'
      : blocked
        ? 'blocked'
        : state.kind;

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
      {/* One state at a time: each fades into the next (Start session, Pause session). */}
      <Variant value={screen} className="flex flex-col gap-3" views={{ [screen]: () => body }} />
      <Show when={error} as="p" role="alert" className="text-sm text-danger">
        {error}
      </Show>
    </main>
  );
}
