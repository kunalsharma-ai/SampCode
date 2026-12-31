/**
 * ADR 0084 (Kunal 2026-12-31): "Add a team member" offers only administrator or programmer, with the permissions
 * grid; viewers and interviewers are added in a separate "Add a viewer or interviewer" form with no grid.
 * Set SHOTS=<folder> to also save screenshots.
 */
import { expect, test, type Page } from '@playwright/test';

const run = `tg${Date.now().toString(36)}`;
const shot = async (page: Page, name: string, fullPage = false) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage });
};

test('team members and viewers or interviewers are added in separate forms', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Team split ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();
  const made = await page.request.post('/api/surveys', { data: { name: 'Door to door wave' }, headers: { 'x-zapx-csrf': '1' } });
  expect(made.ok(), await made.text()).toBe(true);

  await page.goto('/settings/users');
  const team = page.getByTestId('team');
  const member = team.getByTestId('add-team-member');
  const guest = team.getByTestId('add-viewer-interviewer');

  // --- Add a team member: administrator, programmer or sales person (ADR 0091), with the grid ---
  const role = member.getByLabel('Role', { exact: true });
  await expect(role.locator('option')).toHaveText(['admin', 'programmer', 'sales person']);
  await expect(member.getByTestId('permission-grid')).toBeVisible();
  await member.getByLabel('Member name').fill('Pia Programmer');
  await member.getByLabel('Member email').fill(`pia-${run}@test.zapx`);
  await member.getByLabel('Initial password').fill('member-password-1');
  await member
    .getByRole('row', { name: /Companies/ })
    .getByRole('checkbox', { name: 'Full access to Companies' })
    .uncheck();
  await member.scrollIntoViewIfNeeded();
  await shot(page, 'add-team-member', true);
  await member.getByRole('button', { name: 'Add member' }).click();
  await expect(team.getByRole('row', { name: /Pia Programmer/ }).getByTestId('member-permissions')).toContainText(/of/);
  // An administrator has full access: no grid to set.
  await role.selectOption('ADMIN');
  await expect(member.getByTestId('permission-grid')).toHaveCount(0);

  // --- Add a viewer or interviewer: no grid, surveys + access period ---
  const kind = guest.getByLabel('Viewer or interviewer');
  await expect(kind.locator('option')).toHaveText(['viewer', 'interviewer']);
  await expect(guest.getByTestId('permission-grid')).toHaveCount(0);
  await kind.selectOption('INTERVIEWER');
  await guest.getByLabel('Name', { exact: true }).fill('Ivan Field');
  await guest.getByLabel('Interviewer email (they sign in with it)').fill(`ivan-${run}@test.zapx`);
  await guest.getByLabel('Password', { exact: true }).fill('field-password-1');
  const inAWeek = new Date(Date.now() + 7 * 86_400_000);
  const until = `${inAWeek.getFullYear()}-${String(inAWeek.getMonth() + 1).padStart(2, '0')}-${String(inAWeek.getDate()).padStart(2, '0')}`;
  await guest.getByTestId('access-period').getByLabel('Access until').fill(until);
  const picker = guest.getByTestId('interviewer-surveys');
  await picker.getByRole('checkbox', { name: /Door to door wave/ }).check();
  await guest.scrollIntoViewIfNeeded();
  await shot(page, 'add-viewer-or-interviewer', true);
  await guest.getByRole('button', { name: 'Add interviewer' }).click();
  const row = team.getByRole('row', { name: /Ivan Field/ });
  await expect(row.getByLabel('Role of Ivan Field')).toHaveValue('INTERVIEWER');
  await expect(row.getByTestId('member-permissions')).toContainText('Interviews only');
  await expect(row.getByTestId('member-surveys')).toContainText('1 survey');
  await expect(row.getByTestId('member-period')).toContainText('until');
  await shot(page, 'team-list');
});
