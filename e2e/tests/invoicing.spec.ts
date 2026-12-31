/**
 * Survey invoicing (Kunal, 2026-12-30, ADR 0070): after Closed the status list offers Invoicing, which opens the
 * survey's Invoice tab: billing set-up, totals, Sent / Paid, PDF and Excel downloads.
 */
import { expect, test, type Page } from '@playwright/test';
import { LAUNCH_COUNTRY } from './confirm-helper';

const run = `iv${Date.now().toString(36)}`;
const csrf = { 'x-zapx-csrf': '1' };
const statusOf = async (page: Page, id: string) => (await (await page.request.get(`/api/surveys/${id}`)).json()).status as string;
/** SHOTS=<dir> saves screenshots for the docs. */
const shot = async (page: Page, name: string, full = false) => {
  if (!process.env.SHOTS) return;
  // A full-page shot cuts the fixed menu, so grow the window to the page height instead.
  if (full) await page.setViewportSize({ width: 1440, height: await page.evaluate(() => document.documentElement.scrollHeight) });
  await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
  if (full) await page.setViewportSize({ width: 1440, height: 900 });
};

test.use({ viewport: { width: 1440, height: 900 }, colorScheme: 'light' });

test('invoice a closed survey', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Invoicing ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  const client = await (
    await page.request.post('/api/companies', {
      data: { kind: 'CLIENT', name: `Acme Research ${run}`, address: '1 Market Street, Springfield' },
      headers: csrf,
    })
  ).json();
  const project = await (
    await page.request.post('/api/projects', { data: { name: `Invoice ${run}`, clientId: client.id }, headers: csrf })
  ).json();
  const survey = await (
    await page.request.post(`/api/projects/${project.id}/surveys`, { data: { name: 'Brand tracker wave 1' }, headers: csrf })
  ).json();

  await page.goto(`/surveys/${survey.id}`);
  const sw = page.getByTestId('status-switch');
  const invoicing = sw.locator('option', { hasText: /^Invoicing$/ });
  await expect(invoicing).toBeDisabled();
  await expect(page.getByRole('tab', { name: 'Invoice' })).toHaveCount(0);

  // Publish, then close: Invoicing becomes available only after Closed.
  await sw.selectOption('LIVE');
  const dialog = page.getByTestId('launch-mode-dialog');
  await dialog.getByTestId('launch-country-select').selectOption(LAUNCH_COUNTRY);
  await dialog.getByTestId('launch-online').check();
  await dialog.getByTestId('launch-confirm').click();
  await page.getByTestId('published-dialog').getByRole('button', { name: 'Stay here' }).click();
  await expect(sw).toHaveValue('LIVE');
  await expect(invoicing).toBeDisabled();
  await sw.selectOption('CLOSED');
  await page.getByTestId('confirm-dialog').getByRole('button', { name: 'Close survey' }).click();
  await expect(sw).toHaveValue('CLOSED');
  await expect(invoicing).toBeEnabled();
  await expect(page.getByRole('tab', { name: 'Invoice' })).toBeVisible();

  // Invoicing opens the Invoice tab, filled in from the survey and the project's client.
  await sw.selectOption('INVOICING');
  await expect(sw).toHaveValue('INVOICING');
  expect(await statusOf(page, survey.id)).toBe('INVOICING');
  const inv = page.getByTestId('survey-invoice');
  await expect(inv).toBeVisible();
  await expect(page.getByTestId('invoice-status')).toHaveText('Not saved yet');
  await expect(page.getByTestId('invoice-number')).toHaveValue(/^INV-\d{4}-0001$/);
  await expect(inv.locator('textarea').first()).toHaveValue(new RegExp(`Acme Research ${run}`));

  await page.getByTestId('invoice-completes').fill('400');
  await page.getByTestId('invoice-rate').fill('4.5');
  await page.getByTestId('invoice-tax').fill('18');
  await inv.getByRole('button', { name: 'Add line' }).click();
  await inv.getByLabel('Description').fill('Questionnaire set-up');
  await inv.getByLabel('Unit price').fill('150');
  // 400 x 4.50 + 150 = 1,950.00; tax 18% = 351.00; total 2,301.00.
  await expect(page.getByTestId('invoice-total')).toHaveText('USD 2,301.00');
  await shot(page, 'invoice-tab', true);

  await page.getByTestId('invoice-save').click();
  await expect(page.getByTestId('invoice-status')).toHaveText('Draft');
  await expect(page.getByTestId('invoice-pdf')).toBeVisible();
  await expect(page.getByTestId('invoice-xlsx')).toBeVisible();
  await page.getByTestId('invoice-mark-sent').click();
  await expect(page.getByTestId('invoice-status')).toHaveText('Sent');
  const pdf = await page.request.get(`/api/surveys/${survey.id}/invoice.pdf`);
  expect(pdf.headers()['content-type']).toBe('application/pdf');

  // The status list shows Invoicing in its colour; All surveys can filter by it.
  await page.evaluate(() => window.scrollTo(0, 0));
  if (process.env.SHOTS) await page.locator('header.nx-head').screenshot({ path: `${process.env.SHOTS}/top-bar-invoicing.png` });
  await page.goto('/surveys?status=INVOICING');
  await expect(page.getByText('Brand tracker wave 1')).toBeVisible();
  await shot(page, 'all-surveys-invoicing');
});
