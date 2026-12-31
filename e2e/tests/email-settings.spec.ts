/**
 * Settings > Email (SMTP) (Kunal, 2026-12-30, ADR 0074): an admin switches to their own SMTP server, saves
 * it (the password is never shown again), switches on a notification email and edits its template with a
 * live preview. Wrong settings are named right under the button that was pressed (2026-12-30: Kunal saw no
 * warning), and a saved own server is tested at once. Set SHOTS=<folder> to also save screenshots.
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
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  await page.goto('/settings');
  await page.getByTestId('settings-nav').getByRole('link', { name: 'Email (SMTP)' }).click();
  await expect(page).toHaveURL(/\/settings\/email$/);
  await expect(page.getByRole('heading', { level: 1, name: /Email \(SMTP\)/ })).toBeVisible();
  const server = page.getByTestId('email-server');
  await expect(server.getByTestId('email-status')).toBeVisible();
  // Every mail account is listed in one place, wherever it is set up (own server here, shared ones in Integrations).
  const accounts = page.getByTestId('email-accounts');
  await expect(accounts.getByTestId('mail-account-own')).toContainText('Not set up');
  await expect(accounts.getByTestId('mail-account-shared_smtp')).toContainText('Set up in Integrations');
  await expect(accounts.getByTestId('mail-account-sendgrid')).toBeVisible();
  await shot(page.locator('main'), 'email-settings-start');

  await server.getByLabel('Our own SMTP server').check();
  // Missing fields are named under the Save button before anything is sent.
  await server.locator('#smtp-host').fill('https://smtppro.zoho.in:465');
  await server.getByRole('button', { name: 'Save', exact: true }).click();
  const note = server.getByTestId('email-test-result');
  await expect(note).toContainText('Not saved. Fix these and try again:');
  await expect(note).toContainText('is not a server name');
  await expect(note).toContainText('Password: enter the SMTP password.');
  await shot(server, 'email-settings-not-saved');
  // A .example name never resolves, so the automatic connection test fails the same way everywhere, offline.
  await server.locator('#smtp-host').fill('smtp.acme-research.example');
  await expect(server.locator('#smtp-port')).toHaveValue('465');
  await server.locator('#smtp-security').selectOption('starttls');
  await expect(server.locator('#smtp-port')).toHaveValue('587');
  await server.locator('#smtp-security').selectOption('ssl');
  await server.locator('#smtp-user').fill('surveys@acme-research.example');
  await server.locator('#smtp-password').fill('e2e-smtp-password-4321');
  await server.getByLabel('From name').fill('Acme Research');
  await server.getByLabel('Reply-to address').fill('support@acme-research.example');
  await server.getByRole('button', { name: 'Save', exact: true }).click();
  // Saved, then tested at once: the failure is shown next to the button and in the status.
  await expect(note).toContainText('Saved, but the mail server does not work with these settings');
  await expect(note).toContainText('Could not find the SMTP server smtp.acme-research.example');
  await expect(server.getByTestId('email-status')).toHaveText('Not working');
  await expect(accounts.getByTestId('mail-account-own')).toContainText('In use');
  await expect(accounts.getByTestId('mail-account-own')).toContainText('Not working');
  await expect(accounts.getByTestId('mail-account-own')).toContainText('smtp.acme-research.example:465');
  await expect(accounts.getByTestId('mail-account-own')).toContainText('saved, ends in 4321');
  await shot(accounts, 'email-settings-all-accounts');
  // The password is never shown again, only its last four characters.
  await expect(server.locator('#smtp-password')).toHaveValue('');
  await expect(server.locator('#smtp-password')).toHaveAttribute('placeholder', /ends in 4321/);
  await shot(server, 'email-settings-own-server');

  const live = page.getByTestId('email-event-survey_live');
  await live.getByLabel('Survey launched (Live)', { exact: true }).check();
  await live.getByLabel(/Other addresses/).fill('client@acme-client');
  await page.getByRole('button', { name: 'Save notification settings' }).click();
  const eventsNote = page.getByTestId('email-events-result');
  await expect(eventsNote).toContainText('"client@acme-client" is not an email address');
  await live.getByLabel(/Other addresses/).fill('client@acme-client.example');
  await live.getByRole('button', { name: 'Edit template' }).click();
  await live.getByLabel('Survey launched (Live) subject').fill('Now live: {{survey.title}} for {{organization.name}}');
  await expect(live.getByTestId('email-preview')).toContainText('Now live: Customer satisfaction 2027 for Acme Research');
  await shot(live, 'email-settings-event-template');
  await page.getByRole('button', { name: 'Save notification settings' }).click();
  // Saved, with a warning that nothing can be sent while the server does not work.
  await expect(eventsNote).toContainText('Saved, but no email can be sent yet');

  // A placeholder the event does not know is refused with the list of the ones it does.
  await live.getByLabel('Survey launched (Live) subject').fill('Live: {{survey.name}}');
  await page.getByRole('button', { name: 'Save notification settings' }).click();
  await expect(eventsNote).toContainText(/Not saved.*unknown placeholder \{\{survey\.name\}\}/);

  await page.reload();
  const again = page.getByTestId('email-event-survey_live');
  await expect(again.getByLabel('Survey launched (Live)', { exact: true })).toBeChecked();
  await expect(again.getByTestId('email-preview')).toContainText('Now live: Customer satisfaction 2027');
  await expect(page.locator('#smtp-host')).toHaveValue('smtp.acme-research.example');
  await expect(page.getByTestId('email-log')).toContainText('No emails yet.');
  await shot(page.locator('main'), 'email-settings-full');
});
