/**
 * Kunal 2026-12-31: inside a survey there was no way back. Every signed-in page now has a small text path at the
 * top left of the page (Dashboard / All surveys / <survey> / <tab>), where each earlier part is a link. Set
 * SHOTS=<folder> to also save screenshots.
 */
import { expect, test, type Page } from '@playwright/test';

const run = `bc${Date.now().toString(36)}`;
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS)
    await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, clip: { x: 0, y: 0, width: 1440, height: 360 } });
};

test('breadcrumb links lead back from a survey and every other page', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Breadcrumbs ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();
  // Nothing to go back to on the dashboard itself.
  await expect(page.getByTestId('breadcrumb')).toHaveCount(0);

  const made = await page.request.post('/api/surveys', { data: { name: 'Crumb wave' }, headers: { 'x-zapx-csrf': '1' } });
  expect(made.ok(), await made.text()).toBe(true);
  const { id } = (await made.json()) as { id: string };

  // --- Inside a survey: Dashboard / All surveys / Crumb wave / QA lab ---
  await page.goto(`/surveys/${id}?tab=qa`);
  const crumbs = page.getByTestId('breadcrumb');
  await expect(crumbs).toBeVisible();
  await expect(crumbs.getByRole('listitem')).toHaveText(['Dashboard', 'All surveys', 'Crumb wave', 'QA lab']);
  await expect(crumbs.locator('[aria-current="page"]')).toHaveText('QA lab');
  // It sits at the top left, above the survey card.
  const box = (await crumbs.boundingBox())!;
  const card = (await page.locator('.sc-survey-head').boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(card.y + 1);
  expect(Math.abs(box.x - card.x)).toBeLessThan(8);
  // The old copy in the top bar is gone.
  await expect(page.locator('header.nx-topbar').getByRole('link', { name: 'All surveys' })).toHaveCount(0);
  await shot(page, 'survey-qa-lab');

  // The survey title goes back to its first tab (Build for a draft), and the last part follows the open tab.
  await crumbs.getByRole('button', { name: 'Crumb wave' }).click();
  await expect(page.getByRole('tab', { name: 'Build' })).toHaveAttribute('aria-selected', 'true');
  await expect(crumbs.locator('[aria-current="page"]')).toHaveText('Build');
  await shot(page, 'survey-build');

  await crumbs.getByRole('link', { name: 'All surveys' }).click();
  await expect(page).toHaveURL(/\/surveys$/);
  await expect(page.getByTestId('breadcrumb').getByRole('listitem')).toHaveText(['Dashboard', 'All surveys']);
  await shot(page, 'all-surveys');
  await page.getByTestId('breadcrumb').getByRole('link', { name: 'Dashboard' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  // --- Other pages get a path made from their address ---
  const pages: Array<[string, string[]]> = [
    ['/companies', ['Dashboard', 'Companies']],
    ['/library', ['Dashboard', 'Question bank']],
    ['/reports/overall', ['Dashboard', 'Reports', 'Overall report']],
    ['/settings', ['Dashboard', 'Settings']],
    ['/settings/email', ['Dashboard', 'Settings', 'Email (SMTP)']],
    ['/settings/users', ['Dashboard', 'Users & permissions']],
    ['/account', ['Dashboard', 'My account']],
  ];
  for (const [url, trail] of pages) {
    await page.goto(url);
    await expect(page.getByTestId('breadcrumb').getByRole('listitem'), url).toHaveText(trail);
  }
  await shot(page, 'my-account');
  await page.goto('/settings/security');
  await page.getByTestId('breadcrumb').getByRole('link', { name: 'Settings' }).click();
  await expect(page).toHaveURL(/\/settings$/);
});
