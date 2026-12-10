import { inBackground } from '@/lib/background';
import { allowedSites, contextComment, PANEL_PORT, setCaptureBusy } from '@/lib/store';
import { environment } from '@/lib/environment';
import {
  blockedByChrome,
  hasSiteAccess,
  injectContentScript,
  requestSiteAccess,
  sitePattern,
  syncContentScript,
} from '@/lib/sites';
import {
  addInteraction,
  addSessionLog,
  createSession,
  DB_CHANGED,
  getSession,
  listSessions,
  LOG_LEVEL,
  SESSION_STATUS,
} from '@/lib/db';
import {
  SHORTCUTS,
  type CaptureMode,
  type FromPage,
  type FromRecorder,
  type RecorderState,
  type ToRecorder,
} from '@/lib/messages';
import { changeView, clearViews, viewShot, watchViews } from '@/lib/view';
import { RECORDING_ENABLED, startRecording } from '@/lib/recorder';

const MENU = 'pinpoint-comment';
const menuTitle = (session: boolean) =>
  session ? 'Comment with Pinpoint' : 'Start a review session with Pinpoint';
const inProgress = async () =>
  (await listSessions()).some((s) => s.status === SESSION_STATUS.in_progress);
// MAS-229: Chrome records a tab only once the reviewer invoked Pinpoint on it, and a right-click
// counts: this item always can, where the record button of the panel may not.
const MENU_RECORD = 'pinpoint-record';
const syncMenu = async () => {
  const session = await inProgress().catch(() => true); // unsure: keep things as they are
  // Not created yet, on the first run: onInstalled creates them, then syncs.
  await browser.contextMenus.update(MENU, { title: menuTitle(session) }).catch(() => {});
  await browser.contextMenus
    .update(MENU_RECORD, { visible: RECORDING_ENABLED && session })
    .catch(() => {});
  return session;
};

type TabLike = { id?: number; windowId: number; url?: string };

/**
 * Right-click › Pinpoint, and the capture shortcuts (SHORTCUTS): open the panel (only allowed right
 * now, in the gesture).
 * With a session in progress, it then starts selecting: a comment always starts with the
 * reviewer's own selection. Without one, it starts a session, as Start session does; the panel
 * opens on it. The site is allowed in the same gesture: without it, neither a session nor a
 * comment can work there. Chrome asks only once for all sites; then it's just added to
 * Pinpoint's list. The request is left in session storage, where the panel finds it even when
 * it is only opening now.
 */
function commentOrStart(tab: TabLike, mode?: CaptureMode) {
  void browser.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
  const site = tab.id && !blockedByChrome(tab.url) && sitePattern(tab.url) ? tab : undefined;
  // First, while the click still lets Chrome show its prompt (no prompt once all sites are
  // granted). Injecting twice is harmless: the scripts check they are already there.
  const allowed = site
    ? requestSiteAccess(site.url).then((ok) =>
        ok
          ? injectContentScript(site.id!).then(
              () => true,
              () => true,
            )
          : false,
      )
    : Promise.resolve(false);
  // A refused or failed prompt still opens the comment or the session: the panel says the
  // site isn't allowed.
  void allowed
    .catch(() => false)
    .then(() => inProgress())
    .then(async (yes) => {
      if (yes) {
        return contextComment.setValue({ at: Date.now(), windowId: tab.windowId, mode });
      }
      // As Start session in the panel: Linear is needed only to send.
      await createSession({ metadata: environment() });
      // A shortcut asked for a tool: it starts once the panel shows the new session.
      if (mode) await contextComment.setValue({ at: Date.now(), windowId: tab.windowId, mode });
    });
}

