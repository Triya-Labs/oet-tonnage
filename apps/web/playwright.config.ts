import { defineConfig, devices } from '@playwright/test';

// E2E runs against the production build served by `vite preview` (run `pnpm build` first;
// `pnpm check` does). Set PLAYWRIGHT_CHROMIUM_EXECUTABLE to use a preinstalled Chromium.
const executablePath = process.env['PLAYWRIGHT_CHROMIUM_EXECUTABLE'];
const launchOptions = executablePath ? { executablePath } : {};
const PORT = 4173;

export default defineConfig({
  testDir: 'e2e',
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 1 : 0,
  reporter: process.env['CI'] ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'off',
    launchOptions,
  },
  projects: [
    {
      name: 'chromium',
      testIgnore: /screenshots\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], viewport: { width: 1920, height: 1080 } },
    },
    {
      // `pnpm screenshots`: the 1366×768 and 1920×1080, light and dark set every UI PR attaches.
      name: 'screenshots',
      testMatch: /screenshots\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], deviceScaleFactor: 1 },
    },
  ],
  webServer: {
    command: `pnpm exec vite preview --port ${PORT} --strictPort`,
    port: PORT,
    reuseExistingServer: !process.env['CI'],
  },
});
