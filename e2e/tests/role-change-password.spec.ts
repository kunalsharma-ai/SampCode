/**
 * ADR 0076 (Kunal 2026-12-30): changing a member's role on Users & permissions opens a second confirmation that
 * names the member, the old and the new role, and asks for the administrator's own current password.
 * Set SHOTS=<folder> to also save screenshots.
 */
import { expect, test, type Page } from '@playwright/test';

const run = `rc${Date.now().toString(36)}`;
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: false });
};

test('a role change is confirmed with the admin password', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Role confirm ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  const made = await page.request.post('/api/surveys', { data: { name: 'Role wave' }, headers: { 'x-zapx-csrf': '1' } });
  expect(made.ok(), await made.text()).toBe(true);
  await page.getByRole('complementary', { name: 'Main' }).getByRole('link', { name: 'Users & permissions' }).click();
  const team = page.getByTestId('team');
  // ADR 0084: viewers are added in "Add a viewer or interviewer".
  const guest = team.getByTestId('add-viewer-interviewer');
  await guest.getByLabel('Name', { exact: true }).fill('Rita Role');
  await guest.getByLabel('Viewer email (they sign in with it)').fill(`rita-${run}@test.zapx`);
  await guest.getByLabel('Password', { exact: true }).fill('member-password-1');
  // ADR 0080: a viewer is given the surveys they may see.
  await team
    .getByTestId('viewer-surveys')
    .getByRole('checkbox', { name: /Role wave/ })
    .check();
  await guest.getByRole('button', { name: 'Add viewer' }).click();
  const role = team.getByLabel('Role of Rita Role');
  await expect(role).toHaveValue('VIEWER');

  // Picking a new role only opens the confirmation; the role stays until the password is confirmed.
  await role.selectOption('ADMIN');
  const dialog = page.getByTestId('password-confirm-dialog');
  await expect(dialog.getByRole('heading', { name: "Change Rita Role's role?" })).toBeVisible();
  await expect(dialog.getByTestId('role-change-summary')).toContainText('from viewer to admin');
  await expect(dialog.getByRole('button', { name: 'Change role' })).toBeDisabled();
  await expect(role).toHaveValue('VIEWER');

  // Cancel keeps the old role.
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(role).toHaveValue('VIEWER');

  // A wrong password keeps the dialog open with the error.
  await role.selectOption('PROGRAMMER');
  await dialog.getByLabel('Your current password').fill('not-my-password');
  await dialog.getByRole('button', { name: 'Change role' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Your current password is incorrect');
  await shot(page, 'role-change-wrong-password');
  await expect(role).toHaveValue('VIEWER');

  // The right password saves it.
  await dialog.getByLabel('Your current password').fill('e2e-password-123');
  await shot(page, 'role-change-confirm');
  await dialog.getByRole('button', { name: 'Change role' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(role).toHaveValue('PROGRAMMER');
  await expect(team.getByRole('status').filter({ hasText: 'from viewer to programmer' })).toBeVisible();
});