export default defineBackground(() => {
  // The toolkit on the page (MAS-232): its tab, and the tab's screen size and color scheme.
  watchViews();
  // The toolkit's and the side panel's requests (lib/background.ts).
  inBackground('whoami', ({ sender }) =>
    sender.tab?.id ? { id: sender.tab.id, windowId: sender.tab.windowId } : undefined,
  );
  inBackground('view', ({ sender, data }) =>
    sender.tab?.id
      ? changeView(sender.tab.id, data).then(
          () => undefined,
          (e: Error) => e.message,
        )
      : 'no tab',
  );
  inBackground('openPanel', ({ sender }) =>
    sender.tab?.windowId
      ? browser.sidePanel.open({ windowId: sender.tab.windowId }).then(
          () => undefined,
          (e: Error) => e.message,
        )
      : 'no window',
  );
  inBackground('viewShot', ({ data }) => viewShot(data).catch(() => undefined));

  // UC-108: the trail of the session in progress, whether the side panel is open or not.
  browser.runtime.onMessage.addListener((m: FromPage) => {
    if (m.type === 'pinpoint:step') void addInteraction(m.page, m.step).catch(() => {});
    // UC-50: the reviewed page's console, kept for the session in progress only.
    if (m.type === 'pinpoint:log')
      void addSessionLog({
        level: LOG_LEVEL[m.entry.level],
        message: m.entry.message,
        page_url: m.entry.page_url,
        logged_at: m.at,
      }).catch(() => {});
  });

  // UC-51: a recording never covers a site the reviewer hasn't allowed, nor a session that isn't
  // in progress, whether the side panel is open or not. Here, since only the background sees the
  // tab change with the panel closed; the recorder pauses or resumes on its word.
  browser.tabs.onUpdated.addListener((tabId, change) => {
    if (!change.url) return;
    void (async () => {
      const rec = (await browser.runtime
        .sendMessage({ type: 'pinpoint:rec-state' } satisfies ToRecorder)
        .catch(() => undefined)) as RecorderState | undefined;
      if (rec?.tabId !== tabId) return;
      const session = await getSession(rec.sessionId);
      const hold =
        session?.status !== SESSION_STATUS.in_progress || !(await hasSiteAccess(change.url));
      // A pause of the reviewer's own stays: only they resume it.
      if (!rec.held && hold !== rec.paused)
        await browser.runtime
          .sendMessage({
            type: hold ? 'pinpoint:rec-pause' : 'pinpoint:rec-resume',
          } satisfies ToRecorder)
          .catch(() => {});
    })();
  });

  // The window marks (captureBusy), written here only, one after another: two writes at once
  // would each keep the other's old value.
  let marks = Promise.resolve();
  const mark = (windowId: number, busy: boolean) =>
    (marks = marks.then(() => setCaptureBusy(windowId, busy)).catch(() => {}));
  inBackground('setBusy', ({ data }) => void mark(data.windowId, data.busy));
  // A side panel closed while a comment was open on the page: its window's mark goes.
  browser.runtime.onConnect.addListener((port) => {
    if (!port.name.startsWith(PANEL_PORT)) return;
    const windowId = Number(port.name.slice(PANEL_PORT.length));
    port.onDisconnect.addListener(() => void mark(windowId, false));
  });
  // A window closed while the background slept (its panel's goodbye unheard): its mark goes too,
  // or it would block ending the session from every other window.
  browser.windows.onRemoved.addListener((windowId) => void mark(windowId, false));

  // Clicking the toolbar icon opens the side panel.
  browser.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

  // Keep the content script registered exactly on the sites the reviewer allowed.
  browser.permissions.onAdded.addListener(syncContentScript);
  browser.permissions.onRemoved.addListener(syncContentScript);
  allowedSites.watch(() => void syncContentScript());
  browser.runtime.onInstalled.addListener(() => {
    void syncContentScript();
    void browser.contextMenus
      .removeAll()
      .then(() =>
        browser.contextMenus.create({ id: MENU, title: menuTitle(false), contexts: ['all'] }),
      )
      .then(() =>
        browser.contextMenus.create({
          id: MENU_RECORD,
          title: 'Record this tab with Pinpoint',
          contexts: ['all'],
          visible: false,
        }),
      )
      .then(syncMenu);
  });
  // The menu says what it will do: comment while a session is in progress, start one otherwise.
  void syncMenu();
  browser.storage.session.onChanged.addListener((changes) => {
    if (!changes[DB_CHANGED]) return;
    // The session ended or was left: its toolkit is gone, and with it the way back from a
    // phone size or dark mode.
    void syncMenu()
      .then((yes) => (yes ? undefined : clearViews()))
      .catch(() => {});
  });

  // Right-click › Pinpoint: see commentOrStart. Record this tab: see MENU_RECORD.
  browser.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId === MENU_RECORD && tab?.id && tab.windowId) {
      const { id, windowId } = tab;
      void browser.sidePanel.open({ windowId }).catch(() => {});
      void (async () => {
        const session = (await listSessions()).find((s) => s.status === SESSION_STATUS.in_progress);
        if (!session) return;
        try {
          await startRecording(session.id, id);
          await browser.runtime
            .sendMessage({ type: 'pinpoint:recording-started' } satisfies FromRecorder)
            .catch(() => {});
        } catch (e) {
          // The panel shows it, as for a recording that ended on an error.
          const ended: FromRecorder = {
            type: 'pinpoint:recording-ended',
            sessionId: session.id,
            error: `Could not record: ${(e as Error).message}`,
          };
          await browser.runtime.sendMessage(ended).catch(() => {});
        }
      })();
      return;
    }
    if (info.menuItemId !== MENU || !tab?.windowId) return;
    commentOrStart(tab as TabLike);
  });

  // The capture shortcuts: as the right-click menu, with their tool. From Chrome when it gave
  // the extension the key, from the page otherwise (SHORTCUTS).
  browser.commands.onCommand.addListener((command, tab) => {
    const mode = SHORTCUTS[command]?.mode;
    if (mode && tab?.windowId) commentOrStart(tab, mode);
  });
  browser.runtime.onMessage.addListener((m: FromPage, sender) => {
    if (m.type === 'pinpoint:shortcut' && sender.tab?.windowId) commentOrStart(sender.tab, m.mode);
  });
});
