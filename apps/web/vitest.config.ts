import { defineProject } from 'vitest/config';
import react from '@vitejs/plugin-react';

// Unit tests for the web app. The PWA plugin is left out on purpose: its virtual modules are only
// imported from src/main.tsx, which unit tests never load.
export default defineProject({
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify('0.0.0-test') },
  test: {
    name: 'web',
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['src/test/setup.ts'],
  },
});
