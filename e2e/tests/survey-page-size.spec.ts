/**
 * Kunal 2026-12-26: a pagination bar under every survey list (All surveys and the dashboard) with "Rows per page"
 * 10, 20, 30, 50 or 100 and page numbers. The chosen size is remembered in the browser.
 * Set SHOTS=<folder> to also save screenshots.
 */
import { expect, test, type Page } from '@playwright/test';

const run = `sps${Date.now().toString(36)}`;
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true });
};

test('survey lists: rows per page and page numbers', async ({ page }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Page size ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  const headers = { 'x-zapx-csrf': '1' };
  for (let i = 1; i <= 25; i++) {
    const res = await page.request.post('/api/surveys', { data: { name: `Paged study ${String(i).padStart(2, '0')}` }, headers });
    expect(res.ok(), await res.text()).toBe(true);
  }

  // All surveys: 20 per page by default, then 10 (3 pages), 30 (one page).
  await page.goto('/surveys');
  const table = page.getByTestId('survey-table');
  const pages = page.getByTestId('survey-pages');
  const size = page.getByTestId('survey-pages-size');
  await expect(table.locator('tbody tr')).toHaveCount(20);
  await expect(size).toHaveValue('20');
  await expect(size.locator('option')).toHaveText(['10', '20', '30', '50', '100']);
  await expect(page.getByTestId('survey-pages-count')).toHaveText('1–20 of 25 surveys · page 1 of 2');
  await size.selectOption('10');
  await expect(table.locator('tbody tr')).toHaveCount(10);
  await expect(pages.getByRole('button', { name: 'Page 3' })).toBeVisible();
  await pages.getByRole('button', { name: 'Page 3' }).click();
  await expect(table.locator('tbody tr')).toHaveCount(5);
  await expect(page.getByTestId('survey-pages-count')).toHaveText('21–25 of 25 surveys · page 3 of 3');
  await shot(page, 'all-surveys-page-size');
  // Changing the size goes back to page 1.
  await size.selectOption('30');
  await expect(table.locator('tbody tr')).toHaveCount(25);
  await expect(pages.getByRole('button', { name: 'Page 2' })).toHaveCount(0);
  // Remembered after a reload.
  await page.reload();
  await expect(page.getByTestId('survey-pages-size')).toHaveValue('30');
  await expect(table.locator('tbody tr')).toHaveCount(25);

  // Dashboard: 10 per page by default, with its own bar.
  await page.goto('/');
  const dash = page.getByTestId('dashboard-surveys');
  await expect(dash.locator('tbody tr')).toHaveCount(10);
  const dashPages = dash.getByTestId('dashboard-survey-pages');
  await expect(dash.getByTestId('dashboard-survey-pages-size')).toHaveValue('10');
  await dashPages.getByRole('button', { name: 'Next' }).click();
  await expect(dashPages.getByRole('button', { name: 'Page 2' })).toHaveAttribute('aria-current', 'page');
  await expect(dash.locator('tbody tr')).toHaveCount(10);
  await dash.getByTestId('dashboard-survey-pages-size').selectOption('50');
  await expect(dash.locator('tbody tr')).toHaveCount(25);
  await expect(dashPages.getByRole('button', { name: 'Page 1' })).toHaveAttribute('aria-current', 'page');
  await shot(page, 'dashboard-page-size');
});
