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
  initialGlobals: { theme: 'light', locale: 'en' },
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
  afterEach: async () => {
    await document.fonts.ready;
    const crooked = crookedTexts(document.body);
    if (crooked.length) throw new Error(`Texts not on the same line:\n${crooked.join('\n')}`);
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
