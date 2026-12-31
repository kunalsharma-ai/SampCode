/**
 * Kunal 2026-12-30: the top card of every page took too much height. Like All surveys (PR #186), every page
 * header is now one slim row: icon, title, "i" help card (the old description opens at its top) and the
 * page's buttons on the right. On Companies, "+ Add company" moved into the header card. Set SHOTS=<folder>
 * to also save screenshots.
 */
import { expect, test, type Page } from '@playwright/test';

const run = `cph${Date.now().toString(36)}`;
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

test('every page header is one slim row; + Add company sits in the Companies header', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Page headers ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  // --- Companies: slim header with + Add company at its right end ---
  await page.goto('/companies');
  const head = page.locator('header.nx-head');
  await expect(head.getByRole('heading', { level: 1, name: 'Companies' })).toBeVisible();
  await expect(head).not.toContainText('Workspace');
  await expect(head).not.toContainText('Your clients and sample vendors');
  const box = (await head.boundingBox())!;
  expect(box.height).toBeLessThan(70);
  const add = head.getByRole('button', { name: '+ Add company' });
  await expect(add).toBeVisible();
  const btn = (await add.boundingBox())!;
  expect(btn.x + btn.width).toBeGreaterThan(box.x + box.width - 40);
  await shot(page, 'companies');

  // The old description opens at the top of the "i" help card.
  await head.getByRole('button', { name: 'Help' }).click();
  await expect(page.getByTestId('help-intro')).toContainText('Your clients and sample vendors in one list');
  await shot(page, 'companies-help');
  await page.keyboard.press('Escape');

  // Still hidden while a company is being added (PR #168), and back after Cancel.
  await add.click();
  await expect(page.getByTestId('company-editor')).toBeVisible();
  await expect(page.getByRole('button', { name: '+ Add company' })).toHaveCount(0);
  await page.getByTestId('company-editor').getByRole('button', { name: 'Cancel' }).click();
  await expect(head.getByRole('button', { name: '+ Add company' })).toBeVisible();

  // --- Every other page with a header card ---
  const pages: Array<[string, string, string]> = [
    ['/library', 'Question bank', 'library'],
    ['/automation', 'Automation', 'automation'],
    ['/reports/overall', 'Overall report', 'reports'],
    ['/calls', 'Calls', 'calls'],
    ['/account', 'My account', 'account'],
    ['/settings', 'Organization settings', 'settings'],
    ['/settings/users', 'Users & permissions', 'users'],
    ['/settings/appearance', 'Application view settings', 'appearance'],
    ['/settings/integrations', 'Integrations', 'integrations'],
    ['/settings/email', 'Email (SMTP)', 'email'],
    ['/settings/security', 'Security checks', 'security'],
    ['/settings/archived', 'Archived surveys', 'archived'],
    ['/settings/audit', 'Operation log', 'audit'],
  ];
  for (const [path, title, name] of pages) {
    await page.goto(path);
    const h = page.locator('header.nx-head');
    await expect(h.getByRole('heading', { level: 1, name: title })).toBeVisible();
    await expect(h.locator('.nx-head-eyebrow, .nx-head-desc')).toHaveCount(0);
    expect((await h.boundingBox())!.height, `${path} header height`).toBeLessThan(70);
    await shot(page, name);
  }
});
