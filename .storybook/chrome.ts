// The extension's Chrome, faked in memory (WXT's fakeBrowser: messages, storage, tabs), plus
// chrome.i18n answering from src/locales in the toolbar's language. Imported first by preview.tsx:
// the code that reads `chrome` must find it already there.
import { fakeBrowser } from 'wxt/testing/fake-browser';
// @ts-expect-error -- a virtual module of main.ts: src/locales, read again when they change
import MESSAGES from 'virtual:pp-messages';

const messages = MESSAGES as Record<string, Record<string, { message: string }>>;

// The language the page loaded with: modules read it once, when they load (LANG in
// src/lib/locale.ts), so the preview reloads the page when the toolbar's language changes.
export const LOADED_LOCALE = sessionStorage.getItem('pp-locale') ?? 'en';
export const locale = { current: LOADED_LOCALE };

const i18n = {
  getMessage: (key: string, subs: string | string[] = []) =>
    key === '@@ui_locale'
      ? locale.current
      : (messages[locale.current]?.[key]?.message.replace(
          /\$(\d)/g,
          (_, i: string) => [subs].flat()[Number(i) - 1] ?? '',
        ) ?? ''),
  getUILanguage: () => locale.current,
};
// Not in the fake: the keyboard shortcuts set at chrome://extensions/shortcuts (none set here).
const commands = { getAll: async () => [] };
Object.assign(fakeBrowser, { i18n, commands });
Object.assign(globalThis, { chrome: fakeBrowser, browser: fakeBrowser });
