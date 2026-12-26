import tailwindcss from '@tailwindcss/vite';
import optimizeLocales from '@react-aria/optimize-locales-plugin';
import { resolve } from 'node:path';
import { defineConfig } from 'wxt';

export default defineConfig({
  srcDir: 'src',
  modules: ['@wxt-dev/module-react', '@wxt-dev/i18n/module'],
  vite: (env) => ({
    plugins: [
      tailwindcss(),
      // React Aria's own texts (dates, lists) for Pinpoint's languages only, not its 35 (MAS-223).
      { ...optimizeLocales.vite({ locales: ['en-US', 'fr-FR'] }), enforce: 'pre' },
    ],
    // light-dark() (tokens.css) needs Chrome 123: the CSS is built for it. For an older target,
    // the minifier rewrites it into a trick that needs color-scheme set in a stylesheet, and the
    // page layers set theirs at runtime: their colors broke.
    build: { cssTarget: 'chrome123' },
    // React Scan is a development tool (src/lib/scan.ts): the built extension gets a stand-in.
    resolve:
      env.mode === 'production'
        ? { alias: { 'react-scan': resolve('src/lib/scan-off.ts') } }
        : undefined,
  }),
  hooks: {
    // The emoji picker's list (Frimousse reads Emojibase's files) ships with the extension: no
    // download from a public CDN when a comment box opens (MAS-226). Read from /emojibase/en/.
    'build:publicAssets': (_, assets) => {
      for (const file of ['data.json', 'messages.json'])
        assets.push({
          absoluteSrc: resolve(`node_modules/emojibase-data/en/${file}`),
          relativeDest: `emojibase/en/${file}`,
        });
    },
  },
  manifest: {
    // MAS-302: Chrome's language, English for any language without a list (src/locales).
    default_locale: 'en',
    name: '__MSG_extName__',
    description: '__MSG_extDescription__',
    // Public half of the signing key: fixes the extension id (feekbabdgfcjkmpcknlnfdhgncefojdh), so
    // Linear's OAuth callback https://<id>.chromiumapp.org/ stays the same on every machine (MAS-191).
    // The private key lives outside the repository.
    key: 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAhOxzENmtJgf8LhznXvjEGGuzRy+3TuOaAaMtpP1kwBVUQIr1oWBSPY16s6D0d8LWzCvRWDdYs0if485kvUA7RfJiD7689PXIsJ0Uz9Ek2pNSobfCgNvhRl7GA5er0VZwxhlQhgEpomOPb56LsGDm1EEsEwrQIQa3QpSPp+XbJePRbfFWQDpHTFUd7nPnAlXuyg+ynubgr1meaqS28vytf8UjW9lwRbUO2cieaKkvEuE0JO1yZqS63taURwbbA1oSsnFN7MtxopchxJT8QbOYKVjSEFECA39RUBnNpQc/RbV1PrtAeOhoW3v1Mg+D3UAntClsx4pEMBCxPFxBVTfOtwIDAQAB',
    // identity: Linear sign-in (launchWebAuthFlow).
    permissions: [
      'sidePanel',
      'storage',
      'unlimitedStorage',
      'scripting',
      'tabs',
      'contextMenus',
      'identity',
      // Recording the session's tab (MAS-76): its stream, recorded in an offscreen document.
      'tabCapture',
      'offscreen',
      // The toolkit's screen sizes and dark mode (MAS-237, MAS-238): the reviewed tab is emulated.
      'debugger',
    ],
    // Linear API, the storage host Linear signs screenshot uploads for, and Pinpoint's backend.
    host_permissions: [
      'https://api.linear.app/*',
      'https://storage.googleapis.com/*',
      'http://127.0.0.1:8790/*',
    ],
    // Asked once, on the first Allow: screenshots need it. Pinpoint keeps its own list of
    // allowed sites and only works there (lib/sites.ts).
    optional_host_permissions: ['<all_urls>'],
    action: { default_title: '__MSG_openPinpoint__' },
    // The comment box, the card and the toolkit are extension frames on the reviewed page.
    web_accessible_resources: [
      {
        resources: ['composer.html', 'card.html', 'toolkit.html', 'viewer.html'],
        matches: ['<all_urls>'],
        // No `use_dynamic_url`: Chrome stops debugging a tab when a frame loads from an extension
        // address other than the debugging extension's, and the per-session address counts as
        // one. That ended the phone and tablet sizes each time a comment box or card opened.
        // The cost, accepted (2026-12-08): an allowed site that knows Pinpoint's id can detect it.
      },
    ],
    // MAS-265: one per capture tool of the toolkit (Chrome suggests four keys at most).
    commands: {
      'draw-area': {
        suggested_key: { default: 'Alt+Shift+D' },
        description: '__MSG_toolkit_drawArea__',
      },
      'select-element': {
        suggested_key: { default: 'Alt+Shift+S' },
        description: '__MSG_toolkit_selectElement__',
      },
      'record-box': {
        suggested_key: { default: 'Alt+Shift+R' },
        description: '__MSG_toolkit_recordBox__',
      },
    },
  },
});
