/**
 * Kunal 2026-12-29: the left menu can be hidden for a full page view on every page.
 * - Top bar button (hover hint) and Ctrl+\ hide and show the menu; the page then uses the full width.
 * - Kunal 2026-12-30: no second "Collapse menu" button (and no icon rail) in the menu; the top bar button is enough.
 * - Kunal 2026-12-30: plan card, My account and sign-out are under the top-right profile icon, not in the menu.
 * - The choice is remembered per user in this browser and survives navigation and reloads, survey builder included.
 * - Kunal 2026-12-30: a + button in the top bar opens "New survey" (Create survey dialog, then the new draft).
 * - Phones keep the slide-in drawer.
 */
import { expect, test, type Page } from '@playwright/test';

const run = `cm${Date.now().toString(36)}`;
const shot = async (p: Page, name: string) => {
  if (!process.env.SHOTS) return;
  await p.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};
const sidebarWidth = (p: Page) => p.locator('aside.nx-sidebar').evaluate((el) => el.getBoundingClientRect().width);
const mainLeft = (p: Page) => p.locator('.nx-main').evaluate((el) => el.getBoundingClientRect().left);

test('left menu hides for full page view, is remembered, and account items sit in the profile menu', async ({ page }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Menu ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  const menu = page.getByRole('complementary', { name: 'Main' });
  const toggle = page.getByTestId('menu-toggle');
  await expect(menu).toBeVisible();
  await expect(toggle).toHaveAccessibleName('Hide menu');
  await expect(toggle).toHaveAttribute('data-tip', /Hide menu for full page view \((Ctrl\+|⌘)\\\)/);
  await shot(page, 'menu-01-full');

  // Plan, My account and sign-out: not in the left menu, but in the profile menu (closes on Escape / outside click).
  await expect(menu.getByTestId('plan-card')).toHaveCount(0);
  await expect(menu.getByTestId('my-account')).toHaveCount(0);
  const profile = page.getByTestId('profile-menu');
  const panel = page.getByTestId('profile-panel');
  await expect(profile).toHaveAttribute('aria-expanded', 'false');
  await profile.click();
  await expect(panel).toBeVisible();
  await expect(profile).toHaveAttribute('aria-expanded', 'true');
  await expect(panel.getByTestId('plan-card')).toBeVisible();
  await expect(panel.getByRole('link', { name: 'Manage plan' })).toBeVisible();
  await expect(panel.getByTestId('my-account')).toBeVisible();
  // Kunal 2026-12-30: Settings right under My account, same page as the left menu's Settings.
  await expect(panel.getByTestId('profile-settings')).toHaveAttribute('href', '/settings');
  await expect(panel.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible();
  await expect(panel.getByTestId('sign-out-everywhere')).toBeVisible();
  await page.waitForTimeout(300);
  await shot(page, 'menu-00-profile-menu');
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(profile).toBeFocused();
  await profile.click();
  await expect(panel).toBeVisible();
  await page.locator('.nx-main main').click({ position: { x: 5, y: 5 } });
  await expect(panel).toBeHidden();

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

  // No second collapse control in the menu, and an old stored icon-rail choice shows the full menu.
  await expect(page.getByTestId('menu-rail-toggle')).toHaveCount(0);
  await expect(menu.getByRole('button', { name: /collapse/i })).toHaveCount(0);
  await page.evaluate(() => {
    for (const k of Object.keys(localStorage)) if (k.startsWith('sampcode.menu')) localStorage.setItem(k, '{"rail":true,"hidden":false}');
  });
  await page.reload();
  await expect(page.getByTestId('app-shell')).not.toHaveClass(/menu-rail|menu-hidden/);
  await expect.poll(() => sidebarWidth(page)).toBeGreaterThan(200);

  // Top bar + button: opens "New survey", which makes the draft and opens its Build page (from any page).
  await page.goto('/companies');
  const plus = page.getByTestId('quick-create');
  await expect(plus).toHaveAccessibleName('Create new');
  await plus.click();
  await expect(plus).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('menuitem', { name: 'New survey' })).toBeVisible();
  await page.waitForTimeout(300); // let the menu's pop-in finish for the screenshot
  await shot(page, 'menu-06-plus-open');
  await page.getByRole('menuitem', { name: 'New survey' }).click();
  const dialog = page.getByRole('dialog', { name: 'Create a survey' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId('create-survey-client')).toBeEnabled();
  await dialog.getByTestId('create-survey-client').selectOption({ label: 'No client' });
  await dialog.getByLabel('Survey title').fill(`Menu survey ${run}`);
  await dialog.getByRole('button', { name: 'Create survey' }).click();
  await expect(page.getByRole('heading', { level: 1, name: `Menu survey ${run}` })).toBeVisible();
  await expect(page).toHaveURL(/\/surveys\/[^/?]+/);

  // Survey builder: hidden works there too and the builder gets the width.
  await toggle.click();
  await expect(menu).toBeHidden();
  await expect.poll(() => mainLeft(page)).toBe(0);
  await shot(page, 'menu-05-builder-hidden');
  await toggle.click();
  await expect(menu).toBeVisible();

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
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();
  await page.getByTestId('menu-toggle').click();
  await expect(page.getByRole('complementary', { name: 'Main' })).toBeHidden();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Open menu' }).click();
  await expect(page.getByRole('complementary', { name: 'Main' }).getByRole('link', { name: 'All surveys' })).toBeInViewport();
});
