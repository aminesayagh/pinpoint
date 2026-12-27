import { LOADED_LOCALE, locale } from './chrome'; // first: see the file
import type { Preview } from '@storybook/react-vite';
import { sb } from 'storybook/test';
import { MotionConfig } from 'motion/react';
import '@/assets/tailwind.css';
import { resetAll } from './fakes';
import { crookedTexts } from './baselines';

// The team's members come from Linear (through the session's configuration): the page widgets'
// stories give theirs with mocked(useTeamMembers).
sb.mock(import('../src/features/board/useMentions.tsx'), { spy: true });

// Under Vitest only: Storybook's own page has no vitest/browser, and keeps the real date.
const inTests = !!(globalThis as { __vitest_browser__?: boolean }).__vitest_browser__;

// The tests always start on the same day, at noon, and the time runs from there: "8 days ago" is
// the same date in every picture. Here, before the stories load: some read the date as they do.
if (inTests) {
  const real = Date.now;
  const gap = new Date(2026, 11, 27, 12).getTime() - real();
  Date.now = () => real() + gap;
  globalThis.Date = new Proxy(Date, {
    construct: (D, args, target) =>
      Reflect.construct(D, args.length ? args : [D.now()], target) as Date,
  });
}

/**
 * The story looks as its reference picture, one per theme. The pictures stay on this computer
 * (.gitignore): where there are none, the first run makes them and fails, the next ones compare.
 * A wanted change: `pnpm test-storybook <story file> --update`, one file at a time.
 */
async function samePicture(name: string) {
  if (!inTests) return;
  const [{ page }, { expect }] = await Promise.all([import('vitest/browser'), import('vitest')]);
  // The whole window: menus, tooltips and the toolkit float outside the story's own element.
  const { body } = document;
  // The browser draws only what fits in the window, the rest of the picture would be blank: a
  // window as large as the story. The width first: it can change the height. Storybook sets its
  // size again before each story.
  body.style.minHeight = '100vh';
  const { innerWidth, innerHeight } = window;
  const width = Math.max(innerWidth, document.documentElement.scrollWidth);
  if (width > innerWidth) await page.viewport(width, innerHeight);
  const height = Math.ceil(body.getBoundingClientRect().height);
  if (height > innerHeight) await page.viewport(width, height);
  await expect.element(page.elementLocator(body)).toMatchScreenshot(name);
  body.style.minHeight = '';
}

const preview: Preview = {
  globalTypes: {
    theme: {
      description: 'Light or dark, as the browser is set',
      toolbar: { title: 'Theme', icon: 'mirror', items: ['light', 'dark'], dynamicTitle: true },
    },
    locale: {
      description: "Chrome's language",
      toolbar: {
        icon: 'globe',
        items: [
          { value: 'en', title: 'English' },
          { value: 'fr', title: 'Français' },
        ],
        dynamicTitle: true,
      },
    },
  },
  // `STORYBOOK_THEME=dark pnpm test-storybook` runs the tests in dark.
  initialGlobals: { theme: import.meta.env.STORYBOOK_THEME ?? 'light', locale: 'en' },
  parameters: {
    // Accessibility: a violation fails the story's test.
    a11y: {
      test: 'error',
      config: {
        rules: [
          // The emoji picker's library counts its rows and columns from 0: not ours to change.
          {
            id: 'aria-valid-attr-value',
            selector: '*:not([frimousse-row]):not([frimousse-emoji])',
          },
        ],
      },
    },
  },
  // Each story starts from an empty database and a fresh fake Chrome.
  // `parameters.frame`: a frame inside a story, on that story's database.
  beforeEach: ({ parameters }) => (parameters.frame ? undefined : resetAll()),
  // Two texts side by side sit on the same line, in every story.
  afterEach: async ({ globals, id, parameters }) => {
    await document.fonts.ready;
    const crooked = crookedTexts(document.body);
    if (crooked.length) throw new Error(`Texts not on the same line:\n${crooked.join('\n')}`);
    if (parameters.lookCheck !== 'off') await samePicture(`${id}-${globals.theme}`);
  },
  decorators: [
    (Story, { globals }) => {
      // As src/lib/theme.ts does in the extension: the `dark` class on the root.
      const dark = globals.theme === 'dark';
      document.documentElement.classList.toggle('dark', dark);
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
      document.body.classList.add('bg-background', 'text-foreground');
      locale.current = globals.locale;
      // Another language than the one the modules loaded with: loaded again in it (dates).
      if (globals.locale !== LOADED_LOCALE) {
        sessionStorage.setItem('pp-locale', globals.locale);
        location.reload();
      }
      // Redrawn when the language changes, so every text is asked again.
      return (
        // As each extension page: less motion when the system asks for it.
        <MotionConfig reducedMotion="user">
          <div key={locale.current} className="p-4">
            <Story />
          </div>
        </MotionConfig>
      );
    },
  ],
};

export default preview;
