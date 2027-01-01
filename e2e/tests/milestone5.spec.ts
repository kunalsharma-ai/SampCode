/**
 * Milestone 5 acceptance test, through the real UI: an administrator adds an interviewer, sets
 * quality rules in the studio and publishes; a speeding respondent lands in the review queue and
 * is rejected; the interviewer runs an interview offline in the CAPI app and it syncs when the
 * connection returns; the fieldwork dashboard shows both.
 */
import { expect, test } from '@playwright/test';
import { createSurvey, openVendors } from './survey-helper';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { autoConfirm, publishForFieldworkTabs, autoLaunchOnline } from './confirm-helper';

const demo = readFileSync(join(__dirname, '../../docs/examples/demo-screener.json'), 'utf8');
const run = `m5${Date.now().toString(36)}`;
const interviewerEmail = `field-${run}@test.zapx`;

test('quality review, fieldwork and an offline CAPI interview', async ({ page, browser }) => {
  await autoConfirm(page);

  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E M5 ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`e2e-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  // --- Team: add a field interviewer ---
  await page.getByRole('link', { name: 'Settings' }).click();
  // Issue #145: team members are on Settings > Users & permissions.
  await page.goto('/settings/users');
  const team = page.getByTestId('team');
  // ADR 0084: interviewers are added in "Add a viewer or interviewer" (no permissions grid).
  const guest = team.getByTestId('add-viewer-interviewer');
  await guest.getByLabel('Viewer or interviewer').selectOption('INTERVIEWER');
  await guest.getByLabel('Name', { exact: true }).fill('Ana Field');
  await guest.getByLabel('Interviewer email (they sign in with it)').fill(interviewerEmail);
  await guest.getByLabel('Password', { exact: true }).fill('field-password-1');
  await expect(guest.getByTestId('permission-grid')).toHaveCount(0);
  await guest.getByRole('button', { name: 'Add interviewer' }).click();
  await expect(team.getByRole('row', { name: /Ana Field/ })).toContainText('interviewer');

  // --- Survey, vendor and quality rules set in the studio (issue #144: no project folder) ---
  // Vendors are added from the organization's company list (Companies page).
  const made = await page.request.post('/api/companies', {
    data: {
      kind: 'VENDOR',
      name: 'Panel',
      code: 'PN',
      contactName: 'Ravi Kumar',
      email: 'ravi@panel.test',
      country: 'India',
      phone: '9876543211',
      staticUrls: {
        complete: 'https://panel.test/c?u=[UID]',
        terminate: 'https://panel.test/t?u=[UID]',
        quota_full: 'https://panel.test/q?u=[UID]',
        security_reject: 'https://panel.test/s?u=[UID]',
      },
    },
    headers: { 'x-zapx-csrf': '1' },
  });
  expect(made.ok(), await made.text()).toBe(true);
  await createSurvey(page, 'Field survey');

  await page.getByRole('tab', { name: 'JSON' }).click();
  await page.getByLabel('Survey definition JSON').fill(demo);
  await page.getByRole('button', { name: 'Save JSON' }).click();
  await publishForFieldworkTabs(page);
  // Vendors & redirects opens once the survey is published (Kunal, 2026-12-30).
  await openVendors(page);
  await page.getByLabel('Vendor to add', { exact: true }).selectOption({ label: 'Panel (vid=PN)' });
  // Its registered details are shown, then it is added as registered (2026-12-30).
  await expect(page.getByTestId('vendor-details')).toContainText('ravi@panel.test');
  // The offer is asked at addition (ADR 0086): CPI and completes per survey country.
  const offer = page.getByTestId('vendor-offer-form');
  await offer.locator('input[aria-label^="CPI for"]').first().fill('2');
  await offer.locator('input[aria-label^="Completes for"]').first().fill('50');
  await page.getByRole('button', { name: '+ Add Panel to this survey' }).click();
  // Added after launch, the vendor also joins the survey's country.
  await expect(page.getByTestId('vendor-card-PN')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Vendors in .*: .*Panel/ })).toBeVisible();
  await page.getByRole('tab', { name: 'Quality & fieldwork' }).click();
  const settings = page.getByTestId('quality-settings');
  await settings.getByLabel('Minimum length (seconds)').fill('30');
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByText(/Saved draft v\d+/)).toBeVisible();
  await autoLaunchOnline(page);
  await page.getByRole('button', { name: 'Publish' }).click();
  await expect(page.getByText(/Published version \d+/)).toBeVisible();
  const surveyId = page.url().match(/\/surveys\/([^/?#]+)/)![1];

  // --- A speeding respondent with a gibberish answer ---
  const r = await page.context().newPage();
  await r.goto(`http://localhost:5173/s/${surveyId}?vid=PN&uid=E2E-FAST`);
  await r.getByRole('spinbutton', { name: 'How old are you?' }).fill('40');
  await r.getByLabel('Woman', { exact: true }).check();
  await r.getByRole('button', { name: 'Next' }).click();
  await r.getByLabel('None of these', { exact: true }).check();
  await r.getByRole('button', { name: 'Next' }).click();
  await r.getByRole('textbox').fill('sdfghjkl');
  await r.getByRole('button', { name: 'Next' }).click();
  await expect(r.getByText('Thank you, your answers have been recorded.')).toBeVisible();
  await r.close();

  // --- Review queue: the complete waits for a person, who rejects it ---
  await page.reload();
  await page.getByRole('tab', { name: 'Quality & fieldwork' }).click();
  const queue = page.getByTestId('review-queue');
  const item = queue.getByTestId('review-item').filter({ hasText: 'E2E-FAST' });
  await expect(item).toContainText('the minimum is 30 s');
  await expect(item).toContainText('COMMENTS: looks like gibberish.');
  await expect(item).toContainText('“sdfghjkl”');
  await expect(item.locator('.score')).toHaveText('20');
  await expect(page.getByTestId('fieldwork').getByRole('group', { name: 'Awaiting review' })).toContainText('1');
  // The same key numbers are pinned under the top bar on every tab once published (Kunal, 2026-12-28).
  const strip = page.getByTestId('fieldwork-strip');
  const stripStat = (label: string) => strip.locator('.sc-fwstrip-stat', { hasText: label }).locator('dd');
  await expect(stripStat('Awaiting review')).toHaveText('1');
  await expect(stripStat('Completes')).toHaveText('1');
  await page.getByRole('tab', { name: 'Share & manage' }).click();
  await expect(stripStat('Starts')).toHaveText('1');
  // Details opens the full Fieldwork card right below the strip; a second press hides it again (Kunal, 2026-12-30).
  const details = strip.getByTestId('fieldwork-strip-open');
  await expect(details).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByTestId('fieldwork')).toHaveCount(0);
  await details.click();
  await expect(details).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByTestId('fieldwork').getByRole('group', { name: 'Awaiting review' })).toContainText('1');
  await details.click();
  await expect(details).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByTestId('fieldwork')).toHaveCount(0);
  await page.getByRole('tab', { name: 'Quality & fieldwork' }).click();
  await item.getByLabel('Select E2E-FAST').check();
  await queue.getByLabel('Review note').fill('Speeder, keyboard mashing');
  await queue.getByRole('button', { name: 'Reject selected' }).click();
  await expect(queue.getByText('Rejected 1')).toBeVisible();
  await strip.getByRole('button', { name: 'Refresh fieldwork numbers' }).click();
  await expect(stripStat('Awaiting review')).toHaveText('0');
  await queue.getByRole('tab', { name: /Rejected/ }).click();
  await expect(queue.getByTestId('review-item').filter({ hasText: 'E2E-FAST' })).toContainText('Note: Speeder, keyboard mashing');

  // --- Assign the interviewer ---
  await page.getByRole('tab', { name: 'Interviewers' }).click();
  const capi = page.getByTestId('capi-assignments');
  await capi.getByLabel('Interviewer to assign').selectOption({ label: `Ana Field (${interviewerEmail})` });
  await capi.getByLabel('Target completes').fill('10');
  await capi.getByRole('button', { name: 'Assign' }).click();
  await expect(capi.getByRole('row', { name: /Ana Field/ })).toContainText('10');

  // --- The interviewer works offline in the CAPI app ---
  const field = await browser.newContext();
  const app = await field.newPage();
  app.on('dialog', (d) => void d.accept());
  await autoConfirm(app);
  await app.goto('http://localhost:5174/');
  await app.getByLabel('Email').fill(interviewerEmail);
  await app.getByLabel('Password').fill('field-password-1');
  await app.getByRole('button', { name: 'Sign in' }).click();
  const card = app.getByTestId('capi-survey').filter({ hasText: 'Field survey' });
  await expect(card).toContainText('0 completes synced of 10');

  await field.setOffline(true);
  await expect(app.getByTestId('connection')).toHaveText('Offline');
  await card.getByRole('button', { name: 'Start interview' }).click();
  await app.getByRole('spinbutton', { name: 'How old are you?' }).fill('52');
  await app.getByLabel('Man', { exact: true }).check();
  await app.getByRole('button', { name: 'Next' }).click();
  await app.getByLabel('None of these', { exact: true }).check();
  await app.getByRole('button', { name: 'Next' }).click();
  await app.getByRole('textbox').fill('Interviewed at the market, very engaged.');
  await app.getByRole('button', { name: 'Next' }).click();
  await expect(app.getByTestId('capi-finished')).toContainText('Result on this device: complete');
  await app.getByRole('button', { name: 'Back to interviews' }).click();
  await expect(app.getByTestId('waiting-count')).toHaveText('1');
  await expect(app.getByTestId('local-interviews')).toContainText('waiting · complete');

  // Back online: the app syncs by itself and the server confirms the outcome.
  await field.setOffline(false);
  await expect(app.getByTestId('local-interviews')).toContainText('synced · complete');
  await expect(app.getByTestId('waiting-count')).toHaveText('0');
  await expect(card).toContainText('1 complete synced of 10');
  await field.close();

  // --- Fieldwork shows the online and CAPI sources ---
  await page.getByRole('tab', { name: 'Quality & fieldwork' }).click();
  const fw = page.getByTestId('fieldwork');
  await fw.getByRole('button', { name: 'Refresh' }).click();
  await expect(fw.getByRole('group', { name: 'Starts' })).toContainText('1 online · 1 CAPI');
  await expect(fw.getByRole('row', { name: /CAPI · Ana Field/ })).toBeVisible();
  await expect(fw.getByRole('row', { name: /^PN/ })).toBeVisible();
});
