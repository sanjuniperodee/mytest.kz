import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: 'list',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3000',
    trace: 'on-first-retry',
    // PLAYWRIGHT_CHANNEL=chrome — установленный Chrome вместо браузера Playwright.
    channel: process.env.PLAYWRIGHT_CHANNEL,
    // Skip decorative motion so assertions never race an entrance animation.
    reducedMotion: 'reduce',
  },
  webServer: process.env.PW_NO_WEB_SERVER
    ? undefined
    : {
        command: 'npm run dev -- --hostname 127.0.0.1 --port 3000',
        cwd: './apps/web',
        url: 'http://127.0.0.1:3000',
        reuseExistingServer: !process.env.CI,
        timeout: 180_000,
      },
});
