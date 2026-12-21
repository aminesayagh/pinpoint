import type { Preview } from '@storybook/react-vite';
import '@/assets/tailwind.css';

// The extension's texts (i18n.t) come from chrome.i18n: here, from src/locales, in the toolbar's language.
declare const __MESSAGES__: Record<string, Record<string, { message: string }>>;
let lang = 'en';
const g = globalThis as { chrome?: object };
g.chrome = {
  ...g.chrome,
  i18n: {
    getMessage: (key: string, subs: string[] = []) =>
      __MESSAGES__[lang]?.[key]?.message.replace(/\$(\d)/g, (_, i: string) => subs[Number(i) - 1] ?? '') ?? '',
  },
};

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
  decorators: [
    (Story, { globals }) => {
      // As src/lib/theme.ts does in the extension: the `dark` class on the root.
      const dark = globals.theme === 'dark';
      document.documentElement.classList.toggle('dark', dark);
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
      document.body.classList.add('bg-background', 'text-foreground');
      lang = globals.locale;
      // Redrawn when the language changes, so every text is asked again.
      return (
        <div key={lang} className="p-4">
          <Story />
        </div>
      );
    },
  ],
};

export default preview;
