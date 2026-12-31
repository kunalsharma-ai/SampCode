/**
 * Interviewer surveys (Kunal 2026-12-31, ADR 0082): on Users & permissions an administrator assigns surveys to an
 * interviewer when adding them and changes the list later ("Choose surveys"). The same assignments show in the
 * survey's Interviewers tab, and the interviewer's mobile app lists exactly these surveys.
 * Set SHOTS=<folder> to also save screenshots.
 */
import { expect, test, type Page } from '@playwright/test';
import { ensureLaunchCountry } from './confirm-helper';

const run = `iv${Date.now().toString(36)}`;
const shot = async (p: Page, name: string, fullPage = false) => {
  if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage });
};
const definition = {
  schemaVersion: 1,
  title: 'Shop visit',
  pages: [{ id: 'P1', questions: [{ id: 'AGE', type: 'numeric', text: 'How old are you?', min: 0, max: 120 }] }],
};

test('surveys are assigned to an interviewer on Users & permissions and reach their app', async ({ page }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Interviewers ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  const headers = { 'x-zapx-csrf': '1' };
  const call = async (path: string, data: unknown, method: 'post' | 'put' = 'post') => {
    const res = await page.request[method](`/api${path}`, { data, headers });
    expect(res.ok(), `${path}: ${await res.text()}`).toBe(true);
    return res.json();
  };
  const launch = async (name: string) => {
    const s = await call('/surveys', { name });
    await call(`/surveys/${s.id}/draft`, { definition }, 'put');
    await ensureLaunchCountry(page, s.id);
    await call(`/surveys/${s.id}/publish`, {});
    return s.id as string;
  };
  const shop = await launch('Shop visit wave 1');
  await launch('Home visit pilot');
  await call('/surveys', { name: 'Street intercept draft' });

  // --- Add the interviewer with one survey ticked ---
  await page.goto('/settings/users');
  const team = page.getByTestId('team');
  // ADR 0084: interviewers are added in "Add a viewer or interviewer".
  const guest = team.getByTestId('add-viewer-interviewer');
  await guest.getByLabel('Viewer or interviewer').selectOption('INTERVIEWER');
  await guest.getByLabel('Name', { exact: true }).fill('Simran Field');
  await guest.getByLabel('Interviewer email (they sign in with it)').fill(`simran-${run}@test.zapx`);
  await guest.getByLabel('Password', { exact: true }).fill('field-password-1');
  const picker = guest.getByTestId('interviewer-surveys');
  await expect(picker).toContainText('Surveys assigned to this interviewer');
  await expect(picker).toContainText('SampCode mobile app');
  await picker.getByRole('checkbox', { name: /Shop visit wave 1/ }).check();
  await shot(page, 'add-interviewer-surveys', true);
  await guest.getByRole('button', { name: 'Add interviewer' }).click();
  const row = team.getByRole('row', { name: /Simran Field/ });
  await expect(row.getByTestId('member-surveys')).toContainText('1 survey');

  // --- Change the list later ---
  await row.getByRole('button', { name: 'Surveys of Simran Field' }).click();
  const edit = team.getByRole('group', { name: 'Surveys assigned to Simran Field' });
  await edit.getByRole('checkbox', { name: /Home visit pilot/ }).check();
  await shot(page, 'choose-interviewer-surveys', true);
  await team.getByRole('button', { name: 'Save surveys' }).click();
  await expect(row.getByTestId('member-surveys')).toContainText('2 surveys');

  // --- The survey's Interviewers tab shows the same assignment ---
  await page.goto(`/surveys/${shop}?tab=capi`);
  await expect(page.getByTestId('capi-assignments')).toContainText('Simran Field');
  await expect(page.getByTestId('capi-assignments')).toContainText('My surveys in the SampCode mobile app');

  // --- The interviewer's app lists exactly the assigned surveys ---
  const login = await page.request.post('/api/auth/login', {
    data: { email: `simran-${run}@test.zapx`, password: 'field-password-1' },
    headers: { 'X-ZAPX-Client': 'mobile' },
  });
  expect(login.ok(), await login.text()).toBe(true);
  const { token } = await login.json();
  const mine = await page.request.get('/api/capi/mobile/surveys', {
    headers: { Authorization: `Bearer ${token}`, 'X-ZAPX-Client': 'mobile' },
  });
  expect(mine.ok(), await mine.text()).toBe(true);
  expect((await mine.json()).map((s: { name: string }) => s.name).sort()).toEqual(['Home visit pilot', 'Shop visit wave 1']);
});
