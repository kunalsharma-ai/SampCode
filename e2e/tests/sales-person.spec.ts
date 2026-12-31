/**
 * ADR 0089 (Kunal 2026-12-31): a member is made a sales person on Users & permissions (ADR 0091: a choice in the role
 * list, with the sales person pages preselected), a client company gets a project manager and that sales person, and both are filters and
 * columns in Reports. Set SHOTS=<folder> to also save screenshots.
 */
import { expect, test, type Page } from '@playwright/test';
import { createSurvey } from './survey-helper';
import { ensureLaunchCountry } from './confirm-helper';

const run = `sp${Date.now().toString(36)}`;
/** Opens the Add column menu, picks a column and closes the menu again. */
const addColumn = async (p: Page, name: RegExp) => {
  const menu = p.getByRole('menu', { name: 'Add column' });
  await p.getByRole('button', { name: 'Add column' }).click();
  await expect(menu).toBeVisible();
  await menu.getByRole('menuitem', { name }).click();
  // Wait for the column to be added, then close the menu (it stays open after a pick; the button toggles it).
  await expect(p.getByTestId('report-columns')).toContainText(name);
  await expect(async () => {
    if (await menu.isVisible()) await p.getByRole('button', { name: 'Add column' }).click();
    await expect(menu).toBeHidden({ timeout: 1000 });
  }).toPass({ timeout: 10_000 });
};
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
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  // ADR 0091: "sales person" is a role in the dropdown; picking it ticks the sales person pages below, still editable.
  await page.goto('/settings/users');
  const team = page.getByTestId('team');
  const add = team.getByTestId('add-team-member');
  await expect(add.getByRole('combobox', { name: 'Role', exact: true }).locator('option')).toHaveText([
    'admin',
    'programmer',
    'sales person',
  ]);
  await expect(add.getByRole('checkbox', { name: /Sales person/ })).toHaveCount(0);
  await add.getByLabel('Member name').fill('Sam Seller');
  await add.getByLabel('Member email').fill(`sam-${run}@test.zapx`);
  await add.getByLabel('Initial password').fill('member-password-1');
  await add.getByRole('combobox', { name: 'Role', exact: true }).selectOption({ label: 'sales person' });
  const grid = add.getByTestId('permission-grid');
  await expect(grid.getByRole('switch', { name: 'Access Reports' })).toBeChecked();
  await expect(grid.getByRole('checkbox', { name: 'Edit Companies' })).toBeChecked();
  await expect(grid.getByRole('switch', { name: 'Access Invoices' })).toBeChecked();
  await expect(grid.getByRole('switch', { name: 'Access Automation' })).not.toBeChecked();
  await expect(grid.getByRole('checkbox', { name: 'Edit Surveys' })).not.toBeChecked();
  await expect(grid.getByTestId('grid-sales-pages')).toHaveCount(0);
  await expect(add.getByLabel('Survey access')).toBeVisible();
  // The preselected pages can still be changed before adding.
  await grid.getByRole('switch', { name: 'Access Automation' }).click();
  await expect(grid.getByRole('switch', { name: 'Access Automation' })).toBeChecked();
  await shot(page, 'sales-01-add-member', true);
  await add.getByRole('button', { name: 'Add member' }).click();
  const row = team.getByTestId(`member-sam-${run}@test.zapx`);
  await expect(row.getByRole('combobox', { name: 'Role of Sam Seller' })).toHaveValue('SALES');
  await expect(row.getByRole('combobox', { name: 'Role of Sam Seller' }).locator('option:checked')).toHaveText('sales person');
  await expect(row.getByTestId('member-permissions')).toContainText('of');
  // The role stays picked for the next member.
  await expect(add.getByRole('combobox', { name: 'Role', exact: true })).toHaveValue('SALES');

  // A programmer changed to sales person (with the admin's password) gets the sales person pages.
  await add.getByRole('combobox', { name: 'Role', exact: true }).selectOption({ label: 'programmer' });
  await expect(add.getByTestId('permission-grid').getByRole('checkbox', { name: 'Edit Surveys' })).toBeChecked();
  await add.getByLabel('Member name').fill('Pat Coder');
  await add.getByLabel('Member email').fill(`pat-${run}@test.zapx`);
  await add.getByLabel('Initial password').fill('member-password-1');
  await add.getByRole('button', { name: 'Add member' }).click();
  const pat = team.getByTestId(`member-pat-${run}@test.zapx`);
  await expect(pat.getByTestId('member-permissions')).toContainText('Full access');
  await pat.getByRole('combobox', { name: 'Role of Pat Coder' }).selectOption({ label: 'sales person' });
  const dialog = page.getByTestId('password-confirm-dialog');
  await expect(dialog.getByTestId('role-change-summary')).toContainText('goes from programmer to sales person');
  await expect(dialog.getByTestId('role-change-summary')).toContainText('sales person pages');
  await shot(page, 'sales-02-role-change');
  await dialog.getByLabel('Your current password').fill('e2e-password-123');
  await dialog.getByRole('button', { name: 'Change role' }).click();
  await expect(team.getByRole('status').first()).toContainText("Changed Pat Coder's role from programmer to sales person");
  await expect(pat.getByRole('combobox', { name: 'Role of Pat Coder' })).toHaveValue('SALES');
  await expect(pat.getByTestId('member-permissions')).toContainText('of');
  // A sales person's own Permissions editor keeps "Sales person pages" to go back to the start.
  await pat.getByRole('button', { name: 'Permissions of Pat Coder' }).click();
  await expect(team.getByTestId('permission-grid').first().getByTestId('grid-sales-pages')).toBeVisible();
  await shot(page, 'sales-03-member-list');
  await pat.getByRole('button', { name: 'Permissions of Pat Coder' }).click();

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
  await expect(sales.locator('option')).toHaveText(['No sales person', 'Pat Coder', 'Sam Seller']);
  await sales.selectOption({ label: 'Sam Seller' });
  await shot(page, 'sales-04-client-form', true);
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
  await addColumn(page, /Project Manager/);
  await page.getByTestId('run-report').click();
  await expect(page.getByTestId('report-result').getByRole('columnheader', { name: 'Sales Person' })).toBeVisible();
  await expect(page.getByTestId('report-result').getByRole('columnheader', { name: 'Project Manager' })).toBeVisible();
  const acme = page.getByTestId('report-result').getByRole('row', { name: /Acme Foods/ });
  await expect(acme).toContainText('Sam Seller');
  await expect(acme).toContainText('Priya Nair');
  await shot(page, 'sales-05-reports', true);
  // Client report: one row per client with its project manager and sales person.
  await page.goto('/reports/client');
  for (const name of [/Project Manager/, /Sales Person/]) await addColumn(page, name);
  await page.getByTestId('run-report').click();
  await expect(page.getByTestId('report-result').getByRole('row', { name: /Acme Foods/ })).toContainText('Sam Seller');
  await shot(page, 'sales-06-client-report', true);
});
