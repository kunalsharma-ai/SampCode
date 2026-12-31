/**
 * Kunal 2026-12-29: the All surveys intro card took too much height. It is now one slim row (icon, title, "i" help
 * card with the old description, + New survey on the right), and search, status tabs, client, sort and Customize
 * share one row on a laptop screen. Set SHOTS=<folder> to also save screenshots.
 */
import { expect, test, type Page } from '@playwright/test';

const run = `sch${Date.now().toString(36)}`;
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

test('All surveys: slim header and one filter row', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Compact header ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  const headers = { 'x-zapx-csrf': '1' };
  for (const name of ['Brand tracker Q1', 'Concept test', 'Usage & attitude']) {
    const res = await page.request.post('/api/surveys', { data: { name }, headers });
    expect(res.ok(), await res.text()).toBe(true);
  }

  await page.goto('/surveys');
  await expect(page.getByTestId('survey-table')).toBeVisible();
  const head = page.locator('header.nx-head');
  await expect(head.getByRole('heading', { level: 1, name: 'All surveys' })).toBeVisible();
  await expect(head).not.toContainText('Workspace');
  await expect(head).not.toContainText('Every survey in one list');
  const box = await head.boundingBox();
  expect(box!.height).toBeLessThan(70);

  // + New survey keeps its place at the right end of the header.
  const newBtn = page.getByTestId('new-survey');
  const btn = await newBtn.boundingBox();
  expect(btn!.x + btn!.width).toBeGreaterThan(box!.x + box!.width - 40);

  // Search, status tabs, client, sort and Customize sit on one row.
  for (const width of [1440, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    const search = await page.getByLabel('Search surveys').boundingBox();
    const customize = await page.getByTestId('customize-columns').boundingBox();
    const client = await page.getByTestId('client-filter').boundingBox();
    expect(Math.abs(customize!.y + customize!.height / 2 - (search!.y + search!.height / 2))).toBeLessThan(12);
    expect(Math.abs(client!.y + client!.height / 2 - (search!.y + search!.height / 2))).toBeLessThan(12);
    await shot(page, `all-surveys-${width}`);
  }

  // The old description is in the "i" help card next to the title.
  await head.getByRole('button', { name: 'Help' }).click();
  await expect(page.getByRole('dialog')).toContainText('Every survey in one list, by client, with its permanent link');
  await shot(page, 'all-surveys-help');
  await page.keyboard.press('Escape');

  await newBtn.click();
  await expect(page.getByRole('dialog')).toBeVisible();
});
