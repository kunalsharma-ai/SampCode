/**
 * Kunal 2026-12-30: a customizable dashboard.
 * - The welcome banner shows for a new user and closes with its X; the Surveys list closes with its X too.
 * - "Customize" shows or hides every card and sets each main card's width; "Reset to default" undoes it all.
 * - Choices are remembered per user (a reload keeps them).
 * - The key number cards link into All surveys with the matching filter (Live surveys -> Live).
 * Set SHOTS=<folder> to also save screenshots.
 */
import { expect, test, type Page } from '@playwright/test';

const run = `dc${Date.now().toString(36)}`;
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true });
};

test('Dashboard: command centre by default, older cards under Customize, number links', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Dashboard customize ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  // Kunal 2026-12-31: the default dashboard is the research command centre; older cards wait under Customize.
  await expect(page.getByTestId('command-centre')).toBeVisible();
  await expect(page.getByTestId('performance-band')).toBeVisible();
  const banner = page.getByTestId('welcome-banner');
  await expect(banner).toHaveCount(0);
  await shot(page, 'dashboard-default');

  // Customize brings the welcome banner back; its X closes it again and that is remembered.
  await page.getByTestId('customize-dashboard').click();
  const menu = page.locator('#dashboard-cards');
  await menu.getByTestId('customize-card-welcome').getByRole('checkbox').check();
  await expect(banner).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByTestId('welcome-close').click();
  await expect(banner).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId('band-surveys')).toBeVisible();
  await expect(banner).toHaveCount(0);

  // The Surveys list closes with its X; New survey stays one click away in the command centre.
  await page.getByTestId('dashboard-surveys-close').click();
  await expect(page.getByTestId('dashboard-surveys')).toHaveCount(0);
  await expect(page.getByTestId('hero-create-survey')).toBeVisible();
  await shot(page, 'dashboard-panes-closed');

  // Customize: show the journey card, show the trend chart full width, a half-width respondent journey.
  await page.getByTestId('customize-dashboard').click();
  await expect(menu).toBeVisible();
  await menu.getByTestId('customize-card-journey').getByRole('checkbox').check();
  await expect(page.locator('[data-card="journey"]')).toHaveCount(1);
  await menu.getByTestId('customize-card-trend').getByRole('checkbox').check();
  await menu.getByLabel('Width of Survey performance').selectOption('full');
  await expect(page.locator('[data-card="trend"]')).toHaveClass(/w-full/);
  await menu.getByTestId('customize-card-funnel').getByRole('checkbox').check();
  await menu.getByLabel('Width of Respondent journey').selectOption('half');
  await expect(page.locator('[data-card="funnel"]')).toHaveClass(/w-half/);
  await shot(page, 'dashboard-customize-menu');

  // Side column cards: off by default (full-width main column); switching one on brings the side column.
  await expect(page.locator('.nx-dash.no-rail')).toHaveCount(1);
  await menu.getByTestId('customize-card-copilot').getByRole('checkbox').check();
  await expect(page.locator('.nx-rail .nx-copilot')).toHaveCount(1);
  await expect(page.locator('.nx-dash.no-rail')).toHaveCount(0);
  await menu.getByTestId('customize-card-copilot').getByRole('checkbox').uncheck();
  await expect(page.locator('.nx-dash.no-rail')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);

  // Remembered after a reload.
  await page.reload();
  await expect(page.getByTestId('band-surveys')).toBeVisible();
  await expect(page.locator('[data-card="trend"]')).toHaveClass(/w-full/);
  await expect(page.locator('[data-card="journey"]')).toHaveCount(1);
  await expect(page.getByTestId('dashboard-surveys')).toHaveCount(0);

  // Reset to default brings the command centre layout back.
  await page.getByTestId('customize-dashboard').click();
  await page.getByTestId('customize-reset').click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();
  await expect(page.locator('[data-card="journey"]')).toHaveCount(0);
  await expect(page.locator('[data-card="trend"]')).toHaveCount(0);
  await page.keyboard.press('Escape');

  // The performance numbers open All surveys with the matching filter.
  await page.getByTestId('band-active').click();
  await expect(page).toHaveURL(/\/surveys\?status=LIVE$/);
  await expect(page.getByLabel('Sort surveys')).toBeVisible();
  await page.goto('/');
  await page.getByTestId('band-responses').click();
  await expect(page).toHaveURL(/\/surveys\?sort=responses$/);
  await expect(page.getByLabel('Sort surveys')).toHaveValue('responses');
});
