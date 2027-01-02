/**
 * The SampCode Console (ADR 0106), through the real UI: an owner chooses a password from a one-time link, registers a
 * client, sees what a plan change does before making it, suspends and reactivates, gives a colleague the Support role
 * (who cannot open anything else), and turns on two-step sign-in, which the next sign-in asks for.
 */
import { execFileSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const run = `co${Date.now().toString(36)}`;
const password = 'e2e-console-pass-1';
const cli = join(__dirname, '../../apps/api/dist/cli/set-console-owner.js');
const mail = (who: string) => `${who}-${run}@test.zapx`;

/** The code an authenticator app shows `steps` half-minutes from now (RFC 6238). */
function code(secret: string, steps = 0) {
  const bits = [...secret].map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('');
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + steps));
  const h = createHmac('sha1', key).update(counter).digest();
  const at = h[19]! & 15;
  return String((h.readUInt32BE(at) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

async function choosePassword(page: Page, url: string) {
  await page.goto(url);
  await expect(page).toHaveURL(/\/console\/welcome$/);
  await page.getByLabel('New password').fill(password);
  await page.getByLabel('Type it again').fill(password);
  await page.getByRole('button', { name: 'Save password' }).click();
  await page.getByRole('link', { name: 'Sign in to the Console' }).click();
}
async function signIn(page: Page, email: string) {
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

test('the Console: first owner, clients, roles and two-step sign-in', async ({ page, browser }) => {
  const link = /http\S+/.exec(execFileSync('node', [cli, mail('owner'), 'Olive Owner']).toString())![0];
  await choosePassword(page, link);
  await signIn(page, mail('owner'));
  await expect(page.getByTestId('console-hero')).toContainText('Welcome, Olive');

  // A client, and a plan change that is shown before it is made.
  await page.getByRole('link', { name: 'Register organization' }).click();
  await page.getByTestId('register-org').locator('input').first().fill(`E2E Console ${run}`);
  await page.getByTestId('admin-name-input').fill('Contact');
  await page.getByTestId('admin-email-input').fill(mail('contact'));
  await page.getByLabel(/Send a setup link/).check();
  await page.getByTestId('register-org-submit').click();
  await page.getByTestId('org-created').getByRole('link', { name: 'Open the organization' }).click();
  await expect(page).toHaveURL(/\/console\/organizations\/.+/);
  await expect(page.getByTestId('org-status')).toHaveText('Active');
  const next = (await page.getByTestId('plan-select').inputValue()) === 'business' ? 'team' : 'business';
  await page.getByTestId('plan-select').selectOption(next);
  await page.getByTestId('save-subscription').click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toContainText(/Plan: .+ → (Business|Team)/);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await page.reload();
  await expect(page.getByTestId('plan-select')).not.toHaveValue(next);
  await page.getByTestId('plan-select').selectOption(next);
  await page.getByTestId('save-subscription').click();
  await dialog.getByRole('button', { name: 'Save changes' }).click();
  await expect(dialog).toBeHidden();
  await page.reload();
  await expect(page.getByTestId('plan-select')).toHaveValue(next);

  await page.getByTestId('suspend').click();
  await page.getByLabel(/^Why is/).fill('Unpaid');
  await page.getByRole('button', { name: 'Suspend now' }).click();
  await expect(page.getByTestId('org-status')).toHaveText('Suspended');
  await page.getByTestId('reactivate').click();
  await expect(page.getByTestId('org-status')).toHaveText('Active');

  // A colleague with the Support role.
  await page.getByRole('link', { name: 'Console admins' }).click();
  await page.getByTestId('new-console-admin').click();
  const form = page.getByTestId('add-console-admin');
  await form.getByLabel('Name').fill('Sam Support');
  await form.getByLabel('Email').fill(mail('support'));
  await form.getByLabel(/^Support/).check();
  await form.getByRole('button', { name: 'Give access' }).click();
  const invite = await page.getByLabel('Console setup link').inputValue();
  const other = await (await browser.newContext()).newPage();
  await choosePassword(other, invite);
  await signIn(other, mail('support'));
  await expect(other.getByTestId('console-hero')).toBeVisible();
  await expect(other.getByRole('link', { name: 'Support inbox' })).toBeVisible();
  await expect(other.getByLabel('Console menu').getByRole('link', { name: 'Email' })).toHaveCount(0);
  await other.goto('/console/email');
  await expect(other.getByTestId('console-denied')).toBeVisible();

  // Two-step sign-in, asked for at the next sign-in.
  await page.getByTestId('console-me').click();
  await page.getByRole('button', { name: 'Set up two-step sign-in' }).click();
  await page.getByTestId('confirm-password').fill(password);
  await page.getByRole('button', { name: 'Continue' }).click();
  const secret = await page.getByLabel('Key for your authenticator app').inputValue();
  await page.getByLabel('6-digit code').fill(code(secret, -1));
  await page.getByRole('button', { name: 'Turn on' }).click();
  await expect(page.getByTestId('console-two-step')).toContainText('On');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await signIn(page, mail('owner'));
  await page.getByLabel('6-digit code').fill(code(secret));
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByTestId('console-hero')).toBeVisible();

  // The owner takes the colleague's access away; the open page is signed out.
  await page.goto('/console/admins');
  await page
    .getByTestId(`console-admin-${mail('support')}`)
    .getByRole('button', { name: 'Disable' })
    .click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Disable' }).click();
  await expect(page.getByTestId(`console-admin-${mail('support')}`)).toContainText('Disabled');
  await other.goto('/console');
  await expect(other).toHaveURL(/\/console\/login/);
});
