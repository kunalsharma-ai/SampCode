/**
 * Kunal 2026-12-30: Plan & billing is its own Settings section (no longer under Organization): the current
 * plan, usage so far, every plan side by side with Upgrade / Downgrade, and a row of invoices for the current
 * plan. Without online billing a change is a request to the SampCode operator.
 */
import { expect, test, type Page } from '@playwright/test';

const run = `pb${Date.now().toString(36)}`;
const shot = async (p: Page, name: string) => {
  if (!process.env.SHOTS) return;
  await p.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true });
};

test('Plan & billing: current plan, usage, comparison, request a change, invoices', async ({ page }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Plan ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  // Organization settings no longer show the plan or billing; the section has its own tab.
  await page.goto('/settings');
  await expect(page.getByTestId('plan-usage')).toHaveCount(0);
  await expect(page.getByTestId('billing')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: /^Plan:/ })).toHaveCount(0);
  await page.getByTestId('settings-nav').getByRole('link', { name: 'Plan & billing' }).click();
  await expect(page).toHaveURL(/\/settings\/plan$/);

  // Current plan and usage so far.
  await expect(page.getByTestId('plan-current-name')).toHaveText('Enterprise');
  await expect(page.getByTestId('plan-status')).toHaveText('Active');
  await expect(page.getByTestId('use-seats')).toContainText('1 of unlimited');
  await expect(page.getByTestId('use-completes')).toContainText(/Completes in/);
  await expect(page.getByTestId('use-counters')).toContainText('Clicks in');

  // Every plan side by side; the current one is marked.
  const compare = page.getByTestId('plan-compare');
  for (const name of ['Free', 'Team', 'Business', 'Enterprise'])
    await expect(compare.getByRole('columnheader', { name: new RegExp(name) })).toBeVisible();
  await expect(page.getByTestId('plan-col-enterprise')).toContainText('Current');
  await expect(page.getByTestId('plan-change-business')).toHaveText(/Downgrade \(request\)/);

  // Invoices row: none without online billing.
  await expect(page.getByTestId('plan-invoices')).toContainText('Invoices for your current plan');
  await expect(page.getByTestId('invoices-empty')).toContainText('Online billing is not turned on');
  await shot(page, 'plan-billing-01-overview');

  // Four team members do not fit Free (3): its Downgrade is refused with the reason.
  const headers = { 'x-zapx-csrf': '1' };
  for (const n of [1, 2, 3]) {
    const res = await page.request.post('/api/users', {
      headers,
      data: { name: `Member ${n}`, email: `m${n}-${run}@test.zapx`, password: 'member-password-1', role: 'VIEWER' },
    });
    expect(res.ok(), await res.text()).toBe(true);
  }
  await page.reload();
  await expect(page.getByTestId('use-seats')).toContainText('4 of unlimited');
  await expect(page.getByTestId('plan-change-free')).toBeDisabled();
  await expect(page.getByTestId('plan-blocked-free')).toContainText('You have 4 team members; this plan allows 3. Disable 1 to switch.');
  await expect(page.getByTestId('plan-blocked-free').getByRole('link', { name: 'Manage team members' })).toHaveAttribute(
    'href',
    '/settings/users',
  );
  await shot(page, 'plan-billing-02-downgrade-blocked');

  // Downgrade to Business: a confirm, then a request the operator answers; it can be withdrawn.
  await page.getByTestId('plan-change-business').click();
  const dialog = page.getByTestId('confirm-dialog');
  await expect(dialog).toContainText('Downgrade to Business?');
  await expect(dialog).toContainText('your request goes to your SampCode operator');
  await shot(page, 'plan-billing-03-confirm');
  await dialog.getByRole('button', { name: 'Send request' }).click();
  await expect(page.getByTestId('plan-notice')).toContainText('Request sent');
  await expect(page.getByTestId('plan-request')).toContainText('Plan change requested: Business');
  await expect(page.getByTestId('plan-change-business')).toHaveText(/Requested/);
  await shot(page, 'plan-billing-04-requested');
  await page.getByTestId('plan-request').getByRole('button', { name: 'Withdraw request' }).click();
  await expect(page.getByTestId('plan-request')).toHaveCount(0);

  // My account and the profile menu point here.
  await page.goto('/account');
  await expect(page.getByTestId('account-manage-plan')).toHaveAttribute('href', '/settings/plan');
});
