// Storybook shows each UI component on its own, in its states (#176). It replaces the gallery page.
// Its MCP server (addon-mcp) lets Claude read the components and their stories: http://localhost:6006/mcp
import type { StorybookConfig } from '@storybook/react-vite';
import tailwindcss from '@tailwindcss/vite';
import { generateChromeMessages, parseMessagesFile } from '@wxt-dev/i18n/build';
import { resolve } from 'node:path';
import { WxtVitest } from 'wxt/testing/vitest-plugin';

const messages = async (lang: string) =>
  generateChromeMessages(await parseMessagesFile(resolve(`src/locales/${lang}.yml`)));

const config: StorybookConfig = {
  stories: ['../src/**/*.stories.tsx'],
  addons: [
    '@storybook/addon-docs',
    '@storybook/addon-a11y',
    '@storybook/addon-vitest',
    '@storybook/addon-mcp',
  ],
  framework: '@storybook/react-vite',
  features: { componentsManifest: true },
  core: { disableTelemetry: true },
  // The emoji picker's list, served where the extension serves it (wxt.config.ts).
  staticDirs: [{ from: '../node_modules/emojibase-data/en', to: '/emojibase/en' }],
  // Outside WXT: WXT's own test setup (its paths, its auto-imports, and `browser` as an in-memory
  // fake Chrome), Tailwind, and the locale lists that Chrome would read.
  viteFinal: async (vite) => ({
    ...vite,
    plugins: [
      ...(vite.plugins ?? []),
      // Its API mock also adds a Vitest-only setup file: chrome.ts and the alias below do its job.
      ...(await WxtVitest()).filter((p) => p.name !== 'wxt:extension-api-mock'),
      tailwindcss(),
    ],
    // Packages the widgets load late (lazy): bundled up front, or Vite finds them mid-run, reloads,
    // and React ends up twice on the page.
    optimizeDeps: {
      ...vite.optimizeDeps,
      include: [
        ...(vite.optimizeDeps?.include ?? []),
        'frimousse',
        'yet-another-react-lightbox',
        '@react-aria/utils',
        'idb',
        'motion/react',
        'wxt/utils/storage',
        'wxt/browser',
        '@webext-core/messaging',
      ],
    },
    resolve: {
      ...vite.resolve,
      alias: { 'wxt/browser': resolve('node_modules/wxt/dist/virtual/mock-browser.mjs') },
    },
    define: {
      ...vite.define,
      __MESSAGES__: JSON.stringify({ en: await messages('en'), fr: await messages('fr') }),
    },
  }),
};

export default config;
