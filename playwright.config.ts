import { defineConfig, devices } from '@playwright/test';
import path from 'path';

/**
 * FormCheck browser tests.
 *
 * - The page is served by the project's own `server.py --local --port 3939`, so the
 *   tests also prove the server's allow-list has every file the app needs.
 * - Camera: Chromium's fake camera plays a black picture (no person in view).
 * - Pose model: replaced by a stand-in in most tests (see exercises/_helpers.ts);
 *   security.spec.ts loads the real vendored model once.
 *
 * Run:  npm run test:browser
 * If Playwright says its browser is missing, either run `npx playwright install chromium`
 * or point FORMCHECK_CHROMIUM at a Chromium/Chrome program you already have.
 */

// Absolute path required by Chrome's fake video capture flag (forward slashes work everywhere).
const Y4M_STUB = path
  .resolve(__dirname, 'tests/playwright/fixtures/black-frame-320x240.y4m')
  .replace(/\\/g, '/');

const PORT = 3939;
const PYTHON = process.env.FORMCHECK_PYTHON || (process.platform === 'win32' ? 'py' : 'python3');

export default defineConfig({
  testDir: './tests/playwright/exercises',
  outputDir: 'test-results/artifacts',

  timeout: 30_000,
  expect: { timeout: 10_000 },

  fullyParallel: true,
  workers: process.env.CI ? 1 : 2,

  use: {
    baseURL: `http://localhost:${PORT}`,
    headless: true,
    viewport: { width: 390, height: 844 },   // a phone held upright — how the app is really used
    launchOptions: {
      executablePath: process.env.FORMCHECK_CHROMIUM || undefined,
      args: [
        '--use-fake-device-for-media-stream',
        '--use-fake-ui-for-media-stream',
        `--use-file-for-fake-video-capture=${Y4M_STUB}`,
      ],
    },
    permissions: ['camera'],
    navigationTimeout: 15_000,
    actionTimeout: 10_000,
  },

  // The project's own hardened server, in laptop mode (this computer only, plain HTTP).
  webServer: {
    command: `${PYTHON} server.py --local --port ${PORT}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 15_000,
  },

  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 } } },
  ],

  reporter: [
    ['list'],
    ['html', { outputFolder: 'test-results/playwright-report', open: 'never' }],
  ],
});
