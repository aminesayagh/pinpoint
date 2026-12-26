import { i18n } from '#i18n';
import { inBackground } from '@/lib/background';
import {
  allowedSites,
  contextComment,
  CAPTURE_PORT,
  SENDING_PORT,
  pendingStart,
  setCaptureBusy,
} from '@/lib/store';
import { environment } from '@/lib/environment';
import {
  allowGranted,
  blockedByChrome,
  grantedSites,
  hasSiteAccess,
  injectContentScript,
  requestSiteAccess,
  sitePattern,
  syncContentScript,
} from '@/lib/sites';
import {
  addInteraction,
  addSessionLogs,
  inProgressId,
  createSession,
  DB_CHANGED,
  failPendingAnswers,
  getSession,
  listSessions,
  LOG_LEVEL,
  SESSION_STATUS,
  releaseUploads,
} from '@/lib/db';
import {
  listen,
  SHORTCUTS,
  toExtension,
  toTab,
  type CaptureMode,
  type FromPage,
  type FromPanel,
  type FromRecorder,
  type RecorderState,
} from '@/lib/messages';
import { changeView, clearViews, watchViews } from '@/lib/view';
import { RECORDING_ENABLED, startRecording } from '@/lib/recorder';
import { updateBadge, updateBadges } from '@/lib/badge';
import { MSG } from '@/lib/messageNames';
import { runAgent } from '@/features/ai/runAgent';
import { ensureUser } from '@/features/board/linear/linearCache';

const MENU = 'pinpoint-comment';
const menuTitle = (session: boolean) => (session ? i18n.t('menu.comment') : i18n.t('menu.start'));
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
 * Right-click › Pinpoint, and the capture shortcuts (SHORTCUTS). With a session in progress, it
 * starts selecting on the tab: a comment always starts with the reviewer's own selection. Without
 * one, it starts a session, as Start session does, then the shortcut's tool. No side panel: the
 * tab's toolkit takes the request (MAS-289), and shows once the session is in progress. The site is
 * allowed in the same gesture: without it, neither a session nor a comment can work there. Chrome
 * asks only once for all sites; then it's just added to Pinpoint's list.
 */
function commentOrStart(tab: TabLike, mode?: CaptureMode) {
  const site = tab.id && !blockedByChrome(tab.url) && sitePattern(tab.url) ? tab : undefined;
  if (!site) return;
  // First, while the click still lets Chrome show its prompt (no prompt once all sites are
  // granted). Injecting twice is harmless: the scripts check they are already there.
  void requestSiteAccess(site.url)
    .then((ok) => {
      if (!ok) return;
      return injectContentScript(site.id!)
        .catch(() => {})
        .then(() => inProgress())
        .then(async (yes) => {
          // As Start session: Linear is needed only to send.
          if (!yes) await createSession({ metadata: environment() });
          // The right-click menu on a new session only starts it; a shortcut asks for its tool.
          if (yes || mode) await contextComment(site.id!).setValue({ at: Date.now(), mode });
        });
    })
    .catch(() => {});
}

