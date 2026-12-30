/**
 * Issue #145: Users & permissions (create a user with permission checkboxes) and the reportal link of a survey
 * (public, or for signed-in members who can see the survey).
 * Set SHOTS=<folder> to also save screenshots.
 */
import { expect, test, type Page } from '@playwright/test';
import { ensureLaunchCountry } from './confirm-helper';

const run = `pr${Date.now().toString(36)}`;
const patEmail = `pat-${run}@test.zapx`;
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true });
};
const definition = {
  schemaVersion: 1,
  title: 'Reportal',
  pages: [{ id: 'P1', questions: [{ id: 'Q1', type: 'numeric', text: 'How old are you?', min: 0, max: 120 }] }],
};

test('users with permission checkboxes and the survey reportal link', async ({ page, browser }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Permissions ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  // --- Users & permissions: in the left menu just above Settings (Kunal 2026-12-30), a programmer without "add" and "delete" ---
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
  const boxes = team.getByRole('group', { name: 'Permissions of the new member' });
  await expect(boxes.getByRole('checkbox')).toHaveCount(6);
  await boxes.getByLabel('Add new surveys').uncheck();
  await boxes.getByLabel('Delete and archive surveys').uncheck();
  await shot(page, 'users-permissions-add');
  await team.getByRole('button', { name: 'Add member' }).click();
  const patRow = team.getByRole('row', { name: /Pat Programmer/ });
  await expect(patRow.getByTestId('member-permissions')).toContainText('4 of 6');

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

  // --- Pat: no "New survey", no archive; the survey opens ---
  const patCtx = await browser.newContext();
  const pat = await patCtx.newPage();
  await pat.goto('/login');
  await pat.getByLabel('Email').fill(patEmail);
  await pat.getByLabel('Password').fill('member-password-1');
  await pat.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(pat.getByTestId('dashboard-surveys')).toBeVisible();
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

  // --- The admin gives Pat "Add new surveys" later ---
  await page.goto('/settings/users');
  await patRow.getByRole('button', { name: 'Change permissions of Pat Programmer' }).click();
  await patRow.getByRole('group', { name: 'Permissions of Pat Programmer' }).getByLabel('Add new surveys').check();
  await patRow.getByRole('button', { name: 'Save permissions' }).click();
  await expect(patRow.getByTestId('member-permissions')).toContainText('5 of 6');
  expect((await pat.request.post('/api/surveys', { data: { name: 'Allowed now' }, headers })).status()).toBe(201);
});
