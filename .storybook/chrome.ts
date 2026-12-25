// The extension's Chrome, faked in memory (WXT's fakeBrowser: messages, storage, tabs), plus
// chrome.i18n answering from src/locales in the toolbar's language. Imported first by preview.tsx:
// the code that reads `chrome` must find it already there.
import { fakeBrowser } from 'wxt/testing/fake-browser';
// @ts-expect-error -- a virtual module of main.ts: src/locales, read again when they change
import MESSAGES from 'virtual:pp-messages';

const messages = MESSAGES as Record<string, Record<string, { message: string }>>;

export const locale = { current: 'en' };

const i18n = {
  getMessage: (key: string, subs: string | string[] = []) =>
    messages[locale.current]?.[key]?.message.replace(
      /\$(\d)/g,
      (_, i: string) => [subs].flat()[Number(i) - 1] ?? '',
    ) ?? '',
  getUILanguage: () => locale.current,
};
// Not in the fake: the keyboard shortcuts set at chrome://extensions/shortcuts (none set here).
const commands = { getAll: async () => [] };
Object.assign(fakeBrowser, { i18n, commands });
Object.assign(globalThis, { chrome: fakeBrowser, browser: fakeBrowser });
