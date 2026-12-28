/**
 * Status switcher in the survey top bar (Kunal, 2026-12-28): change a survey's status (Draft, Live, Hold, Closed)
 * inside the survey, without going back to All surveys.
 * - A draft shows Draft; Live publishes it (with the online / phone choice); Hold and Closed wait for the first publish.
 * - Once published, Draft can't be chosen again; Live, Hold and Closed switch the field status (Close asks first).
 */
import { expect, test, type Page } from '@playwright/test';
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

test('survey top bar status switcher', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Status switch ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  const project = await (await page.request.post('/api/projects', { data: { name: `Status ${run}` }, headers: csrf })).json();
  const survey = await (
    await page.request.post(`/api/projects/${project.id}/surveys`, { data: { name: 'Status survey' }, headers: csrf })
  ).json();

  await page.goto(`/surveys/${survey.id}`);
  const sw = page.getByTestId('status-switch');
  const btn = (name: string) => sw.getByRole('button', { name, exact: true });

  // 1. Draft: Draft is current, Live can publish, Hold and Closed wait for the first publish.
  await expect(btn('Draft')).toHaveAttribute('aria-pressed', 'true');
  await expect(btn('Live')).toBeEnabled();
  await expect(btn('Hold')).toBeDisabled();
  await expect(btn('Closed')).toBeDisabled();
  await shot(page, 'status-switch-draft');

  // 2. Live publishes, with the same online / phone choice as Publish.
  await btn('Live').click();
  const launch = page.getByTestId('launch-mode-dialog');
  // A survey's first launch needs a country (ADR 0064).
  await launch.getByTestId('launch-country-select').selectOption(LAUNCH_COUNTRY);
  await launch.getByTestId('launch-online').check();
  await launch.getByTestId('launch-confirm').click();
  await expect(page.getByTestId('published-dialog')).toBeVisible();
  await page.getByTestId('published-dialog').getByRole('button', { name: 'Stay here' }).click();
  await expect(btn('Live')).toHaveAttribute('aria-pressed', 'true');
  await expect(btn('Draft')).toBeDisabled();
  await expect(btn('Draft')).toHaveAttribute('title', /can’t go back to Draft/);
  expect(await statusOf(page, survey.id)).toBe('LIVE');

  // 3. Hold, then Close (asks first), then Live again: all from the top bar.
  await btn('Hold').click();
  await expect(btn('Hold')).toHaveAttribute('aria-pressed', 'true');
  expect(await statusOf(page, survey.id)).toBe('PAUSED');
  await shot(page, 'status-switch-hold');

  await btn('Closed').click();
  const confirm = page.getByTestId('confirm-dialog');
  await expect(confirm).toContainText('Close this survey?');
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  await expect(btn('Hold')).toHaveAttribute('aria-pressed', 'true');
  await btn('Closed').click();
  await confirm.getByRole('button', { name: 'Close survey' }).click();
  await expect(btn('Closed')).toHaveAttribute('aria-pressed', 'true');
  expect(await statusOf(page, survey.id)).toBe('CLOSED');
  await shot(page, 'status-switch-closed');

  await btn('Live').click();
  await expect(btn('Live')).toHaveAttribute('aria-pressed', 'true');
  expect(await statusOf(page, survey.id)).toBe('LIVE');
  await shot(page, 'status-switch-live');
});
