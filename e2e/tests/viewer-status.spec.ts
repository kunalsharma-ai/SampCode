/**
 * Viewers (Kunal 2026-12-30, ADR 0080): an administrator adds an outside person as a viewer with their email, ticks
 * the surveys they may see and sets an access period; there is no permissions grid for viewers. The viewer signs in
 * and lands on the live survey status dashboard: per survey its status and totals (clicks, completes, terminates,
 * over quota…), with no vendor or client names, and every other page shows them the same dashboard.
 * Set SHOTS=<folder> to also save screenshots.
 */
import { expect, test, type Page } from '@playwright/test';
import { ensureLaunchCountry } from './confirm-helper';

const run = `vw${Date.now().toString(36)}`;
const vicEmail = `client-${run}@test.zapx`;
const shot = async (p: Page, name: string, fullPage = false) => {
  if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage });
};
const definition = {
  schemaVersion: 1,
  title: 'Coffee habits',
  terminations: [{ id: 'T_YOUNG', condition: 'AGE < 18', label: 'Under 18' }],
  pages: [{ id: 'P1', questions: [{ id: 'AGE', type: 'numeric', text: 'How old are you?', min: 0, max: 120 }] }],
};

test('a viewer gets the live status of the surveys picked for them, and nothing else', async ({ page, browser }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Viewers ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  // Data: two live surveys with a vendor and a few respondents, and a draft.
  const headers = { 'x-zapx-csrf': '1' };
  const call = async (path: string, data: unknown, method: 'post' | 'put' = 'post') => {
    const res = await page.request[method](`/api${path}`, { data, headers });
    expect(res.ok(), `${path}: ${await res.text()}`).toBe(true);
    return res.json();
  };
  const launch = async (name: string, target: number) => {
    const s = await call('/surveys', { name });
    await call(`/projects/${s.projectId}/vendors`, { name: 'Hidden Panel Co', code: 'HP' });
    await call(`/surveys/${s.id}/draft`, { definition }, 'put');
    await ensureLaunchCountry(page, s.id);
    await call(`/surveys/${s.id}/publish`, {});
    await call(`/surveys/${s.id}/target`, { targetCompletes: target }, 'put');
    return s.id as string;
  };
  const coffee = await launch('Coffee habits wave 2', 20);
  const tea = await launch('Tea concept test', 50);
  await call('/surveys', { name: 'Internal pilot' });
  const respond = async (id: string, uid: string, age: number | null) => {
    const start = await page.request.post(`/api/public/s/${id}/start`, { data: { query: { vid: 'HP', uid } } });
    expect(start.ok(), await start.text()).toBe(true);
    const { token } = await start.json();
    if (age !== null)
      expect((await page.request.post(`/api/public/r/${token}/answers`, { data: { pageId: 'P1', answers: { AGE: age } } })).ok()).toBe(
        true,
      );
  };
  for (const [uid, age] of [
    ['A1', 30],
    ['A2', 41],
    ['A3', 16],
    ['A4', null],
    ['A5', 25],
  ] as const)
    await respond(coffee, uid, age);
  await respond(tea, 'B1', 52);

  // --- Users & permissions: add the viewer with email, surveys and an access period; no grid ---
  await page.goto('/settings/users');
  const team = page.getByTestId('team');
  // ADR 0084: viewers are added in "Add a viewer or interviewer", which has no permissions grid.
  const guest = team.getByTestId('add-viewer-interviewer');
  await guest.getByLabel('Name', { exact: true }).fill('Riya Client');
  await guest.getByLabel('Password', { exact: true }).fill('client-password-1');
  await expect(guest.getByRole('group', { name: 'Permissions of the new member' })).toHaveCount(0);
  await expect(guest.getByTestId('grid-full-access')).toHaveCount(0);
  await guest.getByLabel('Viewer email (they sign in with it)').fill(vicEmail);
  const inAMonth = new Date(Date.now() + 30 * 86_400_000);
  const until = `${inAMonth.getFullYear()}-${String(inAMonth.getMonth() + 1).padStart(2, '0')}-${String(inAMonth.getDate()).padStart(2, '0')}`;
  await guest.getByTestId('access-period').getByLabel('Access until').fill(until);
  const picker = team.getByTestId('viewer-surveys');
  await expect(picker).toContainText('Internal pilot');
  await expect(picker.getByText('Draft', { exact: true })).toBeVisible();
  // ADR 0085: a draft can be ticked, but the viewer sees it only once it is live.
  await expect(picker.getByRole('listitem').filter({ hasText: 'Internal pilot' })).toContainText('shown once live');
  // At least one survey is needed.
  await guest.getByRole('button', { name: 'Add viewer' }).click();
  await expect(team.getByRole('alert')).toContainText('Tick at least one survey');
  await picker.getByRole('checkbox', { name: /Coffee habits wave 2/ }).check();
  await picker.getByRole('checkbox', { name: /Internal pilot/ }).check();
  await expect(picker).toContainText('2 of 3 ticked');
  await shot(page, 'add-viewer-form', true);
  await guest.getByRole('button', { name: 'Add viewer' }).click();
  const row = team.getByRole('row', { name: /Riya Client/ });
  await expect(row.getByTestId('member-permissions')).toContainText('Survey status only');
  await expect(row.getByTestId('member-surveys')).toContainText('2 surveys');
  await expect(row.getByTestId('member-period')).toContainText('until');
  // Change the surveys later: swap the pilot for the tea test.
  await row.getByRole('button', { name: 'Surveys of Riya Client' }).click();
  const edit = team.getByRole('group', { name: 'Surveys Riya Client can see' });
  await edit.getByRole('checkbox', { name: /Internal pilot/ }).uncheck();
  await edit.getByRole('checkbox', { name: /Tea concept test/ }).check();
  await shot(page, 'change-viewer-surveys', true);
  await team.getByRole('button', { name: 'Save surveys' }).click();
  await expect(row.getByTestId('member-surveys')).toContainText('2 surveys');

  // --- The viewer signs in: the survey status dashboard, nothing else ---
  const vic = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await vic.goto('/login');
  await vic.getByLabel('Email').fill(vicEmail);
  await vic.getByLabel('Password').fill('client-password-1');
  await vic.getByRole('button', { name: 'Sign in', exact: true }).click();
  const status = vic.getByTestId('viewer-status');
  await expect(status).toBeVisible();
  await expect(status.getByRole('heading', { level: 1, name: 'Survey status' })).toBeVisible();
  const table = status.getByTestId('viewer-table');
  await expect(table.locator('tbody tr')).toHaveCount(2);
  const coffeeRow = status.getByTestId(`viewer-row-${coffee}`);
  await expect(coffeeRow).toContainText('Coffee habits wave 2');
  await expect(coffeeRow).toContainText('Live');
  await expect(coffeeRow.locator('[data-col="clicks"]')).toHaveText('5');
  await expect(coffeeRow.locator('[data-col="completes"]')).toHaveText('3');
  await expect(coffeeRow.locator('[data-col="terminates"]')).toHaveText('1');
  await expect(coffeeRow.locator('[data-col="inProgress"]')).toHaveText('1');
  await expect(coffeeRow).toContainText('3 / 20');
  await expect(status.getByTestId('viewer-totals')).toContainText('Over quota');
  await expect(status.getByTestId('viewer-access-until')).toBeVisible();
  // No vendor or other names, and no studio menu.
  await expect(status).not.toContainText('Hidden Panel Co');
  await expect(status).not.toContainText('Internal pilot');
  const menu = vic.getByRole('complementary', { name: 'Main' });
  expect((await menu.locator('.nx-nav').getByRole('link').allInnerTexts()).map((t) => t.trim())).toEqual(['Survey status', 'Settings']);
  await shot(vic, 'viewer-dashboard');
  await status.getByRole('tab', { name: /Live/ }).click();
  await expect(table.locator('tbody tr')).toHaveCount(2);

  // Any other page shows the same dashboard; the server refuses the rest.
  await vic.goto(`/surveys/${coffee}`);
  await expect(vic.getByTestId('viewer-status')).toBeVisible();
  await expect(vic.getByRole('heading', { level: 1, name: 'Survey status' })).toBeVisible();
  expect((await vic.request.get(`/api/surveys/${coffee}`)).status()).toBe(403);
  expect((await vic.request.get(`/api/surveys/${coffee}/fieldwork`)).status()).toBe(403);
  // Their own account still opens.
  await vic.goto('/account');
  await expect(vic.getByTestId('viewer-status')).toHaveCount(0);

  // Phone width.
  await vic.setViewportSize({ width: 390, height: 844 });
  await vic.goto('/');
  await expect(vic.getByTestId('viewer-status')).toBeVisible();
  await shot(vic, 'viewer-dashboard-phone', true);
});
