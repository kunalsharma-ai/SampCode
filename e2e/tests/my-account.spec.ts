/**
 * Kunal 2026-12-30: My account shows my details, my organization's plan (limits, this month's use, features) and
 * the state of its subscription, as cards across the page, with Change password kept.
 */
import { expect, test, type Page } from '@playwright/test';

const run = `ma${Date.now().toString(36)}`;
const shot = async (p: Page, name: string) => {
  if (!process.env.SHOTS) return;
  await p.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true });
};

test('My account shows details, plan and subscription next to Change password', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Account ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  await page.getByTestId('profile-menu').click();
  await page.getByTestId('my-account').click();
  await expect(page).toHaveURL(/\/account$/);

  const profile = page.getByTestId('account-profile');
  await expect(profile.getByRole('heading', { name: 'Your details' })).toBeVisible();
  await expect(profile).toContainText('E2E Admin');
  await expect(profile).toContainText(`admin-${run}@test.zapx`);
  await expect(page.getByTestId('account-role')).toContainText('Administrator');
  await expect(profile).toContainText(`E2E Account ${run}`);
  await expect(profile).toContainText('Member since');
  // Signing up is not a sign-in: shown as not available rather than made up.
  await expect(page.getByTestId('account-last-sign-in')).toContainText(/Not available|\d{4}/);

  const plan = page.getByTestId('account-plan');
  await expect(page.getByTestId('account-plan-name')).toContainText('SampCode');
  await expect(plan).toContainText('Completes this month');
  await expect(plan).toContainText('Team members');
  await expect(plan.getByTestId('account-features')).toContainText(/Features: \d+ of \d+ web features/);

  const sub = page.getByTestId('account-subscription');
  await expect(page.getByTestId('account-subscription-state')).toHaveText('Active');
  await expect(page.getByTestId('account-subscription-end')).toContainText('No end date');
  await expect(sub.getByTestId('account-manage-plan')).toHaveAttribute('href', '/settings/plan');

  await expect(page.getByTestId('change-password')).toBeVisible();
  // Cards sit side by side across the width, not in one narrow column.
  // Polled: the page fades in and the fonts swap in just after the content arrives.
  await expect
    .poll(async () => {
      const [p, s] = await Promise.all([profile.boundingBox(), sub.boundingBox()]);
      return Math.abs(p!.y - s!.y);
    })
    .toBeLessThan(4);
  await shot(page, 'my-account-01');

  await plan.getByTestId('account-features').locator('summary').click();
  await expect(plan.getByTestId('account-features').getByRole('listitem').first()).toBeVisible();
  await shot(page, 'my-account-02-features');
});
