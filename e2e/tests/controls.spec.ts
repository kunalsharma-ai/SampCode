/**
 * The switches for the whole application (ADR 0109) as people see them: maintenance over an open page without losing what
 * they typed, the closed website and survey pages, and the Console, which stays open. Set with the command for the server;
 * the API, in its own process, follows within seconds.
 */
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

const cli = join(__dirname, '../../apps/api/dist/cli/set-switch.js');
const set = (...args: string[]) => execFileSync('node', [cli, ...args]).toString();
const run = `sw${Date.now().toString(36)}`;

test.afterEach(() => {
  set('maintenance', 'off');
  set('application', 'on');
});

test('maintenance and a closed application', async ({ page, request }) => {
  const state = async () => (await request.get('/api/public/service-state')).status();
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`Switches ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  // An open page keeps what was typed, and goes on by itself.
  await page.goto('/account');
  const typed = page.locator('input[type=password]').first();
  await typed.fill('Half typed');
  set('maintenance', 'on', 'Back at <b>six</b>.');
  const notice = page.getByTestId('service-notice');
  await expect(notice).toContainText('Back at <b>six</b>.', { timeout: 40_000 });
  // A new page shows the message, and the public website stays.
  const other = await page.context().newPage();
  expect((await other.goto('/projects'))!.status()).toBe(503);
  await expect(other.getByTestId('closed')).toContainText('Back at <b>six</b>.');
  expect((await other.goto('/why-sampcode'))!.status()).toBe(200);
  set('maintenance', 'off');
  await expect(notice).toBeHidden({ timeout: 30_000 });
  await expect(typed).toHaveValue('Half typed');

  // Closed: the website and surveys as well, but not SampCode's own Console.
  set('application', 'off', 'Closed today.');
  await expect.poll(state, { timeout: 10_000 }).toBe(503);
  await expect.poll(async () => (await other.goto('/why-sampcode'))!.status(), { timeout: 10_000 }).toBe(503);
  await expect(other.getByTestId('closed')).toContainText('Closed today.');
  // Where "Open" on the Sampledge website leads.
  expect((await other.goto('/api/auth/oidc/start'))!.status()).toBe(503);
  await expect(other.getByTestId('closed')).toContainText('Closed today.');
  await other.goto('http://localhost:5173/s/some-survey');
  await expect(other.getByText('Closed today.')).toBeVisible();
  expect((await other.goto('/console/login'))!.status()).toBe(200);
  await expect(other.getByLabel('Email')).toBeVisible();
  await expect(other.getByTestId('service-notice')).toBeHidden();
  set('application', 'on');
  await expect.poll(state, { timeout: 10_000 }).toBe(200);
  // Everybody was signed out.
  await expect.poll(async () => (await page.request.get('/api/auth/me')).status()).toBe(401);
});
