/**
 * Vendor cards and offers (Kunal, 2026-12-31, ADR 0086): adding a vendor asks its offer per survey country
 * (target group, LOI, IR, CPI, completes, contact person, notes); each vendor gets a card with a toolbar
 * (move, edit offer, link settings, security, copy/open link, report, hold, close, delete) and its live
 * status against the offer; the report button shows only that vendor's data. Set SHOTS=<folder> for screenshots.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { createSurvey, openVendors } from './survey-helper';
import { ensureLaunchCountry } from './confirm-helper';

const run = `vc${Date.now().toString(36)}`;
const shot = async (part: Locator | Page, name: string) => {
  if (process.env.SHOTS) await part.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};
const definition = {
  schemaVersion: 1,
  title: 'Vendor cards',
  pages: [{ id: 'P1', questions: [{ id: 'Q1', type: 'open', text: 'Anything to add?' }] }],
};
const END = 'https://gamma.example/end?s=[STATUS]&id=[UID]';

test('vendor cards: offer at addition, live status, order and the vendor report', async ({ page }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Vendor cards ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  const headers = { 'x-zapx-csrf': '1' };
  const company = await page.request.post('/api/companies', {
    data: {
      kind: 'VENDOR',
      name: 'Gamma',
      code: 'GM',
      contactName: 'Asha Rao',
      email: 'asha@gamma.example',
      country: 'India',
      phone: '9876543210',
      staticUrls: { complete: END, terminate: END, quota_full: END, security_reject: END },
    },
    headers,
  });
  expect(company.ok(), await company.text()).toBe(true);
  const id = await createSurvey(page, `Cards ${run}`);
  const survey = await (await page.request.get(`/api/surveys/${id}`)).json();
  const beta = await page.request.post(`/api/projects/${survey.projectId}/vendors`, {
    data: { name: 'Beta', code: 'BE', offers: [{ country: 'DE', cpi: 6, completes: 10, loi: 12, ir: 50 }], contactPerson: 'Ben' },
    headers,
  });
  expect(beta.ok(), await beta.text()).toBe(true);
  expect((await page.request.put(`/api/surveys/${id}/draft`, { data: { definition }, headers })).ok()).toBe(true);
  await ensureLaunchCountry(page, id, ['DE', 'FR']);
  expect((await page.request.post(`/api/surveys/${id}/publish`, { headers })).ok()).toBe(true);

  await page.reload();
  await openVendors(page);
  const vendors = page.getByTestId('survey-vendors');

  // Adding Gamma asks its offer per survey country; Add stays off until CPI and completes are in.
  await vendors.getByLabel('Vendor to add', { exact: true }).selectOption({ label: 'Gamma (vid=GM)' });
  const form = vendors.getByTestId('vendor-offer-form');
  await expect(form.getByLabel('Contact person at Gamma')).toHaveValue('Asha Rao');
  // LOI and IR start from what Beta was offered for Germany; CPI is never copied.
  await expect(form.getByLabel('LOI for Germany')).toHaveValue('12');
  await expect(form.getByLabel('CPI for Germany')).toHaveValue('');
  const add = vendors.getByRole('button', { name: '+ Add Gamma to this survey' });
  await expect(add).toBeDisabled();
  await form.getByLabel('Target group for Germany').fill('Gen pop 18-65');
  await form.getByLabel('LOI for Germany').fill('20');
  await form.getByLabel('IR for Germany').fill('10');
  await form.getByLabel('CPI for Germany').fill('9');
  await form.getByLabel('Completes for Germany').fill('4');
  await expect(form.getByTestId('offer-summary')).toContainText('CPI for FR');
  await form.getByLabel('Target group for France').fill('Gen pop 18-65');
  await form.getByLabel('CPI for France').fill('4.5');
  await form.getByLabel('Completes for France').fill('2');
  await form.getByLabel('Notes for Gamma').fill('Soft launch first: 10% then pause.');
  await expect(add).toBeEnabled();
  await shot(vendors.getByTestId('vendor-details'), 'vendor-offer-add-form');
  await add.click();

  const card = vendors.getByTestId('vendor-card-GM');
  await expect(card).toContainText('Contact: Asha Rao');
  await expect(vendors.getByTestId('vendor-progress-GM')).toContainText('0 / 6 completes');
  await expect(vendors.getByTestId('vendor-country-GM-DE')).toContainText('9.00');

  // Respondents from Gamma: two German completes, one French complete, one German still in the survey.
  for (const [uid, cc, finish] of [
    ['g1', 'DE', true],
    ['g2', 'DE', true],
    ['g3', 'FR', true],
    ['g4', 'DE', false],
  ] as const) {
    const s = await (await page.request.post(`/api/public/s/${id}/start`, { data: { query: { vid: 'GM', uid, cc } } })).json();
    if (finish) await page.request.post(`/api/public/r/${s.token}/answers`, { data: { pageId: 'P1', answers: { Q1: 'ok' } } });
  }
  await page.reload();
  await openVendors(page);
  await expect(vendors.getByTestId('vendor-progress-GM')).toContainText('3 / 6 completes · 50%');
  await expect(vendors.getByTestId('vendor-stats-GM')).toContainText('22.50');
  await expect(vendors.getByTestId('vendor-country-GM-DE')).toContainText('2 / 4');
  await shot(vendors.getByTestId('vendor-card-GM'), 'vendor-card-live');

  // Move Gamma above Beta: the order is saved.
  await vendors.getByRole('button', { name: 'Move Gamma up' }).click();
  await expect(vendors.locator('article.sc-vcard').first()).toHaveAttribute('data-testid', 'vendor-card-GM');
  await page.reload();
  await openVendors(page);
  await expect(vendors.locator('article.sc-vcard').first()).toHaveAttribute('data-testid', 'vendor-card-GM');

  // The vendor's own report: only its respondents.
  await vendors.getByRole('button', { name: 'Report for Gamma' }).click();
  const report = vendors.getByTestId('vendor-report-GM');
  await expect(report.getByTestId('vendor-report-respondents-GM').getByRole('row')).toHaveCount(5);
  await expect(report).toContainText('g4');
  await expect(report.getByRole('link', { name: 'CSV' })).toHaveAttribute('download', 'vendor-GM-respondents.csv');
  await shot(vendors.getByTestId('vendor-card-GM'), 'vendor-card-report');
  await vendors.getByRole('button', { name: 'Report for Gamma' }).click();

  // Edit the offer from the card.
  await vendors.getByRole('button', { name: 'Edit offer for Beta' }).click();
  const edit = vendors.getByTestId('vendor-card-BE').getByTestId('vendor-offer-form');
  await edit.getByLabel('CPI for France').fill('5');
  await edit.getByLabel('Completes for France').fill('8');
  await edit.getByRole('button', { name: 'Save offer' }).click();
  await expect(vendors.getByTestId('vendor-progress-BE')).toContainText('0 / 18 completes');

  // Hold from the toolbar.
  await vendors.getByRole('button', { name: 'Hold Beta' }).click();
  await page.getByRole('button', { name: 'Set to Hold' }).click();
  await expect(vendors.getByTestId('vendor-status-BE')).toHaveText('Hold');
  await shot(page, 'vendor-cards-tab');

  // The shield opens the Security checks tab with Gamma's override open.
  await vendors.getByRole('button', { name: 'Security checks for Gamma' }).click();
  await expect(page.getByRole('tab', { name: /Security checks/ })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('vendor-security-editor')).toContainText('Gamma (GM) on this survey');
});
