// The stories run as tests in a headless Chromium (Storybook's test toolset, #176):
// `pnpm test-storybook`, or Storybook's test panel and its MCP tool test-run.
import { storybookTest } from '@storybook/addon-vitest/vitest-plugin';
import { playwright } from '@vitest/browser-playwright';
import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      {
        plugins: [
          storybookTest({
            configDir: resolve('.storybook'),
            storybookScript: 'pnpm storybook --ci',
          }),
        ],
        test: {
          name: 'storybook',
          // The stories' pictures are written from the browser; Storybook's plugin refuses it by
          // default. The test server answers this computer only.
          api: { allowWrite: true },
          // One story file at a time: in the browser they share one origin, so one local database
          // that each story empties (fakes.ts resetAll).
          fileParallelism: false,
          browser: {
            enabled: true,
            // Less motion: the accessibility check would measure the contrast of a text mid-fade.
            provider: playwright({ contextOptions: { reducedMotion: 'reduce' } }),
            headless: true,
            commands: {
              /** Motion on or off, for a story that tests a movement: it puts it off again itself. */
              setMotion: ({ page }, on: boolean) =>
                page.emulateMedia({ reducedMotion: on ? 'no-preference' : 'reduce' }),
            },
            instances: [{ browser: 'chromium' }],
            // The default (0.1) doesn't see a card that lost its background: the theme's grays are
            // closer than that to each other.
            expect: {
              toMatchScreenshot: {
                comparatorName: 'pixelmatch',
                // A few pixels of a picture's or a letter's edge are not always drawn the same.
                comparatorOptions: { threshold: 0.02, allowedMismatchedPixels: 3 },
              },
            },
          },
        },
      },
    ],
  },
});
