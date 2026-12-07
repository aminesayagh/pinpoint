import {
  CONTEXT_COMMENT_KEY,
  type ContextCommentRequest,
  type FromBackground,
} from '@/lib/messages';
import { syncContentScript } from '@/lib/sites';
import { addInteraction, addSessionLog, LOG_LEVEL } from '@/lib/db';
import type { FromPage } from '@/lib/messages';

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
    void browser.contextMenus.removeAll().then(() =>
      browser.contextMenus.create({
        id: 'pinpoint-comment',
        title: 'Comment with Pinpoint',
        contexts: ['all'],
      }),
    );
  });

  // Right-click › Comment with Pinpoint: open the panel (only allowed right now, in the click),
  // then ask it to start selecting. A comment always starts with the reviewer's own selection.
  browser.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId !== 'pinpoint-comment' || !tab?.windowId) return;
    void browser.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
    const request: ContextCommentRequest = { at: Date.now() };
    void browser.storage.session.set({ [CONTEXT_COMMENT_KEY]: request });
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
