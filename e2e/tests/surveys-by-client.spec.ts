/**
 * Issue #141: no project folders on All surveys. No New project card; a new survey picks its client from the
 * Companies list (no project); a "Client" filter on top shows one client's surveys; the list pages by number.
 * Set SHOTS=<folder> to also save screenshots.
 */
import { expect, test, type Page } from '@playwright/test';

const run = `sbc${Date.now().toString(36)}`;
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

test('surveys by client: client filter, page numbers, new survey picks a client', async ({ page }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E By client ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /Build, program, test/ })).toBeVisible();

  const headers = { 'x-zapx-csrf': '1' };
  const call = async (path: string, data: unknown) => {
    const res = await page.request.post(`/api${path}`, { data, headers });
    expect(res.ok(), `${path}: ${await res.text()}`).toBe(true);
    return res.json();
  };
  const acme = await call('/companies', { kind: 'CLIENT', name: 'Acme Health' });
  await call('/companies', { kind: 'CLIENT', name: 'Beta Foods' });
  // 22 Acme surveys and one without a client: more than one page of 20.
  for (let i = 1; i <= 22; i++) await call('/surveys', { name: `Acme study ${String(i).padStart(2, '0')}`, clientId: acme.id });
  await call('/surveys', { name: 'Loose study' });

  // Kunal (2026-12-25): the dashboard has no Projects list or New project form either.
  await page.goto('/');
  await expect(page.getByTestId('hero-create-survey')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'New project' })).toHaveCount(0);
  await expect(page.getByRole('tablist', { name: 'Project status' })).toHaveCount(0);
  await shot(page, 'dashboard-no-projects');

  await page.goto('/surveys');
  const table = page.getByTestId('survey-table');
  await expect(table).toBeVisible();
  // No New project card or button.
  await expect(page.getByTestId('new-project')).toHaveCount(0);
  await expect(page.getByTestId('new-project-form')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'New project' })).toHaveCount(0);

  // Page numbers under the list.
  const pages = page.getByTestId('survey-pages');
  await expect(pages.getByRole('button', { name: 'Page 1' })).toHaveAttribute('aria-current', 'page');
  await expect(pages.getByRole('button', { name: 'Page 2' })).toBeVisible();
  await expect(table.locator('tbody tr')).toHaveCount(20);
  await shot(page, 'surveys-by-client-list');
  await pages.getByRole('button', { name: 'Page 2' }).click();
  await expect(pages.getByRole('button', { name: 'Page 2' })).toHaveAttribute('aria-current', 'page');
  await expect(table.locator('tbody tr')).toHaveCount(3);

  // Client filter on top.
  const filter = page.getByTestId('client-filter');
  await expect(filter.locator('option')).toHaveText(['All clients', 'Acme Health', 'Beta Foods', 'No client']);
  await filter.selectOption({ label: 'No client' });
  await expect(table.locator('tbody tr')).toHaveCount(1);
  await expect(table).toContainText('Loose study');
  await expect(pages.getByRole('button', { name: 'Page 2' })).toHaveCount(0);
  await filter.selectOption({ label: 'Beta Foods' });
  await expect(page.getByRole('heading', { name: 'No surveys match' })).toBeVisible();
  await filter.selectOption({ label: 'Acme Health' });
  await expect(table.locator('tbody tr')).toHaveCount(20);
  await expect(table.getByTestId('survey-client').first()).toHaveText('Acme Health');
  await shot(page, 'surveys-by-client-filter');

  // New survey: choose the client from the list; no project to pick or create.
  await page.getByTestId('new-survey').click();
  const dialog = page.getByRole('dialog', { name: 'Create a survey' });
  await expect(dialog.getByLabel('Project')).toHaveCount(0);
  await expect(dialog.getByLabel('New project title')).toHaveCount(0);
  const client = dialog.getByTestId('create-survey-client');
  await expect(client).toHaveValue('');
  await dialog.getByLabel('Survey title').fill('Beta snack test');
  await dialog.getByRole('button', { name: 'Create survey' }).click();
  // A client must be chosen (or "No client").
  await expect(dialog).toBeVisible();
  await client.selectOption({ label: 'Beta Foods' });
  await shot(page, 'surveys-by-client-dialog');
  await dialog.getByRole('button', { name: 'Create survey' }).click();
  await expect(page.getByRole('heading', { name: 'Beta snack test' })).toBeVisible();

  await page.goto('/surveys');
  await page.getByTestId('client-filter').selectOption({ label: 'Beta Foods' });
  await expect(page.getByTestId('survey-table').locator('tbody tr')).toHaveCount(1);
  await expect(page.getByTestId('survey-table')).toContainText('Beta snack test');
});
