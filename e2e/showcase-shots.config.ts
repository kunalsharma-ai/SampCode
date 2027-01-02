import { defineConfig } from '@playwright/test';

/**
 * Website screens (2027-01-02): `pnpm --filter @zapx/e2e showcase:images` remakes the real product screens shown on
 * the public website (apps/studio/public/showcase/screens/*.webp) and the sharing picture (og-sampcode.png) from
 * the running app with demo data. Start the API, studio and runtime first (as for e2e, with ALLOW_SIGNUP=true and
 * SIGNUP_RATE_PER_MINUTE raised); this config never starts or stops servers.
 */
export default defineConfig({
  testDir: './showcase-shots',
  timeout: 900_000,
  workers: 1,
  reporter: [['list']],
  use: {
    actionTimeout: 10_000,
    navigationTimeout: 30_000,
    baseURL: process.env.SHOTS_BASE_URL ?? 'http://localhost:3000',
    launchOptions: process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {},
  },
});
