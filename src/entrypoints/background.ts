import {
  CONTEXT_COMMENT_KEY,
  type ContextCommentRequest,
  type FromBackground,
} from '@/lib/messages';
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
import type { FromPage, RecorderState, ToRecorder } from '@/lib/messages';

const MENU = 'pinpoint-comment';
const menuTitle = (session: boolean) =>
  session ? 'Comment with Pinpoint' : 'Start a review session with Pinpoint';
const inProgress = async () =>
  (await listSessions()).some((s) => s.status === SESSION_STATUS.in_progress);
const syncMenu = async () => {
  const title = menuTitle(await inProgress().catch(() => false));
  await browser.contextMenus.update(MENU, { title }).catch(() => {}); // not created yet
};

export default defineBackground(() => {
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

  // Clicking the toolbar icon opens the side panel.
  browser.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

  // Keep the content script registered exactly on the sites the reviewer allowed.
  browser.permissions.onAdded.addListener(syncContentScript);
  browser.permissions.onRemoved.addListener(syncContentScript);
  browser.storage.local.onChanged.addListener((changes) => {
    if (changes.allowed_sites) void syncContentScript();
  });
  browser.runtime.onInstalled.addListener(() => {
    void syncContentScript();
    void browser.contextMenus
      .removeAll()
      .then(() =>
        browser.contextMenus.create({ id: MENU, title: menuTitle(false), contexts: ['all'] }),
      )
      .then(syncMenu);
  });
  // The menu says what it will do: comment while a session is in progress, start one otherwise.
  void syncMenu();
  browser.storage.session.onChanged.addListener((changes) => {
    if (changes[DB_CHANGED]) void syncMenu();
  });

  // Right-click › Pinpoint: open the panel (only allowed right now, in the click). With a session
  // in progress, it then starts selecting: a comment always starts with the reviewer's own
  // selection. Without one, it starts a session, as Start session does; the panel opens on it.
  // The site is allowed in the same click: without it, neither a session nor a comment can work
  // there. Chrome asks only once for all sites; then it's just added to Pinpoint's list.
  browser.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId !== MENU || !tab?.windowId) return;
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
          const request: ContextCommentRequest = { at: Date.now() };
          return browser.storage.session.set({ [CONTEXT_COMMENT_KEY]: request });
        }
        // As Start session in the panel: Linear is needed only to send.
        await createSession({ metadata: environment() });
      });
  });

  // Alt+Shift+S: open the side panel and ask it to start selecting in the current tab.
  browser.commands.onCommand.addListener((command, tab) => {
    if (command !== 'select-element' || !tab?.windowId) return;
    void browser.sidePanel
      .open({ windowId: tab.windowId })
      .then(() =>
        browser.runtime
          .sendMessage({ type: 'pinpoint:shortcut-select' } satisfies FromBackground)
          .catch(() => {}),
      );
  });
});
