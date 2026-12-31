/**
 * Status dropdown in the survey top bar (Kunal, 2026-12-28, made a dropdown 2026-12-29): change a survey's status
 * (Draft, Live, Hold, Closed) inside the survey, without going back to All surveys.
 * - A draft shows Draft; Live publishes it (with the online / phone choice); Hold and Closed wait for the first publish.
 * - Once published, Draft can't be chosen again; Live, Hold and Closed switch the field status (Close asks first).
 * Also the tidied top bar (2026-12-29): icon-only save button, Phone next to Publish, no RDG (it is in Quotas & data).
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { LAUNCH_COUNTRY } from './confirm-helper';

const run = `ss${Date.now().toString(36)}`;
const csrf = { 'x-zapx-csrf': '1' };

/** SHOTS=<dir> saves the top bar for the docs. */
const shot = async (page: Page, name: string) => {
  if (!process.env.SHOTS) return;
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.locator('header.nx-head').screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};
const statusOf = async (page: Page, id: string) => (await (await page.request.get(`/api/surveys/${id}`)).json()).status as string;
const option = (sw: Locator, label: string) => sw.locator('option', { hasText: new RegExp(`^${label}$`) });

// Wide light screen, like Kunal's, for the screenshots.
test.use({ viewport: { width: 1440, height: 900 }, colorScheme: 'light' });

test('survey top bar status dropdown', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Status switch ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  const project = await (await page.request.post('/api/projects', { data: { name: `Status ${run}` }, headers: csrf })).json();
  const survey = await (
    await page.request.post(`/api/projects/${project.id}/surveys`, { data: { name: 'Status survey' }, headers: csrf })
  ).json();

  await page.goto(`/surveys/${survey.id}`);
  const head = page.locator('header.nx-head');
  const sw = page.getByTestId('status-switch');

  // 0. The tidied top bar: one status dropdown (no button per status), icon-only save, Phone next to Publish, no RDG.
  await expect(head.getByRole('combobox', { name: 'Survey status' })).toBeVisible();
  await expect(head.getByRole('button', { name: 'Live', exact: true })).toHaveCount(0);
  await expect(head.getByRole('button', { name: 'RDG' })).toHaveCount(0);
  const save = page.getByTestId('header-save');
  await expect(save).toHaveAccessibleName('Save draft');
  await expect(save).toHaveText('');
  await expect(save).toHaveAttribute('data-tip', /saved|Save draft now/);
  const launch = head.getByRole('group', { name: 'Launch' });
  await expect(launch.getByTestId('header-phone')).toBeVisible();
  await expect(launch.getByRole('button', { name: 'Publish' })).toBeVisible();

  // 1. Draft: Draft is current, Live can publish, Hold and Closed wait for the first publish.
  await expect(sw).toHaveValue('DRAFT');
  await expect(option(sw, 'Live')).toBeEnabled();
  await expect(option(sw, 'Hold')).toBeDisabled();
  await expect(option(sw, 'Closed')).toBeDisabled();
  await shot(page, 'top-bar-draft');

  // 2. Live publishes, with the same online / phone choice as Publish.
  await sw.selectOption('LIVE');
  const dialog = page.getByTestId('launch-mode-dialog');
  // A survey's first launch needs a country (ADR 0064).
  await dialog.getByTestId('launch-country-select').selectOption(LAUNCH_COUNTRY);
  await dialog.getByTestId('launch-online').check();
  await dialog.getByTestId('launch-confirm').click();
  await expect(page.getByTestId('published-dialog')).toBeVisible();
  await page.getByTestId('published-dialog').getByRole('button', { name: 'Stay here' }).click();
  await expect(sw).toHaveValue('LIVE');
  await expect(option(sw, 'Draft')).toBeDisabled();
  await expect(page.locator('.nx-status-select-wrap')).toHaveAttribute('data-tip', /can’t go back to Draft/);
  expect(await statusOf(page, survey.id)).toBe('LIVE');
  await shot(page, 'top-bar-live');

  // 3. Hold, then Close (asks first), then Live again: all from the top bar.
  await sw.selectOption('PAUSED');
  await expect(sw).toHaveValue('PAUSED');
  expect(await statusOf(page, survey.id)).toBe('PAUSED');
  await shot(page, 'top-bar-hold');

  await sw.selectOption('CLOSED');
  const confirm = page.getByTestId('confirm-dialog');
  await expect(confirm).toContainText('Close this survey?');
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  await expect(sw).toHaveValue('PAUSED');
  await sw.selectOption('CLOSED');
  await confirm.getByRole('button', { name: 'Close survey' }).click();
  await expect(sw).toHaveValue('CLOSED');
  expect(await statusOf(page, survey.id)).toBe('CLOSED');
  await shot(page, 'top-bar-closed');

  await sw.selectOption('LIVE');
  await expect(sw).toHaveValue('LIVE');
  expect(await statusOf(page, survey.id)).toBe('LIVE');

  // 4. RDG is in Quotas & data, next to the exports.
  await page.getByRole('tab', { name: 'Quotas & data' }).click();
  const responses = page.locator('section.panel').filter({ has: page.getByRole('heading', { name: 'Responses' }) });
  await expect(responses.getByRole('button', { name: 'RDG' })).toBeVisible();
  if (process.env.SHOTS) await responses.screenshot({ path: `${process.env.SHOTS}/quotas-data-rdg.png` });
});
