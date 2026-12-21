import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['.output', '.wxt', 'node_modules', 'storybook-static'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  reactHooks.configs.flat.recommended,
  // Every 'pinpoint:…' name lives in src/lib/messageNames.ts: elsewhere, use MSG and the others.
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/lib/messageNames.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: 'Literal[value=/^pinpoint:/], TemplateElement[value.raw=/^pinpoint:/]',
          message: "Use the name from src/lib/messageNames.ts (MSG…), not the 'pinpoint:…' text.",
        },
      ],
    },
  },
  // HeroUI is gone: UI components come from src/components/ui only (React Aria inside).
  {
    files: ['src/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['@heroui/*'], message: "Import UI components from '@/components/ui'." },
          ],
        },
      ],
    },
  },
);
