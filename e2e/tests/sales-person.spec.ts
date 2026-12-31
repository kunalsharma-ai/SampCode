/**
 * ADR 0089 (Kunal 2026-12-31): a member is marked as sales person on Users & permissions (with the sales person
 * pages as permissions), a client company gets a project manager and that sales person, and both are filters and
 * columns in Reports. Set SHOTS=<folder> to also save screenshots.
 */
import { expect, test, type Page } from '@playwright/test';
import { createSurvey } from './survey-helper';
import { ensureLaunchCountry } from './confirm-helper';

const run = `sp${Date.now().toString(36)}`;
const shot = async (p: Page, name: string, fullPage = false) => {
  if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage });
};

test('sales person on Users & permissions, project manager and sales person on a client, both in Reports', async ({ page }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Sales ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  // Add a programmer marked as sales person: the grid starts with the sales person pages.
  await page.goto('/settings/users');
  const team = page.getByTestId('team');
  await team.getByLabel('Member name').fill('Sam Seller');
  await team.getByLabel('Member email').fill(`sam-${run}@test.zapx`);
  await team.getByLabel('Initial password').fill('member-password-1');
  await team.getByTestId('new-member-sales-person').getByRole('checkbox').check();
  const grid = team.getByTestId('permission-grid');
  await expect(grid.getByRole('switch', { name: 'Access Reports' })).toBeChecked();
  await expect(grid.getByRole('checkbox', { name: 'Edit Companies' })).toBeChecked();
  await expect(grid.getByRole('switch', { name: 'Access Automation' })).not.toBeChecked();
  await expect(grid.getByRole('checkbox', { name: 'Edit Surveys' })).not.toBeChecked();
  await shot(page, 'sales-01-add-member', true);
  await team.getByRole('button', { name: 'Add member' }).click();
  const row = team.getByTestId(`member-sam-${run}@test.zapx`);
  await expect(row.getByRole('checkbox', { name: 'Sam Seller is a sales person' })).toBeChecked();
  await expect(row.getByTestId('member-permissions')).toContainText('of');
  // The admin can be marked too, from the list.
  const me = team.getByTestId(`member-admin-${run}@test.zapx`);
  // The tick follows the saved value, so it changes once the API has answered.
  await me.getByRole('checkbox', { name: 'E2E Admin is a sales person' }).click();
  await expect(team.getByRole('status')).toContainText('Updated E2E Admin');
  await expect(me.getByRole('checkbox', { name: 'E2E Admin is a sales person' })).toBeChecked();
  await shot(page, 'sales-02-member-list');

  // Client company: project manager (team names suggested) and sales person (marked members only).
  await page.goto('/companies');
  await page.getByRole('button', { name: '+ Add company' }).click();
  const editor = page.getByTestId('company-editor');
  await editor.getByRole('checkbox', { name: /^Client/ }).check();
  await editor.getByLabel(/Company name/).fill('Acme Foods');
  await editor.getByLabel(/Contact person/).fill('Riya Sen');
  await editor.getByLabel(/Email/).fill('riya@acme.example');
  await editor.getByLabel(/Country/).selectOption({ label: 'India (+91)' });
  await editor.getByLabel(/Phone/).fill('9876543210');
  await editor.getByTestId('company-project-manager').fill('Priya Nair');
  const sales = editor.getByTestId('company-sales-person');
  await expect(sales.locator('option')).toHaveText(['No sales person', 'E2E Admin', 'Sam Seller']);
  await sales.selectOption({ label: 'Sam Seller' });
  await shot(page, 'sales-03-client-form', true);
  await editor.getByRole('button', { name: 'Save company' }).click();
  await expect(page.getByTestId('company-Acme Foods')).toBeVisible();

  // A live survey for that client with two respondents, so the report has rows.
  const headers = { 'x-zapx-csrf': '1' };
  const id = await createSurvey(page, `Coffee ${run}`, { client: 'Acme Foods' });
  const definition = {
    schemaVersion: 1,
    title: 'Coffee habits',
    pages: [{ id: 'P1', questions: [{ id: 'AGE', type: 'numeric', text: 'How old are you?', min: 0, max: 120 }] }],
  };
  expect((await page.request.put(`/api/surveys/${id}/draft`, { data: { definition }, headers })).ok()).toBe(true);
  await ensureLaunchCountry(page, id);
  expect((await page.request.post(`/api/surveys/${id}/publish`, { headers })).ok()).toBe(true);
  for (const [uid, age] of [
    ['A1', 30],
    ['A2', null],
  ] as const) {
    const start = await page.request.post(`/api/public/s/${id}/start`, { data: { query: { uid } } });
    expect(start.ok(), await start.text()).toBe(true);
    const { token } = await start.json();
    if (age !== null) await page.request.post(`/api/public/r/${token}/answers`, { data: { pageId: 'P1', answers: { AGE: age } } });
  }

  // Reports: both filters list the saved values, and the columns can be added.
  await page.goto('/reports/overall');
  await page.getByTestId('filter-projectManagers').click();
  const pm = page.getByRole('dialog', { name: 'Project manager' });
  await expect(pm.getByText('Priya Nair')).toBeVisible();
  await pm.getByRole('button', { name: 'Done' }).click();
  await page.getByTestId('filter-salesPeople').click();
  const sp = page.getByRole('dialog', { name: 'Sales person' });
  await expect(sp.getByText('Sam Seller')).toBeVisible();
  await sp.getByText('Sam Seller').click();
  await sp.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByTestId('filter-salesPeople')).toContainText('Sam Seller');
  // Picking a sales person adds the Sales Person column by itself (columns follow the filters).
  await expect(page.getByTestId('report-columns')).toContainText('Sales Person');
  await page.getByRole('button', { name: 'Add column' }).click();
  await page.getByRole('menuitem', { name: /Project Manager/ }).click();
  if (await page.getByRole('menu').isVisible()) await page.getByRole('button', { name: 'Add column' }).click();
  await page.getByTestId('run-report').click();
  await expect(page.getByTestId('report-result').getByRole('columnheader', { name: 'Sales Person' })).toBeVisible();
  await expect(page.getByTestId('report-result').getByRole('columnheader', { name: 'Project Manager' })).toBeVisible();
  const acme = page.getByTestId('report-result').getByRole('row', { name: /Acme Foods/ });
  await expect(acme).toContainText('Sam Seller');
  await expect(acme).toContainText('Priya Nair');
  await shot(page, 'sales-04-reports', true);
  // Client report: one row per client with its project manager and sales person.
  await page.goto('/reports/client');
  for (const name of [/Project Manager/, /Sales Person/]) {
    await page.getByRole('button', { name: 'Add column' }).click();
    await page.getByRole('menuitem', { name }).click();
    if (await page.getByRole('menu').isVisible()) await page.getByRole('button', { name: 'Add column' }).click();
  }
  await page.getByTestId('run-report').click();
  await expect(page.getByTestId('report-result').getByRole('row', { name: /Acme Foods/ })).toContainText('Sam Seller');
  await shot(page, 'sales-05-client-report', true);
});
