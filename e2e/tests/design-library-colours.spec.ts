/**
 * Issues #242 and #263 (ADR 0099): a light library design must look like its thumbnail in the Design preview,
 * after saving and reloading, and for respondents, even when the viewer's device is in dark mode. Before the fix
 * a dark-mode device got the built-in dark palette (#0f1219 page, #7c9bff buttons) instead of the design.
 * Set SHOTS=<folder> to also save screenshots.
 */
import { expect, test, type Page } from '@playwright/test';
import { ensureLaunchCountry } from './confirm-helper';

const run = `dc${Date.now().toString(36)}`;
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};
const rgb = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
};

/** Page, text and button colours of the library designs checked here (packages/survey-schema/src/designs.ts). */
const DESIGNS: Record<string, { background: string; text: string; accent: string }> = {
  warm: { background: '#fbf6f1', text: '#2a1d14', accent: '#c2410c' },
  corporate: { background: '#eef2f7', text: '#0f172a', accent: '#1d4ed8' },
  editorial: { background: '#f7f5f0', text: '#111111', accent: '#1f2937' },
  clinical: { background: '#f3f7f7', text: '#12201f', accent: '#0f766e' },
  midnight: { background: '#0b1220', text: '#e6edf7', accent: '#38bdf8' },
};

const definition = {
  schemaVersion: 1,
  title: 'Design colours',
  pages: [
    {
      id: 'P1',
      questions: [
        {
          id: 'Q1',
          type: 'single',
          text: 'Which of these best describes you?',
          options: [
            { code: 1, label: 'Option A' },
            { code: 2, label: 'Option B' },
          ],
        },
      ],
    },
  ],
};

// The whole test runs with the device in dark mode, as the testers' computers were.
test.use({ colorScheme: 'dark' });

test('library designs keep their own colours in a dark-mode browser', async ({ page, browser }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Design colours ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  const headers = { 'x-zapx-csrf': '1' };
  const call = async (path: string, data: unknown, method: 'post' | 'put' = 'post') => {
    const res = await page.request[method](`/api${path}`, { data, headers });
    expect(res.ok(), `${path}: ${await res.text()}`).toBe(true);
    return res.json();
  };
  const survey = await call('/surveys', { name: 'Design colours', title: 'Acme panel' });
  const surveyId = survey.id ?? survey.survey?.id;
  await call(`/surveys/${surveyId}/draft`, { definition }, 'put');

  await page.goto(`/surveys/${surveyId}`);
  await page.getByRole('tab', { name: 'Design', exact: true }).click();
  const library = page.getByTestId('design-library');
  await expect(library).toBeVisible();
  const root = page.getByTestId('preview-frame').locator('.zx-root').first();
  const next = page.getByTestId('preview-frame').locator('.zx-button:not(.zx-secondary)').first();

  // Every light design previews with its own page colour, not the dark palette.
  for (const key of ['warm', 'corporate', 'clinical', 'editorial']) {
    await library.locator(`[data-design="${key}"]`).click();
    await expect(page.getByTestId('design-pending')).toBeVisible();
    const t = DESIGNS[key]!;
    await expect(root, key).toHaveCSS('background-color', rgb(t.background));
    await expect(root, key).toHaveCSS('color', rgb(t.text));
  }
  // Editorial (the design in issue #263): dark ink button on a paper page.
  await expect(next).toHaveCSS('background-color', rgb(DESIGNS.editorial!.accent));
  await shot(page, 'design-editorial-preview-dark-device');
  await page.getByRole('button', { name: 'Apply design' }).click();
  await expect(library.locator('[data-design="editorial"]').getByText('in use')).toBeVisible();

  // A dark design stays dark.
  await library.locator('[data-design="midnight"]').click();
  await expect(root).toHaveCSS('background-color', rgb(DESIGNS.midnight!.background));
  await page.getByRole('button', { name: 'Cancel' }).first().click();
  await expect(root).toHaveCSS('background-color', rgb(DESIGNS.editorial!.background));

  // Saved and reloaded: still Editorial.
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByText(/Saved draft v\d+/)).toBeVisible();
  await page.reload();
  await page.getByRole('tab', { name: 'Design', exact: true }).click();
  await expect(library.locator('[data-design="editorial"]').getByText('in use')).toBeVisible();
  await expect(root).toHaveCSS('background-color', rgb(DESIGNS.editorial!.background));

  // Respondents on a dark-mode phone get the same colours.
  await ensureLaunchCountry(page, surveyId);
  await call(`/surveys/${surveyId}/publish`, {});
  const ctx = await browser.newContext({ baseURL: 'http://localhost:5173', viewport: { width: 390, height: 800 }, colorScheme: 'dark' });
  const r = await ctx.newPage();
  await r.goto(`/s/${surveyId}`);
  await expect(r.getByText('Which of these best describes you?')).toBeVisible();
  await expect(r.locator('.zx-root').first()).toHaveCSS('background-color', rgb(DESIGNS.editorial!.background));
  await expect(r.locator('.zx-button:not(.zx-secondary)').first()).toHaveCSS('background-color', rgb(DESIGNS.editorial!.accent));
  await r.waitForTimeout(800);
  await shot(r, 'respondent-editorial-dark-phone');
  await ctx.close();
});
