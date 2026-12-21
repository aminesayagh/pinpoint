// The extension's Chrome, faked in memory (WXT's fakeBrowser: messages, storage, tabs), plus
// chrome.i18n answering from src/locales in the toolbar's language. Imported first by preview.tsx:
// the code that reads `chrome` must find it already there.
import { fakeBrowser } from 'wxt/testing/fake-browser';

declare const __MESSAGES__: Record<string, Record<string, { message: string }>>;

export const locale = { current: 'en' };

const i18n = {
  getMessage: (key: string, subs: string | string[] = []) =>
    __MESSAGES__[locale.current]?.[key]?.message.replace(
      /\$(\d)/g,
      (_, i: string) => [subs].flat()[Number(i) - 1] ?? '',
    ) ?? '',
  getUILanguage: () => locale.current,
};
Object.assign(fakeBrowser, { i18n });
Object.assign(globalThis, { chrome: fakeBrowser, browser: fakeBrowser });
