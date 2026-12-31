/**
 * Reports section (Kunal 2026-12-30, ADR 0073): a Reports group right after Automation in the left menu with
 * the overall, conversion, client, vendor and clicks reports; filters, columns, Run report and Excel/CSV
 * downloads over every survey. Set SHOTS=<folder> to also save screenshots.
 */
import { expect, test, type Page } from '@playwright/test';
import { createSurvey } from './survey-helper';
import { ensureLaunchCountry } from './confirm-helper';

const run = `rp${Date.now().toString(36)}`;
const shot = async (p: Page, name: string, fullPage = false) => {
  if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage });
};
const definition = {
  schemaVersion: 1,
  title: 'Coffee habits',
  terminations: [{ id: 'T_YOUNG', condition: 'AGE < 18', label: 'Under 18' }],
  pages: [{ id: 'P1', questions: [{ id: 'AGE', type: 'numeric', text: 'How old are you?', min: 0, max: 120 }] }],
};

test('reports: one left menu entry, overall report with filters and columns, other reports, downloads', async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Reports ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  // Data: a client, a survey with two vendors, and a few real respondents (completes and terminates).
  const headers = { 'x-zapx-csrf': '1' };
  const client = await page.request.post('/api/companies', {
    data: { kind: 'CLIENT', name: 'Acme Foods', contactName: 'Riya Sen', projectManager: 'Priya Nair' },
    headers,
  });
  expect(client.ok(), await client.text()).toBe(true);
  const id = await createSurvey(page, `Coffee ${run}`, { client: 'Acme Foods' });
  const survey = await (await page.request.get(`/api/surveys/${id}`)).json();
  for (const [name, code] of [
    ['PanelCo', 'PC'],
    ['Quick Panel', 'QP'],
  ]) {
    const r = await page.request.post(`/api/projects/${survey.projectId}/vendors`, { data: { name, code }, headers });
    expect(r.ok(), await r.text()).toBe(true);
  }
  expect((await page.request.put(`/api/surveys/${id}/draft`, { data: { definition }, headers })).ok()).toBe(true);
  await ensureLaunchCountry(page, id);
  expect((await page.request.post(`/api/surveys/${id}/publish`, { headers })).ok()).toBe(true);
  const respond = async (vid: string, uid: string, age: number | null) => {
    const start = await page.request.post(`/api/public/s/${id}/start`, { data: { query: { vid, uid } } });
    expect(start.ok(), await start.text()).toBe(true);
    const { token } = await start.json();
    if (age !== null)
      expect((await page.request.post(`/api/public/r/${token}/answers`, { data: { pageId: 'P1', answers: { AGE: age } } })).ok()).toBe(
        true,
      );
  };
  for (const [vid, uid, age] of [
    ['PC', 'A1', 30],
    ['PC', 'A2', 41],
    ['PC', 'A3', 16],
    ['PC', 'A4', null],
    ['QP', 'B1', 25],
    ['QP', 'B2', 12],
  ] as const)
    await respond(vid, uid, age);

  // One Reports entry right after Automation, no sub-items (Kunal 2026-12-30): the reports are tabs on the page.
  await page.goto('/');
  const menu = page.getByRole('complementary', { name: 'Main' });
  const reportsLink = menu.getByRole('link', { name: 'Reports', exact: true });
  await expect(reportsLink).toBeVisible();
  const names = (await page.locator('nav.nx-nav > a').allInnerTexts()).map((l) => l.trim());
  expect(names.indexOf('Reports')).toBe(names.indexOf('Automation') + 1);
  for (const t of ['Overall report', 'Conversion report', 'Client report', 'Vendor report', 'Clicks report'])
    await expect(menu.getByRole('link', { name: t })).toHaveCount(0);
  await reportsLink.click();
  await expect(page).toHaveURL(/\/reports\/overall$/);
  await expect(reportsLink).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('heading', { level: 1, name: /Overall report/ })).toBeVisible();

  // The report runs by itself: one row per vendor with clicks, completes and conversion.
  const result = page.getByTestId('report-result');
  await expect(result.getByRole('row', { name: /PanelCo/ })).toBeVisible();
  const pc = result.getByRole('row', { name: /PanelCo/ });
  await expect(pc).toContainText('Acme Foods');
  await expect(pc).toContainText('50%'); // 2 completes of 4 clicks
  await expect(page.getByTestId('report-total')).toContainText('Total');
  // No invoice yet: money columns are empty, and the note says why.
  await expect(page.getByTestId('report-notes')).toContainText('invoice');
  // ADR 0089: the project manager saved on the client is a filter choice.
  await page.getByTestId('filter-projectManagers').click();
  await expect(page.getByRole('dialog', { name: 'Project manager' }).getByText('Priya Nair')).toBeVisible();
  await page.getByRole('dialog', { name: 'Project manager' }).getByRole('button', { name: 'Done' }).click();
  await shot(page, 'reports-01-overall', true);

  // Filter by vendor and run again.
  await page.getByTestId('filter-vendors').click();
  await page.getByRole('dialog', { name: 'Vendor' }).getByText('Quick Panel').click();
  await page.getByRole('dialog', { name: 'Vendor' }).getByRole('button', { name: 'Done' }).click();
  await expect(page.getByTestId('filter-vendors')).toContainText('Quick Panel');
  // The Columns row follows the filter (Kunal 2026-12-31): a vendor pick shows the vendor side of the numbers.
  const chips = page.getByTestId('report-columns');
  await expect(page.getByTestId('columns-synced')).toContainText('Vendor');
  await expect(chips.getByRole('button', { name: 'Remove column Vendor ID', exact: true })).toBeVisible();
  await expect(chips.getByRole('button', { name: 'Remove column Terminate', exact: true })).toBeVisible();
  await expect(chips.getByRole('button', { name: 'Remove column Revenue', exact: true })).toHaveCount(0);
  await expect(result).toContainText('Settings changed');
  await page.getByTestId('run-report').click();
  await expect(result.getByRole('row', { name: /PanelCo/ })).toHaveCount(0);
  await expect(result.getByRole('row', { name: /Quick Panel/ })).toBeVisible();
  await expect(result.getByRole('columnheader', { name: 'Vendor ID' })).toBeVisible();
  await expect(result).not.toContainText('Settings changed');

  // Columns: still removable and addable by hand after they followed the filter; the table follows after Run report.
  await page.getByRole('button', { name: 'Remove column Payout' }).click();
  await page.getByRole('button', { name: 'Add column' }).click();
  await page.getByRole('menuitem', { name: /Avg LOI/ }).click();
  await page.getByRole('button', { name: 'Add column' }).click(); // close the list
  await page.getByTestId('run-report').click();
  await expect(result.getByRole('columnheader', { name: 'Avg LOI (min)' })).toBeVisible();
  await expect(result.getByRole('columnheader', { name: 'Payout' })).toHaveCount(0);
  await shot(page, 'reports-02-filtered-columns', true);

  // Only "Survey link (no vendor)" plus a sample option (Kunal's screenshot): no vendor ID or payout, Sample Option shown.
  await page.getByTestId('filter-vendors').click();
  const vendorBox = page.getByRole('dialog', { name: 'Vendor' });
  await vendorBox.getByText('Quick Panel').click();
  await vendorBox.getByText('Survey link (no vendor)').click();
  await vendorBox.getByRole('button', { name: 'Done' }).click();
  await page.getByTestId('filter-categories').click();
  await page.getByRole('dialog', { name: 'Sample options' }).getByText('B2C').click();
  await page.getByRole('dialog', { name: 'Sample options' }).getByRole('button', { name: 'Done' }).click();
  await expect(chips.getByRole('button', { name: 'Remove column Sample Option', exact: true })).toBeVisible();
  await expect(chips.getByRole('button', { name: 'Remove column Vendor ID', exact: true })).toHaveCount(0);
  await expect(chips.getByRole('button', { name: 'Remove column Payout', exact: true })).toHaveCount(0);
  await expect(chips.getByRole('button', { name: 'Remove column Revenue', exact: true })).toBeVisible();
  await shot(page, 'reports-02b-survey-link-b2c-columns', true);

  // Clearing the filters brings back the usual columns.
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page.getByTestId('columns-synced')).toHaveCount(0);
  await expect(chips.getByRole('button', { name: 'Remove column Payout', exact: true })).toBeVisible();
  await expect(chips.getByRole('button', { name: 'Remove column Sample Option', exact: true })).toHaveCount(0);
  await expect(chips.getByRole('button', { name: 'Remove column Vendor ID', exact: true })).toHaveCount(0);
  // Back to Quick Panel for the downloads below.
  await page.getByTestId('filter-vendors').click();
  await page.getByRole('dialog', { name: 'Vendor' }).getByText('Quick Panel').click();
  await page.getByRole('dialog', { name: 'Vendor' }).getByRole('button', { name: 'Done' }).click();
  await page.getByTestId('run-report').click();
  await expect(result.getByRole('row', { name: /Quick Panel/ })).toBeVisible();

  // Downloads carry the same columns and filters.
  const [csv] = await Promise.all([page.waitForEvent('download'), page.getByTestId('download-csv').click()]);
  expect(csv.suggestedFilename()).toMatch(/^sampcode-overall-report.*\.csv$/);
  // (A second click download in one page is held by the browser's multiple-downloads guard, so fetch the Excel link.)
  const xlsx = await page.request.get((await page.getByTestId('download-xlsx').getAttribute('href'))!);
  expect(xlsx.ok()).toBe(true);
  expect(xlsx.headers()['content-type']).toContain('spreadsheetml');
  expect(xlsx.headers()['content-disposition']).toMatch(/sampcode-overall-report.*\.xlsx/);

  // The other reports.
  await page.getByRole('navigation', { name: 'Reports' }).getByRole('link', { name: 'Conversion report' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /Conversion report/ })).toBeVisible();
  // One row per respondent whose interview ended (A4 is still answering), with each report's own filters.
  const filterIds = async () =>
    await page
      .getByTestId('report-filters')
      .locator('[data-testid^="filter-"]')
      .evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
  await expect(page.getByTestId('filter-conversionStatuses')).toBeVisible();
  expect(await filterIds()).toEqual([
    'filter-projects',
    'filter-vendors',
    'filter-responseStatuses',
    'filter-conversionStatuses',
    'filter-countries',
  ]);
  await expect(page.getByTestId('report-result')).toContainText('5 rows');
  const a1 = page.getByTestId('report-result').getByRole('row', { name: /\bA1\b/ });
  await expect(a1).toContainText('Complete');
  await expect(a1).toContainText('PanelCo');
  await expect(a1).toContainText('Not reviewed');
  await expect(page.getByTestId('report-result').getByRole('columnheader', { name: 'IP Address' })).toBeVisible();
  await shot(page, 'reports-03-conversion', true);
  await page.getByRole('navigation', { name: 'Reports' }).getByRole('link', { name: 'Client report' }).click();
  await expect(page.getByTestId('filter-categories')).toContainText('B2B');
  expect(await filterIds()).toEqual([
    'filter-clients',
    'filter-contacts',
    'filter-projectManagers',
    'filter-salesPeople',
    'filter-projects',
    'filter-categories',
  ]);
  await expect(page.getByTestId('report-result').getByRole('row', { name: /Acme Foods/ })).toContainText('50%');
  await shot(page, 'reports-04-client', true);
  await page.getByRole('navigation', { name: 'Reports' }).getByRole('link', { name: 'Vendor report' }).click();
  await expect(page.getByTestId('filter-vendors')).toBeVisible();
  expect(await filterIds()).toEqual(['filter-vendors', 'filter-projects']);
  await expect(page.getByTestId('report-result').getByRole('row', { name: /Quick Panel/ })).toContainText('QP');
  await shot(page, 'reports-05-vendor', true);
  await page.getByRole('navigation', { name: 'Reports' }).getByRole('link', { name: 'Clicks report' }).click();
  await expect(reportsLink).toHaveAttribute('aria-current', 'page');
  await expect(page.getByTestId('filter-responseStatuses')).toBeVisible();
  expect(await filterIds()).toEqual(['filter-vendors', 'filter-responseStatuses', 'filter-projects', 'filter-countries']);
  await expect(page.getByTestId('report-result')).toContainText('6 rows');
  await expect(page.getByTestId('report-result').getByRole('row', { name: /\bA4\b/ })).toContainText('In progress');
  await shot(page, 'reports-06-clicks', true);
});
