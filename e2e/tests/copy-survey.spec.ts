/**
 * Copy survey (Kunal, 2026-12-26): a Copy button on every survey (All surveys, dashboard, survey page) makes a
 * draft copy with the survey design only: no sample, vendors, data, launch type or publishing.
 * Set SHOTS=<folder> to also save screenshots.
 */
import { expect, test, type Page } from '@playwright/test';
import { createSurvey } from './survey-helper';
import { ensureLaunchCountry } from './confirm-helper';

const run = `cs${Date.now().toString(36)}`;
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};
const definition = {
  schemaVersion: 1,
  title: 'Coffee study',
  welcome: 'Thank you for taking part.',
  intro: { enabled: true, title: 'Before you begin', instructions: '- About 5 minutes.', startLabel: 'Start' },
  pages: [
    { id: 'P1', title: 'Screener', questions: [{ id: 'AGE', type: 'numeric', text: 'How old are you?', min: 0, max: 120 }] },
    { id: 'P2', title: 'Habits', questions: [{ id: 'WHY', type: 'open', text: 'Why do you drink coffee?' }] },
  ],
  settings: { capi: { gps: 'required' } },
};

test('copy a survey with its design only, from every survey list and the survey page', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Copy ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  const id = await createSurvey(page, `Coffee ${run}`);
  const headers = { 'x-zapx-csrf': '1' };
  expect((await page.request.put(`/api/surveys/${id}/draft`, { data: { definition }, headers })).ok()).toBe(true);
  await ensureLaunchCountry(page, id);
  expect((await page.request.post(`/api/surveys/${id}/publish`, { headers })).ok()).toBe(true);
  expect((await page.request.put(`/api/surveys/${id}/target`, { data: { targetCompletes: 200 }, headers })).ok()).toBe(true);
  expect((await page.request.put(`/api/surveys/${id}/phone`, { data: { enabled: true }, headers })).ok()).toBe(true);

  // Dashboard and All surveys: a Copy button on each survey.
  await page.goto('/');
  await expect(page.getByTestId('dashboard-surveys').getByRole('button', { name: `Copy survey Coffee ${run}` })).toBeVisible();
  await page.goto('/surveys');
  await expect(page.getByTestId('survey-table').getByRole('button', { name: `Copy survey Coffee ${run}` })).toBeVisible();
  await shot(page, 'copy-all-surveys');

  // Survey page: Copy at the top, a name, what is copied and what is left out.
  await page.goto(`/surveys/${id}`);
  await page
    .getByRole('button', { name: `Copy survey Coffee ${run}` })
    .first()
    .click();
  const dialog = page.getByTestId('copy-survey-dialog');
  await expect(dialog).toContainText('All pages (sections) and questions');
  await expect(dialog).toContainText('Launch type: phone app and CAPI settings');
  await dialog.getByLabel('Name of the copy').fill(`Coffee wave 2 ${run}`);
  await shot(page, 'copy-dialog');
  await dialog.getByRole('button', { name: 'Copy survey', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: `Coffee wave 2 ${run}` })).toBeVisible();
  await expect(page.getByTestId('autosave-state').locator('..')).toContainText('Draft');
  // Kunal 2026-12-28: no version line or survey ID in the top bar; Copy and Full page are icon-only with a hover hint.
  await expect(page.getByTestId('autosave-state').locator('..')).not.toContainText('live version');
  await expect(page.getByTestId('autosave-state').locator('..')).not.toContainText(/ID [a-z0-9]{20,}/);
  await expect(page.getByTestId('full-page-toggle')).toHaveText('');
  await expect(page.getByTestId('full-page-toggle')).toHaveAttribute('data-tip', /Full page/);
  await expect(page.getByTestId('copy-survey')).toHaveText('');
  await shot(page, 'copy-opened');

  const copyId = page.url().split('/surveys/')[1].split(/[?#]/)[0];
  const draft = await (await page.request.get(`/api/surveys/${copyId}/draft`)).json();
  expect(draft.version.definition.pages.map((p: { title: string }) => p.title)).toEqual(['Screener', 'Habits']);
  expect(draft.version.definition.intro).toMatchObject({ enabled: true, title: 'Before you begin' });
  expect(draft.version.definition.settings.capi?.gps ?? 'off').toBe('off');
  expect(await (await page.request.get(`/api/surveys/${copyId}/phone`)).json()).toMatchObject({ inPhoneApp: false, published: false });
  const detail = await (await page.request.get(`/api/surveys/${copyId}`)).json();
  expect(detail.targetCompletes ?? null).toBeNull();
});
