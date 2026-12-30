/**
 * Settings > Email (SMTP) (Kunal, 2026-12-30, ADR 0074): an admin switches to their own SMTP server, saves
 * it (the password is never shown again), switches on a notification email and edits its template with a
 * live preview. Set SHOTS=<folder> to also save screenshots.
 */
import { expect, test, type Locator } from '@playwright/test';

const run = `em${Date.now().toString(36)}`;
const shot = async (part: Locator, name: string) => {
  if (process.env.SHOTS) await part.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

test('email settings: own SMTP server, status and an edited notification template', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Email ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  await page.goto('/settings');
  await page.getByTestId('settings-nav').getByRole('link', { name: 'Email (SMTP)' }).click();
  await expect(page).toHaveURL(/\/settings\/email$/);
  await expect(page.getByRole('heading', { level: 1, name: /Email \(SMTP\)/ })).toBeVisible();
  const server = page.getByTestId('email-server');
  await expect(server.getByTestId('email-status')).toBeVisible();
  await shot(page.locator('main'), 'email-settings-start');

  await server.getByLabel('Our own SMTP server').check();
  await server.locator('#smtp-host').fill('smtppro.zoho.in');
  await expect(server.locator('#smtp-port')).toHaveValue('465');
  await server.locator('#smtp-security').selectOption('starttls');
  await expect(server.locator('#smtp-port')).toHaveValue('587');
  await server.locator('#smtp-security').selectOption('ssl');
  await server.locator('#smtp-user').fill('surveys@acme-research.example');
  await server.locator('#smtp-password').fill('e2e-smtp-password-4321');
  await server.getByLabel('From name').fill('Acme Research');
  await server.getByLabel('Reply-to address').fill('support@acme-research.example');
  await server.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(server.getByText('Saved.', { exact: true })).toBeVisible();
  await expect(server.getByTestId('email-status')).toHaveText('Not tested yet');
  // The password is never shown again, only its last four characters.
  await expect(server.locator('#smtp-password')).toHaveValue('');
  await expect(server.locator('#smtp-password')).toHaveAttribute('placeholder', /ends in 4321/);
  await shot(server, 'email-settings-own-server');

  const live = page.getByTestId('email-event-survey_live');
  await live.getByLabel('Survey launched (Live)', { exact: true }).check();
  await live.getByLabel(/Other addresses/).fill('client@acme-client.example');
  await live.getByRole('button', { name: 'Edit template' }).click();
  await live.getByLabel('Survey launched (Live) subject').fill('Now live: {{survey.title}} for {{organization.name}}');
  await expect(live.getByTestId('email-preview')).toContainText('Now live: Customer satisfaction 2027 for Acme Research');
  await shot(live, 'email-settings-event-template');
  await page.getByRole('button', { name: 'Save notification settings' }).click();
  await expect(page.getByTestId('email-events').getByText('Saved.', { exact: true })).toBeVisible();

  // A placeholder the event does not know is refused with the list of the ones it does.
  await live.getByLabel('Survey launched (Live) subject').fill('Live: {{survey.name}}');
  await page.getByRole('button', { name: 'Save notification settings' }).click();
  await expect(page.getByText(/unknown placeholder \{\{survey\.name\}\}/)).toBeVisible();

  await page.reload();
  const again = page.getByTestId('email-event-survey_live');
  await expect(again.getByLabel('Survey launched (Live)', { exact: true })).toBeChecked();
  await expect(again.getByTestId('email-preview')).toContainText('Now live: Customer satisfaction 2027');
  await expect(page.locator('#smtp-host')).toHaveValue('smtppro.zoho.in');
  await expect(page.getByTestId('email-log')).toContainText('No emails yet.');
  await shot(page.locator('main'), 'email-settings-full');
});
