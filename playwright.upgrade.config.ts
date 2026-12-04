import { defineConfig, devices } from '@playwright/test';

// The views on an upgraded volume (#653, layer 3): not the E2E suite, which
// starts servers of its own on empty databases. This run opens the game that
// the Compose job started on the volume of the last release
// (docker/upgrade.sh after) and needs no `pnpm build`:
//   UPGRADE_URL=http://localhost:8080 UPGRADE_MAIL=http://localhost:8025 \
//     pnpm test:upgrade-views
export default defineConfig({
  testDir: 'e2e-upgrade',
  // Not `*.spec.ts`: those are the specs of the E2E suite and belong to its areas (e2e/areas.json).
  testMatch: '*.check.ts',
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  ['use']: {
    baseURL: process.env.UPGRADE_URL ?? 'http://localhost:8080',
    trace: 'off',
    launchOptions: process.env.PW_CHROMIUM_PATH
      ? { executablePath: process.env.PW_CHROMIUM_PATH }
      : {},
  },
  projects: [{ name: 'desktop', ['use']: { ...devices['Desktop Chrome'] } }],
});
