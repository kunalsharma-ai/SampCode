/**
 * Users & permissions (issue #145, per-option grid of ADR 0072: Access, Edit and Delete per option, full access
 * in one click, an access period for viewers) and the reportal link of a survey (public, or for signed-in members
 * who can see the survey).
 * Set SHOTS=<folder> to also save screenshots.
 */
import { expect, test, type Page } from '@playwright/test';
import { ensureLaunchCountry } from './confirm-helper';

const run = `pr${Date.now().toString(36)}`;
const patEmail = `pat-${run}@test.zapx`;
const vicEmail = `vic-${run}@test.zapx`;
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true });
};
const definition = {
  schemaVersion: 1,
  title: 'Reportal',
  pages: [{ id: 'P1', questions: [{ id: 'Q1', type: 'numeric', text: 'How old are you?', min: 0, max: 120 }] }],
};

test('users with a permissions grid, an access period and the survey reportal link', async ({ page, browser }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Permissions ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  // --- Users & permissions: in the left menu just above Settings (Kunal 2026-12-30), a programmer without survey Edit and Delete ---
  const sidebar = page.getByRole('complementary', { name: 'Main' });
  await expect(sidebar.getByRole('link', { name: 'Users & permissions' })).toBeVisible();
  const menu = await sidebar.locator('.nx-nav').getByRole('link').allInnerTexts();
  const usersAt = menu.findIndex((t) => t.trim() === 'Users & permissions');
  expect(usersAt).toBeGreaterThan(-1);
  expect(menu[usersAt + 1]?.trim()).toBe('Settings');
  await sidebar.getByRole('link', { name: 'Settings', exact: true }).click();
  await expect(page.getByTestId('settings-nav').getByRole('link', { name: 'Users & permissions' })).toHaveCount(0);
  await sidebar.getByRole('link', { name: 'Users & permissions' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Users & permissions' })).toBeVisible();
  const team = page.getByTestId('team');
  await team.getByLabel('Member name').fill('Pat Programmer');
  await team.getByLabel('Member email').fill(patEmail);
  await team.getByLabel('Initial password').fill('member-password-1');
  await team.getByLabel('Role', { exact: true }).selectOption('PROGRAMMER');
  const grid = team.getByRole('group', { name: 'Permissions of the new member' });
  await expect(grid.getByTestId('grid-row-companies')).toBeVisible();
  // One click: no access, then full access again.
  await grid.getByTestId('grid-no-access').click();
  await expect(grid.getByLabel('Access Surveys')).not.toBeChecked();
  await grid.getByTestId('grid-full-access').click();
  await expect(grid.getByLabel('Delete Surveys')).toBeChecked();
  await grid.getByLabel('Edit Surveys').uncheck();
  await grid.getByLabel('Delete Surveys').uncheck();
  await expect(grid.getByLabel('Full access to Surveys')).not.toBeChecked();
  // Companies switched off for Pat: unticking Access unticks Edit and Delete too.
  await grid.getByLabel('Access Companies').uncheck();
  await expect(grid.getByLabel('Edit Companies')).not.toBeChecked();
  await shot(page, 'users-permissions-add');
  await team.getByRole('button', { name: 'Add member' }).click();
  const patRow = team.getByRole('row', { name: /Pat Programmer/ });
  await expect(patRow.getByTestId('member-permissions')).toContainText('30 of 35');

  // --- A published survey with a target ---
  const headers = { 'x-zapx-csrf': '1' };
  const call = async (path: string, data: unknown, method: 'post' | 'put' = 'post') => {
    const res = await page.request[method](`/api${path}`, { data, headers });
    expect(res.ok(), `${path}: ${await res.text()}`).toBe(true);
    return res.json();
  };
  const survey = await call('/surveys', { name: 'Reportal wave', title: 'Acme customer panel' });
  await call(`/surveys/${survey.id}/draft`, { definition }, 'put');
  await ensureLaunchCountry(page, survey.id);
  await call(`/surveys/${survey.id}/publish`, {});
  await call(`/surveys/${survey.id}/target`, { targetCompletes: 50 }, 'put');

  // --- A viewer (ADR 0080): email, the surveys they may see and an access period ending in 7 days; no grid ---
  // ADR 0084: viewers are added in their own form.
  const guest = team.getByTestId('add-viewer-interviewer');
  await guest.getByLabel('Viewer or interviewer').selectOption('VIEWER');
  await guest.getByLabel('Name', { exact: true }).fill('Vic Viewer');
  await guest.getByLabel('Password', { exact: true }).fill('member-password-1');
  await guest.getByLabel('Viewer email (they sign in with it)').fill(vicEmail);
  const inAWeek = new Date(Date.now() + 7 * 86_400_000);
  const untilDay = `${inAWeek.getFullYear()}-${String(inAWeek.getMonth() + 1).padStart(2, '0')}-${String(inAWeek.getDate()).padStart(2, '0')}`;
  // Only the two date pickers and "No end date": the 7/30/90 day shortcuts are gone.
  await expect(guest.getByTestId('access-period').getByRole('button', { name: '7 days' })).toHaveCount(0);
  await guest.getByTestId('access-period').getByLabel('Access until').fill(untilDay);
  await expect(guest.getByRole('group', { name: 'Permissions of the new member' })).toHaveCount(0);
  await team
    .getByTestId('viewer-surveys')
    .getByRole('checkbox', { name: /Reportal wave/ })
    .check();
  await guest.getByRole('button', { name: 'Add viewer' }).click();
  const vicRow = team.getByRole('row', { name: /Vic Viewer/ });
  await expect(vicRow.getByTestId('member-period')).toContainText('until');
  await expect(vicRow.getByTestId('member-permissions')).toContainText('Survey status only');
  await expect(vicRow.getByTestId('member-surveys')).toContainText('1 survey');

  // --- Pat: no "New survey", no archive; the survey opens ---
  const patCtx = await browser.newContext();
  const pat = await patCtx.newPage();
  await pat.goto('/login');
  await pat.getByLabel('Email').fill(patEmail);
  await pat.getByLabel('Password').fill('member-password-1');
  await pat.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(pat.getByTestId('dashboard-surveys')).toBeVisible();
  // Companies is switched off for Pat: not in the menu, and the server refuses it.
  await expect(pat.getByRole('complementary', { name: 'Main' }).getByRole('link', { name: 'Companies' })).toHaveCount(0);
  expect((await pat.request.get('/api/companies')).status()).toBe(403);
  await expect(pat.getByTestId('dashboard-new-survey')).toHaveCount(0);
  await expect(pat.getByTestId('hero-create-survey')).toHaveCount(0);
  await pat.goto('/surveys');
  await expect(pat.getByTestId('survey-table')).toContainText('Reportal wave');
  await expect(pat.getByTestId('new-survey')).toHaveCount(0);
  await expect(pat.getByRole('button', { name: 'Archive Reportal wave' })).toHaveCount(0);
  await expect(pat.getByRole('button', { name: 'Copy survey Reportal wave' })).toHaveCount(0);
  // The server refuses it too.
  expect((await pat.request.post('/api/surveys', { data: { name: 'Nope' }, headers })).status()).toBe(403);

  // --- Admin: switch on the reportal link (anyone with the link) ---
  await page.goto(`/surveys/${survey.id}?tab=share`);
  const card = page.getByTestId('reportal-link');
  await card.getByLabel('Reportal link on').check();
  await expect(card.getByRole('textbox', { name: 'Reportal link' })).toHaveValue(/\/reportal\//);
  const link = await card.getByRole('textbox', { name: 'Reportal link' }).inputValue();
  expect(link).toMatch(/\/reportal\/[A-Za-z0-9_-]{20,}$/);
  await shot(page, 'reportal-card');
  const path = new URL(link).pathname;

  const anon = await (await browser.newContext()).newPage();
  await anon.goto(path);
  const report = anon.getByTestId('reportal-page');
  await expect(report.getByRole('heading', { level: 1, name: 'Acme customer panel' })).toBeVisible();
  await expect(report.getByTestId('reportal-status')).toHaveText('Live');
  await expect(report.getByTestId('reportal-published')).toContainText('Version 1 published');
  await expect(report.getByTestId('reportal-completes')).toContainText('0 / 50');
  await expect(report.getByTestId('reportal-daily').locator('tbody tr')).toHaveCount(14);
  await shot(anon, 'reportal-page');

  // --- Members only: strangers are asked to sign in; Pat (a member who sees the survey) gets the report ---
  await card.getByLabel('Signed-in members who can see this survey').check();
  await expect(card.getByLabel('Signed-in members who can see this survey')).toBeChecked();
  await anon.reload();
  await expect(anon.getByTestId('reportal-sign-in')).toBeVisible();
  await pat.goto(path);
  await expect(pat.getByTestId('reportal-page').getByRole('heading', { level: 1, name: 'Acme customer panel' })).toBeVisible();

  // --- New link: the old one stops working ---
  await card.getByRole('button', { name: /New link/ }).click();
  await expect(card.getByRole('textbox', { name: 'Reportal link' })).not.toHaveValue(link);
  await pat.reload();
  await expect(pat.getByRole('heading', { name: 'Report not available' })).toBeVisible();

  // --- The admin gives Pat survey Edit later, then full access with one click ---
  await page.goto('/settings/users');
  await patRow.getByRole('button', { name: 'Permissions of Pat Programmer' }).click();
  const patGrid = team.getByRole('group', { name: 'Permissions of Pat Programmer' });
  await patGrid.getByLabel('Edit Surveys').check();
  await shot(page, 'users-permissions-grid');
  await team.getByRole('button', { name: 'Save permissions' }).click();
  await expect(patRow.getByTestId('member-permissions')).toContainText('31 of 35');
  expect((await pat.request.post('/api/surveys', { data: { name: 'Allowed now' }, headers })).status()).toBe(201);
  await patRow.getByRole('button', { name: 'Permissions of Pat Programmer' }).click();
  await patGrid.getByTestId('grid-full-access').click();
  await team.getByRole('button', { name: 'Save permissions' }).click();
  await expect(patRow.getByTestId('member-permissions')).toContainText('Full access');

  // --- Vic's access period ends: Vic cannot sign in any more ---
  await vicRow.getByRole('button', { name: 'Access period of Vic Viewer' }).click();
  await team.getByRole('row').getByTestId('access-period').getByLabel('Access until').fill('2020-01-31');
  await team.getByRole('button', { name: 'Save access period' }).click();
  await expect(vicRow.getByTestId('access-expired')).toBeVisible();
  const vic = await (await browser.newContext()).newPage();
  await vic.goto('/login');
  await vic.getByLabel('Email').fill(vicEmail);
  await vic.getByLabel('Password').fill('member-password-1');
  await vic.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(vic.getByText(/Your access ended on 2020-01-31/)).toBeVisible();
});
