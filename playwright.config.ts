import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  // Le rendu WebGL logiciel de la CI est lent : délais larges.
  timeout: 90_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL: 'http://127.0.0.1:4173',
    headless: true,
  },
  webServer: {
    command: 'npm run build && npm run preview -- --host 127.0.0.1 --port 4173 --strictPort',
    url: 'http://127.0.0.1:4173/Boulder-Problem-3d/',
    reuseExistingServer: true,
  },
});
