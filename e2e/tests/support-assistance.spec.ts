/**
 * Support Assistance (Kunal 2026-12-30, ADR 0079), through the real UI: a customer searches the FAQ, chats
 * with the SampCode support team (administrators of the operator organization), who answer from the Support
 * inbox, and raises a ticket with an attachment. No mail server is set up in this run, so the ticket is saved
 * and the pop-up says the email was not sent.
 */
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const run = `sup${Date.now().toString(36)}`;
const password = 'e2e-password-123';
const operatorCli = join(__dirname, '../../apps/api/dist/cli/set-operator.js');
const supportEmail = `support@${run}.e2e.test`;
let previous = '';

const shot = async (p: Page, name: string) => {
  if (!process.env.SHOTS) return;
  await p.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true });
};

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

async function signUp(page: Page, label: string, email: string) {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E ${label} ${run}`);
  await page.getByLabel('Your name').fill(`E2E ${label}`);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByLabel('Type it again').fill(password);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();
}

test.afterAll(() => {
  for (const id of previous.split(',').filter(Boolean)) execFileSync('node', [operatorCli, id]);
});

test('FAQ search, chat with the support team, and a support ticket with the 24 to 48 hour pop-up', async ({ page, browser }) => {
  test.setTimeout(180_000);
  // The SampCode support team: an administrator of the organization that runs the installation.
  await signUp(page, 'Sampledge', supportEmail);
  previous = /previous=(.*)/.exec(execFileSync('node', [operatorCli, supportEmail]).toString())?.[1]?.trim() ?? '';

  const customer = await (await browser.newContext()).newPage();
  await signUp(customer, 'Customer', `admin@${run}.e2e.test`);

  // ---- FAQ with search
  await customer.getByRole('link', { name: 'Support Assistance' }).click();
  await expect(customer).toHaveURL(/\/support$/);
  await expect(customer.getByRole('heading', { level: 1, name: /Support Assistance/ })).toBeVisible();
  await expect(customer.getByTestId('support-tab-inbox')).toHaveCount(0);
  await expect(customer.getByTestId('support-faq')).toContainText('How do I create my first survey?');
  await shot(customer, 'support-01-faq');

  await customer.getByLabel('Search the FAQ').fill('vendor link');
  const answer = customer.getByRole('button', { name: 'How do I give a vendor its survey link?' });
  await expect(answer).toBeVisible();
  await answer.click();
  await expect(customer.getByTestId('faq-item').filter({ hasText: 'How do I give a vendor its survey link?' })).toContainText(
    'Add the vendor from your Companies list.',
  );
  await shot(customer, 'support-02-faq-search');
  // Every screen has a guide too (from the "i" help cards).
  await customer.getByLabel('Search the FAQ').fill('security checks');
  await expect(customer.getByRole('button', { name: 'Page: Security checks' })).toBeVisible();
  await customer.getByLabel('Search the FAQ').fill('qwertyzz nothing');
  await expect(customer.getByTestId('support-faq-empty')).toBeVisible();

  // ---- Chat with support
  await customer.getByTestId('support-tab-chat').click();
  await expect(customer).toHaveURL(/tab=chat/);
  await customer.getByLabel('Your message').fill('How do I add a vendor to my survey?');
  await customer.getByRole('button', { name: 'Send' }).click();
  await expect(customer.getByTestId('support-thread')).toContainText('How do I add a vendor to my survey?');
  await expect(customer.getByTestId('support-chat-seen')).toContainText('Sent.');

  // The support team sees the unread chat in the menu and answers from the Support inbox.
  await page.reload();
  // Earlier runs may have left other unread chats, so only the badge itself is checked.
  await expect(page.getByTestId('support-unread-badge')).toBeVisible();
  await page.getByRole('link', { name: /Support Assistance/ }).click();
  await page.getByTestId('support-tab-inbox').click();
  const row = page.getByTestId('inbox-chat-row').filter({ hasText: `E2E Customer ${run}` });
  await expect(row).toContainText('How do I add a vendor to my survey?');
  await row.click();
  await expect(page.getByTestId('inbox-chat').getByTestId('support-thread')).toContainText('How do I add a vendor to my survey?');
  await page.getByLabel('Your message').fill('Open Companies, press + Add company and tick Vendor.');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByTestId('inbox-chat').getByTestId('support-thread')).toContainText('Open Companies, press + Add company');
  await shot(page, 'support-03-inbox-chat');

  // The reply reaches the customer without reloading (polling).
  await expect(customer.getByTestId('support-thread')).toContainText('Open Companies, press + Add company and tick Vendor.', {
    timeout: 20_000,
  });
  await expect(customer.getByTestId('support-chat-seen')).toContainText('Seen by support.');
  await shot(customer, 'support-04-chat');

  // ---- Raise a ticket
  await customer.getByTestId('support-tab-ticket').click();
  await expect(customer.getByTestId('ticket-mail-warning')).toContainText('Your ticket is still saved');
  await expect(customer.locator('#ticket-email')).toHaveValue(`admin@${run}.e2e.test`);
  await customer.getByRole('button', { name: 'Submit ticket' }).click();
  await expect(customer.getByTestId('ticket-error-subject')).toBeVisible();
  await expect(customer.getByTestId('ticket-error-details')).toBeVisible();

  await customer.getByLabel('Subject').fill('Vendor link shows survey not available');
  await customer
    .getByLabel('Full details')
    .fill('After publishing survey 12, the vendor link shows "This survey is not available" to every respondent.');
  await customer.getByLabel('Phone (optional)').fill('+91 98765 43210');
  await customer.getByTestId('ticket-files').setInputFiles([{ name: 'screen.png', mimeType: 'image/png', buffer: PNG }]);
  await expect(customer.getByTestId('ticket-file-list')).toContainText('screen.png');
  await customer.getByTestId('ticket-files').setInputFiles([{ name: 'tool.exe', mimeType: 'application/octet-stream', buffer: PNG }]);
  await expect(customer.getByTestId('ticket-error-attachments')).toContainText('not an accepted type');
  await customer.getByText('High', { exact: true }).click();
  await shot(customer, 'support-05-ticket-form');
  await customer.getByRole('button', { name: 'Submit ticket' }).click();

  const raised = customer.getByTestId('ticket-raised');
  await expect(raised).toContainText(/Ticket SC-\d{4}-\d{6} raised/);
  await expect(raised).toContainText('Our support team will connect with you within 24 to 48 hours with a resolution.');
  await expect(raised.getByTestId('ticket-raised-warning')).toContainText('the email to support@sampledge.com was not sent');
  await shot(customer, 'support-06-ticket-raised');
  const number = /SC-\d{4}-\d{6}/.exec((await raised.textContent()) ?? '')![0];
  await raised.getByRole('button', { name: 'OK' }).click();

  await expect(customer).toHaveURL(/tab=tickets/);
  const mine = customer.getByTestId('my-tickets');
  await expect(mine).toContainText(number);
  await expect(mine).toContainText('High');
  await mine.getByRole('button', { name: `Show details of ${number}` }).click();
  await expect(mine).toContainText('screen.png');
  await expect(mine).toContainText('Email not sent (no mail server)');
  await expect(mine.getByTestId('member-email-state')).toContainText('Confirmation not emailed to member (no mail server)');
  await shot(customer, 'support-07-my-tickets');

  // The support team sees the ticket and moves it on.
  await page
    .getByTestId('support-inbox')
    .getByRole('button', { name: /Tickets/ })
    .click();
  // The inbox loaded before the ticket was raised: refresh instead of waiting for the 15 s poll.
  await page.getByTestId('support-inbox').getByRole('button', { name: 'Refresh' }).click();
  const inbox = page.getByTestId('inbox-tickets');
  await expect(inbox).toContainText(number);
  await inbox.getByLabel(`Status of ${number}`).selectOption('IN_PROGRESS');
  await inbox.getByRole('button', { name: `Show details of ${number}` }).click();
  await expect(inbox).toContainText('+91 98765 43210');
  // A message to the member goes with a status (ADR 0087); without a mail server it is saved but not emailed.
  const message = inbox.getByTestId('message-member');
  await expect(message).toContainText('emailed to');
  await expect(message.getByRole('button', { name: 'Send to member' })).toBeDisabled();
  await message.getByLabel(/Message to the member/).fill('We found the cause and fixed the vendor link.');
  await expect(message.getByLabel(`New status of ${number}`)).toHaveValue('IN_PROGRESS');
  await shot(page, 'support-08-inbox-tickets');
  await message.getByRole('button', { name: 'Send to member' }).click();
  await expect(inbox.getByTestId('member-email-state')).toContainText('Status update not emailed to member');
  await expect(message.getByLabel(/Message to the member/)).toHaveValue('');

  await customer.reload();
  await expect(customer.getByTestId('my-tickets')).toContainText('In progress');
});
