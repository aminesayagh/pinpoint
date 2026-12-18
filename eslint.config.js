import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['.output', '.wxt', 'node_modules'] },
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
  // HeroUI is reached only through src/components/ui, so it can be replaced one component at a time.
  {
    files: ['src/**/*.{ts,tsx}'],
    // The gallery shows HeroUI's original beside ours, until HeroUI is gone.
    ignores: ['src/components/ui/**', 'src/entrypoints/gallery/**'],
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
