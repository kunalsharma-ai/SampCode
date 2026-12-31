import { defineConfig } from '@playwright/test';

/**
 * Support FAQ pictures (2026-12-31): `pnpm --filter @zapx/e2e faq:images` regenerates every picture in
 * apps/studio/public/support/faq/ from the running app. Start the API, studio and runtime first (as for e2e,
 * with ALLOW_SIGNUP=true and SIGNUP_RATE_PER_MINUTE raised) — this config never starts or stops servers.
 */
export default defineConfig({
  testDir: './faq-shots',
  timeout: 1_800_000,
  workers: 1,
  reporter: [['list']],
  use: {
    actionTimeout: 8_000,
    navigationTimeout: 30_000,
    baseURL: process.env.FAQ_BASE_URL ?? 'http://localhost:3000',
    launchOptions: process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {},
  },
});
