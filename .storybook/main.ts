// Storybook shows each UI component on its own, in its states (#176). It replaces the gallery page.
// Its MCP server (addon-mcp) lets Claude read the components and their stories: http://localhost:6006/mcp
import type { StorybookConfig } from '@storybook/react-vite';
import tailwindcss from '@tailwindcss/vite';
import { generateChromeMessages, parseMessagesFile } from '@wxt-dev/i18n/build';
import { resolve } from 'node:path';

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
  // Outside WXT: the same Tailwind and '@' paths, and the locale lists that Chrome would read.
  viteFinal: async (vite) => ({
    ...vite,
    plugins: [...(vite.plugins ?? []), tailwindcss()],
    resolve: { ...vite.resolve, alias: { '@': resolve('src'), '~': resolve('src') } },
    define: {
      ...vite.define,
      __MESSAGES__: JSON.stringify({ en: await messages('en'), fr: await messages('fr') }),
    },
  }),
};

export default config;
