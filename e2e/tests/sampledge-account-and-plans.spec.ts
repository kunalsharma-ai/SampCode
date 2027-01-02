/**
 * One Sampledge account next to SampCode's own sign-in (ADR 0103), and a price changed in one place that shows on the
 * public website (ADR 0104), through the real UI. The identity server is a small one for tests.
 */
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { MockOidc } from '../../apps/api/test/support/mock-oidc';
import { autoConfirm } from './confirm-helper';

const run = `sl${Date.now().toString(36)}`;
const password = 'e2e-password-123';
const cli = join(__dirname, '../../apps/api/dist/cli/set-console-owner.js');
const mail = (who: string) => `${who}-${run}@test.zapx`;
let idp: MockOidc;
let admin: Page;

/** A browser without a session. The open page would notice, and go to the sign-in page in the middle of the next step. */
async function signedOut(page: Page) {
  await page.goto('about:blank');
  await page.context().clearCookies();
}

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ browser }) => {
  idp = await new MockOidc().start();
  const link = /http\S+/.exec(execFileSync('node', [cli, mail('owner'), 'Olive Owner']).toString())![0];
  admin = await (await browser.newContext()).newPage();
  await admin.goto(link);
  await admin.getByLabel('New password').fill(password);
  await admin.getByLabel('Type it again').fill(password);
  await admin.getByRole('button', { name: 'Save password' }).click();
  await admin.getByRole('link', { name: 'Sign in to the Console' }).click();
  await admin.getByLabel('Email').fill(mail('owner'));
  await admin.getByLabel('Password', { exact: true }).fill(password);
  await admin.getByRole('button', { name: 'Sign in' }).click();
  await expect(admin.getByTestId('console-hero')).toBeVisible();
});

test.afterAll(async () => {
  await admin.goto('/console/client-sign-in');
  const on = admin.getByTestId('oidc-form').getByRole('switch');
  if ((await on.getAttribute('aria-checked')) === 'true') {
    await on.click();
    await admin.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(admin.getByText('Saved. Check')).toBeVisible();
  }
  await idp.stop();
});

test('sign in with the Sampledge account: link once, sign out, and come back from the website', async ({ page }) => {
  await autoConfirm(page);
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Account ${run}`);
  await page.getByLabel('Your name').fill('Ada');
  await page.getByLabel('Email').fill(mail('ada'));
  await page.getByLabel('Password').fill(password);
  await page.getByLabel('Type it again').fill(password);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  await admin.goto('/console/client-sign-in');
  const form = admin.getByTestId('oidc-form');
  await form.getByLabel(/Server address/).fill(idp.issuer);
  await form.getByLabel('Client ID').fill(idp.clientId);
  await form.getByLabel('Client secret').fill(idp.clientSecret);
  const on = form.getByRole('switch');
  if ((await on.getAttribute('aria-checked')) !== 'true') await on.click();
  await form.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(admin.getByText('Saved. Check')).toBeVisible();
  await admin.getByRole('button', { name: 'Check now' }).click();
  await expect(admin.getByTestId('oidc-test').getByText('Worked')).toBeVisible();

  // At SampCode's own address: the first time, the SampCode password links the two.
  await signedOut(page);
  await page.goto('/login');
  idp.nextLogin = { claims: { sub: `ada-${run}`, email: mail('ada'), email_verified: true, name: 'Ada' } };
  await page.getByRole('link', { name: 'Continue with Sampledge account' }).click();
  await expect(page.getByRole('heading', { name: 'Confirm it is you' })).toBeVisible();
  await page.getByLabel('SampCode password').fill(password);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();
  await page.goto('/account');
  await expect(page.getByText('Linked since')).toBeVisible();

  // From the Sampledge website: its button opens this address, and no password is asked for.
  await signedOut(page);
  idp.nextLogin = { claims: { sub: `ada-${run}`, email: mail('ada'), email_verified: true, name: 'Ada' } };
  await page.goto('/api/auth/oidc/start');
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  // The password still works.
  await signedOut(page);
  await page.goto('/login');
  await page.getByLabel('Email').fill(mail('ada'));
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  // Somebody without a SampCode account gets a clear answer and no account.
  await signedOut(page);
  idp.nextLogin = { claims: { sub: `eve-${run}`, email: mail('eve'), email_verified: true, name: 'Eve' } };
  await page.goto('/api/auth/oidc/start');
  await expect(page.getByTestId('no-access')).toContainText('You have no access to SampCode yet');
});

test('a price changed in the Console shows on the public website', async ({ browser }) => {
  test.setTimeout(120_000);
  const visitor = await (await browser.newContext()).newPage();
  const setPrice = async (amount: string, points: string) => {
    await admin.goto('/console/plans');
    await admin.getByTestId('edit-plan-business').click();
    const editor = admin.getByTestId('plan-editor-business');
    await editor.getByLabel(/^Price \(/).fill(amount);
    await editor.getByTestId('plan-points').fill(points);
    await editor.getByTestId('save-plan').click();
    await expect(
      editor.getByText(/^Saved\./).or(
        admin
          .getByTestId('plan-business')
          .getByText(/No price set|\d/)
          .first(),
      ),
    ).toBeVisible();
  };
  await setPrice('149', 'Help within one day\nYour own logo');
  try {
    const card = visitor.getByTestId('sx-plan-business');
    await expect(async () => {
      await visitor.goto('/');
      await expect(card).toContainText('$149', { timeout: 1000 });
    }).toPass({ timeout: 60_000 });
    await expect(card).toContainText('per month');
    await expect(card).toContainText('Help within one day');
    const ld = await visitor.locator('script[type="application/ld+json"]').first().textContent();
    expect(ld).toContain('"price":149');
    await visitor.getByText('Compare every feature').click();
    await expect(visitor.getByRole('region', { name: 'Features of every plan' })).toContainText('Question bank');
  } finally {
    await setPrice('0', '');
  }
});
