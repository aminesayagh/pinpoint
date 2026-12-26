// Storybook shows each UI component on its own, in its states (#176). It replaces the gallery page.
// Its MCP server (addon-mcp) lets Claude read the components and their stories: http://localhost:6006/mcp
import type { StorybookConfig } from '@storybook/react-vite';
import tailwindcss from '@tailwindcss/vite';
import { generateChromeMessages, parseMessagesFile } from '@wxt-dev/i18n/build';
import { resolve } from 'node:path';
import { WxtVitest } from 'wxt/testing/vitest-plugin';

const messages = async (lang: string) =>
  generateChromeMessages(await parseMessagesFile(resolve(`src/locales/${lang}.yml`)));

const MESSAGES = 'virtual:pp-messages';

const config: StorybookConfig = {
  stories: ['../src/**/*.stories.tsx'],
  addons: [
    '@storybook/addon-docs',
    '@storybook/addon-a11y',
    '@storybook/addon-vitest',
    '@storybook/addon-mcp',
    // The Performance tab: how smooth a story is while it is used, and what React redraws.
    '@github-ui/storybook-addon-performance-panel/react',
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
      // The locale lists, read again whenever src/locales changes: a key added while Storybook
      // runs shows at once, not empty until a restart.
      {
        name: 'pp-messages',
        resolveId: (id) => (id === MESSAGES ? `\0${MESSAGES}` : undefined),
        async load(id) {
          if (id !== `\0${MESSAGES}`) return;
          for (const lang of ['en', 'fr']) this.addWatchFile(resolve(`src/locales/${lang}.yml`));
          return `export default ${JSON.stringify({ en: await messages('en'), fr: await messages('fr') })};`;
        },
        handleHotUpdate({ file, server }) {
          if (!file.includes('/src/locales/')) return;
          const mod = server.moduleGraph.getModuleById(`\0${MESSAGES}`);
          if (mod) server.moduleGraph.invalidateModule(mod);
          server.ws.send({ type: 'full-reload' });
          return [];
        },
      },
    ],
    // Packages the widgets load late (lazy): bundled up front, or Vite finds them mid-run, reloads,
    // and React ends up twice on the page.
    optimizeDeps: {
      ...vite.optimizeDeps,
      include: [
        ...(vite.optimizeDeps?.include ?? []),
        'react-aria',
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
  }),
};

export default config;
