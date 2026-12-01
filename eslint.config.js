// ESLint flat config for the whole workspace. Formatting is Prettier's job (eslint-config-prettier
// switches off stylistic rules); `pnpm lint` runs both.
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import prettier from 'eslint-config-prettier';
import globals from 'globals';

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/coverage/**',
      '**/playwright-report/**',
      '**/test-results/**',
      'apps/web/screenshots/**',
      'apps/web/dev-dist/**',
      'datasets/**',
      'docs/adr/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/consistent-type-imports': 'error',
      eqeqeq: ['error', 'always'],
    },
  },
  // Node-side files: scripts, configs, the CLI and kernel tests.
  {
    files: ['scripts/**', '**/*.config.{js,ts,mjs}', 'packages/core/bin/**', 'packages/core/test/**'],
    languageOptions: { globals: { ...globals.node } },
  },
  // The kernel is pure: no DOM, no Node globals, no clock, no randomness (docs/KERNEL.md §12).
  {
    files: ['packages/core/src/**'],
    languageOptions: { globals: {} },
    rules: {
      'no-restricted-globals': ['error', 'window', 'document', 'process', 'localStorage', 'indexedDB'],
      'no-restricted-properties': [
        'error',
        { object: 'Date', property: 'now', message: 'Kernel is deterministic: pass timestamps in.' },
        { object: 'Math', property: 'random', message: 'Kernel is deterministic: pass ids in.' },
      ],
    },
  },
  // The web app.
  {
    files: ['apps/web/src/**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.browser } },
    plugins: { 'react-hooks': reactHooks, 'react-refresh': reactRefresh },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': ['error', { allowConstantExport: true }],
    },
  },
  {
    files: ['apps/web/public/**/*.js'],
    languageOptions: { globals: { ...globals.browser } },
  },
  prettier,
);
