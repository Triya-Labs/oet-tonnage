import { defineConfig } from 'vitest/config';

// One `pnpm test` runs every workspace package's own vitest config.
export default defineConfig({
  test: {
    projects: ['packages/*/vitest.config.ts', 'apps/*/vitest.config.ts'],
  },
});
