import { defineConfig } from '@playwright/test';

const PORT = 4180;
/** Specs driven by taps at a phone viewport; the TV projects run everything else. */
const PHONE_SPECS = /phone.*\.spec\.ts/;

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'tv-1080', testIgnore: PHONE_SPECS, use: { viewport: { width: 1920, height: 1080 } } },
    // Android TV WebViews usually report a 960×540 CSS viewport at DPR 2.
    { name: 'tv-540', testIgnore: PHONE_SPECS, use: { viewport: { width: 960, height: 540 }, deviceScaleFactor: 2 }, grep: /@smoke/ },
    // An iPhone in Safari with the toolbar showing: touch only, no keyboard. Chromium, so layout and
    // tap handling are checked here; Safari's own behaviour (sound, screen wake, notch) is not.
    { name: 'phone', testMatch: PHONE_SPECS, use: { viewport: { width: 390, height: 664 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true } },
  ],
  webServer: {
    command: `npm run build && rm -rf test-results/e2e && mkdir -p test-results/e2e && NODE_ENV=production PORT=${PORT} DB_PATH=test-results/e2e/e2e.db OVERRIDES_DIR=test-results/e2e/overrides node src/server/main.ts`,
    url: `http://localhost:${PORT}/api/health`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
