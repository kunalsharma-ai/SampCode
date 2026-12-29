/**
 * Kunal 2026-12-29: the left menu can be hidden for a full page view on every page, or folded to an icon rail.
 * - Top bar button (hover hint) and Ctrl+\ hide and show the menu; the page then uses the full width.
 * - The << button in the menu folds it to icons (names stay as hover hints and for screen readers).
 * - The choice is remembered per user in this browser and survives navigation and reloads, survey builder included.
 * - Phones keep the slide-in drawer.
 */
import { expect, test, type Page } from '@playwright/test';
import { createSurvey } from './survey-helper';

const run = `cm${Date.now().toString(36)}`;
const shot = async (p: Page, name: string) => {
  if (!process.env.SHOTS) return;
  await p.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};
const sidebarWidth = (p: Page) => p.locator('aside.nx-sidebar').evaluate((el) => el.getBoundingClientRect().width);
const mainLeft = (p: Page) => p.locator('.nx-main').evaluate((el) => el.getBoundingClientRect().left);

test('left menu hides for full page view, folds to icons, and is remembered', async ({ page }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Menu ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  const menu = page.getByRole('complementary', { name: 'Main' });
  const toggle = page.getByTestId('menu-toggle');
  await expect(menu).toBeVisible();
  await expect(toggle).toHaveAccessibleName('Hide menu');
  await expect(toggle).toHaveAttribute('data-tip', /Hide menu for full page view \((Ctrl\+|⌘)\\\)/);
  await shot(page, 'menu-01-full');

  // Hide: the page starts at the left edge.
  await toggle.click();
  await expect(menu).toBeHidden();
  await expect(toggle).toHaveAccessibleName('Show menu');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect.poll(() => mainLeft(page)).toBe(0);
  await toggle.hover();
  await shot(page, 'menu-02-hidden');

  // Remembered on other pages and after a reload.
  await page.goto('/surveys');
  await expect(page.getByTestId('app-shell')).toHaveClass(/menu-hidden/);
  await expect(menu).toBeHidden();
  await page.reload();
  await expect(menu).toBeHidden();

  // Keyboard shortcut brings it back (and hides it again).
  await page.keyboard.press('Control+Backslash');
  await expect(menu).toBeVisible();
  await page.keyboard.press('Control+Backslash');
  await expect(menu).toBeHidden();
  await toggle.click();
  await expect(menu).toBeVisible();
  await expect.poll(() => sidebarWidth(page)).toBeGreaterThan(200);

  // Fold to icons: a narrow rail whose links keep their names.
  await page.getByTestId('menu-rail-toggle').click();
  await expect(page.getByTestId('app-shell')).toHaveClass(/menu-rail/);
  await expect.poll(() => sidebarWidth(page)).toBeLessThan(90);
  const surveysLink = menu.getByRole('link', { name: 'All surveys' });
  await expect(surveysLink).toBeVisible();
  await expect(surveysLink).toHaveAttribute('data-tip', 'All surveys');
  await expect(page.getByTestId('sidebar-plan')).toBeHidden();
  await surveysLink.hover();
  await shot(page, 'menu-03-icons');

  // Hiding from the rail and showing again returns to the rail.
  await toggle.click();
  await expect(menu).toBeHidden();
  await toggle.click();
  await expect(page.getByTestId('app-shell')).toHaveClass(/menu-rail/);

  // Survey builder: the rail stays, the builder gets the width; hidden works there too.
  await createSurvey(page, `Menu survey ${run}`);
  await expect(page.getByTestId('app-shell')).toHaveClass(/menu-rail/);
  await shot(page, 'menu-04-builder-icons');
  await toggle.click();
  await expect(menu).toBeHidden();
  await expect.poll(() => mainLeft(page)).toBe(0);
  await shot(page, 'menu-05-builder-hidden');

  // Back to the full menu for the next check.
  await toggle.click();
  await page.getByTestId('menu-rail-toggle').click();
  await expect(page.getByTestId('app-shell')).not.toHaveClass(/menu-rail|menu-hidden/);
  await expect.poll(() => sidebarWidth(page)).toBeGreaterThan(200);

  // Phones: the desktop buttons are gone and the drawer still opens from the menu button.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(toggle).toBeHidden();
  await page.getByRole('button', { name: 'Open menu' }).click();
  await expect(page.getByTestId('app-shell')).toHaveClass(/nav-open/);
  await expect(menu.getByRole('link', { name: 'All surveys' })).toBeInViewport();
});

test('a hidden menu on a phone-sized window does not hide the drawer', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Menu phone ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`phone-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();
  await page.getByTestId('menu-toggle').click();
  await expect(page.getByRole('complementary', { name: 'Main' })).toBeHidden();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Open menu' }).click();
  await expect(page.getByRole('complementary', { name: 'Main' }).getByRole('link', { name: 'All surveys' })).toBeInViewport();
});