export default defineBackground(() => {
  // The connected person, asked from Linear only when the local data lost it (the comment card
  // showed "?"), and their picture kept as a file.
  void ensureUser().catch(() => {});
  // The toolkit on the page (MAS-232): its tab, and the tab's screen size.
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

  // UC-195: the chat asks for an agent. Here, since the side panel can close during a check.
  // First, the checks cut short when the background last stopped; the new ones wait for that.
  const cleaned = failPendingAnswers().catch(() => {});
  listen<FromPanel>((m, _sender, reply) => {
    if (m.type !== MSG.runAgent) return;
    void cleaned
      .then(() => runAgent(m.sessionId, m.tabId, m.agent))
      .then(reply, (e: Error) => reply(e.message));
    return true; // the answer comes later
  });

  // UC-108: the trail of the session in progress, whether the side panel is open or not.
  // MAS-300: never from a site the reviewer removed, though its page script may still be running.
  // One after another: the trail keeps the order the steps came in, whatever each check takes.
  let saving = Promise.resolve();
  const save = (work: () => Promise<unknown>) =>
    (saving = saving.then(work).then(
      () => {},
      () => {},
    ));
  // MAS-227: console entries are written in groups, every half second: a page that logs a lot
  // costs one write per group, not one per entry.
  let logs: Parameters<typeof addSessionLogs>[0] = [];
  let flush = 0;
  listen<FromPage>((m, sender) => {
    if (m.type !== MSG.step && m.type !== MSG.log) return;
    save(async () => {
      if (!(await hasSiteAccess(sender.tab?.url))) return;
      if (m.type === MSG.step) return addInteraction(m.page, m.step);
      // UC-50: the reviewed page's console, kept for the session in progress only: the one in
      // progress now, even if it ends before the group is written.
      const session_id = await inProgressId();
      if (!session_id) return;
      logs.push({
        session_id,
        level: LOG_LEVEL[m.entry.level],
        message: m.entry.message,
        page_url: m.entry.page_url,
        logged_at: m.at,
      });
      flush ||= self.setTimeout(() => {
        flush = 0;
        const batch = logs;
        logs = [];
        save(() => addSessionLogs(batch));
      }, 500);
    });
  });

  // UC-51: a recording never covers a site the reviewer hasn't allowed, nor a session that isn't
  // in progress, whether the side panel is open or not. Here, since only the background sees the
  // tab change with the panel closed; the recorder pauses or resumes on its word.
  const holdRecording = async (tabId: number, url: string | undefined) => {
    const rec = (await toExtension({ type: MSG.recState })) as RecorderState | undefined;
    if (rec?.tabId !== tabId) return;
    const session = await getSession(rec.sessionId);
    const hold = session?.status !== SESSION_STATUS.in_progress || !(await hasSiteAccess(url));
    // A pause of the reviewer's own stays: only they resume it.
    if (!rec.held && hold !== rec.paused)
      await toExtension({ type: hold ? MSG.recPause : MSG.recResume });
  };
  browser.tabs.onUpdated.addListener((tabId, change) => {
    if (change.url) void holdRecording(tabId, change.url).catch(() => {});
  });
  // MAS-300: the allowed sites changed. Chrome leaves the page script running in pages already
  // open, so those of a removed site are told to stop; those of an allowed site that have none (a
  // site allowed again) get it; the recording pauses or resumes. One run at a time, so a quick
  // remove-then-allow ends with the script on the page.
  let syncing = Promise.resolve();
  const syncPages = () =>
    (syncing = syncing
      .then(async () => {
        const granted = await grantedSites();
        for (const tab of await browser.tabs.query({})) {
          const site = sitePattern(tab.url);
          if (!tab.id || !site) continue;
          if (!granted.includes(site)) await toTab(tab.id, { type: MSG.siteRemoved });
          else if ((await toTab(tab.id, { type: MSG.ping })) !== true)
            await injectContentScript(tab.id).catch(() => {});
        }
        const rec = (await toExtension({ type: MSG.recState })) as RecorderState | undefined;
        const tab = rec && (await browser.tabs.get(rec.tabId).catch(() => undefined));
        if (tab?.id) await holdRecording(tab.id, tab.url);
      })
      .catch(() => {}));

  // The window marks (captureBusy), written here only, one after another: two writes at once
  // would each keep the other's old value.
  let marks = Promise.resolve();
  const mark = (...args: Parameters<typeof setCaptureBusy>) =>
    (marks = marks.then(() => setCaptureBusy(...args)).catch(() => {}));
  const unmarkTab = (tabId: number) => mark((t) => t !== String(tabId));
  // Answered once written: the capture knows its mark is there.
  inBackground('setBusy', async ({ sender, data: busy }) => {
    const tab = sender.tab;
    if (!tab?.id) return;
    if (busy) await mark(() => true, { tabId: tab.id, windowId: tab.windowId });
    else await unmarkTab(tab.id);
  });
  // A page closed or reloaded while a comment was open on it: its window's mark goes.
  browser.runtime.onConnect.addListener((port) => {
    if (!port.name.startsWith(CAPTURE_PORT)) return;
    const tabId = port.sender?.tab?.id;
    if (tabId) port.onDisconnect.addListener(() => void unmarkTab(tabId));
  });
  // Sends running: once the last one's panel is gone, what it left mid-upload is a draft again.
  let sending = 0;
  browser.runtime.onConnect.addListener((port) => {
    if (port.name !== SENDING_PORT) return;
    sending++;
    port.onDisconnect.addListener(() => {
      if (--sending === 0) void releaseUploads().catch(() => {});
    });
  });
  // The browser starting: no send can be running.
  browser.runtime.onStartup.addListener(() => void releaseUploads().catch(() => {}));
  // A window closed while the background slept (its page's goodbye unheard): its mark goes too,
  // or it would block ending the session from every other window.
  browser.windows.onRemoved.addListener((windowId) => void mark((_t, w) => w !== windowId));
  browser.tabs.onRemoved.addListener((tabId) => void unmarkTab(tabId));

  // Clicking the toolbar icon opens the popup (MAS-289), no longer the side panel. Chrome keeps
  // this setting from earlier versions: it is turned off, not just left out.
  void browser.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => {});

  // Keep the content script registered exactly on the sites the reviewer allowed.
  browser.permissions.onAdded.addListener(syncContentScript);
  // The popup's Start session (MAS-289): started here, once the site is allowed, since Chrome's
  // prompt may have closed the popup. One at a time, so it never starts twice.
  let starting = Promise.resolve();
  const startPending = () =>
    (starting = starting
      .then(async () => {
        const p = await pendingStart.getValue();
        if (!p) return;
        if (Date.now() - p.at > 120_000) return void (await pendingStart.removeValue());
        if (!(await allowGranted(p.url))) return; // Chrome hasn't granted it (yet)
        await pendingStart.removeValue();
        await injectContentScript(p.tabId).catch(() => {});
        if (!(await inProgress())) await createSession({ metadata: environment() });
      })
      .catch((e) => console.error('Start session failed', e)));
  inBackground('startPending', () => void startPending());
  browser.permissions.onAdded.addListener(() => void startPending());
  browser.permissions.onRemoved.addListener(() => {
    void syncContentScript();
    void syncPages();
  });
  allowedSites.watch(() => {
    void syncContentScript();
    void syncPages();
  });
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
          title: i18n.t('menu.record'),
          contexts: ['all'],
          visible: false,
        }),
      )
      .then(syncMenu);
  });
  // The menu says what it will do: comment while a session is in progress, start one otherwise.
  void syncMenu();
  // UC-153: the icon tells where the review stands, on every tab; again when a tab changes page.
  void updateBadges();
  browser.tabs.onUpdated.addListener((_id, change, tab) => {
    if (change.url || change.status === 'complete') void updateBadge(tab);
  });
  browser.storage.session.onChanged.addListener((changes) => {
    if (!changes[DB_CHANGED]) return;
    void updateBadges();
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
          await toExtension({ type: MSG.recordingStarted });
        } catch (e) {
          // The panel shows it, as for a recording that ended on an error.
          const ended: FromRecorder = {
            type: MSG.recordingEnded,
            sessionId: session.id,
            error: i18n.t('capture.recordFailed', [(e as Error).message]),
          };
          await toExtension(ended);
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
  listen<FromPage>((m, sender) => {
    if (m.type === MSG.shortcut && sender.tab?.windowId) commentOrStart(sender.tab, m.mode);
  });
});
