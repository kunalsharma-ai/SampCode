/**
 * Milestone 4 acceptance test, through the real UI: organization AI settings, project redirect
 * defaults, a direct vendor with a country override and callbacks, redirect QA by country, a
 * respondent redirected by the country rule, the redirect log and callback deliveries, and the
 * PROJEXA vendor form.
 */
import { expect, test, type Page } from '@playwright/test';
import { autoLaunchOnline } from './confirm-helper';
import { createSurvey, openVendors } from './survey-helper';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const demo = readFileSync(join(__dirname, '../../docs/examples/demo-screener.json'), 'utf8');
const run = `m4${Date.now().toString(36)}`;
// SHOTS=<folder> also saves screenshots.
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true });
};

test('redirect rules, callbacks, vendor logs and AI settings', async ({ page, context }) => {
  const redirects: string[] = [];
  await context.route(/https:\/\/(panel|panel-de|project)\.test\//, (route) => {
    redirects.push(route.request().url());
    return route.fulfill({ status: 200, contentType: 'text/plain', body: 'vendor stub' });
  });

  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E M4 ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`e2e-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  // --- Organization settings: AI permissions ---
  await page.getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { name: 'Organization settings' })).toBeVisible();
  const ai = page.getByTestId('ai-settings');
  await expect(ai.getByLabel('Allow AI features in this organization')).toBeChecked();
  await ai.getByLabel('AI translation').uncheck();
  await ai.getByLabel('Requests per minute').fill('5');
  await ai.getByRole('button', { name: 'Save AI settings' }).click();
  await expect(ai.getByText('Saved')).toBeVisible();
  await page.reload();
  await expect(page.getByTestId('ai-settings').getByLabel('AI translation')).not.toBeChecked();
  await expect(page.getByTestId('ai-settings').getByLabel('Requests per minute')).toHaveValue('5');
  await expect(page.getByTestId('ai-usage-total')).toContainText('0 calls');

  // --- Companies: a client with details and a vendor with redirect end links (2026-12-16) ---
  await page.getByRole('link', { name: 'Companies' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /Companies/ })).toBeVisible();
  // Issue #134: one list; each company is ticked as client, vendor or both, and shows tags.
  await page.getByRole('button', { name: '+ Add company' }).click();
  let company = page.getByTestId('company-editor');
  await expect(company.getByLabel(/^Client/)).toBeChecked();
  // 2026-12-28: "+ Add company" is hidden while a company is being added or edited.
  await expect(page.getByRole('button', { name: '+ Add company' })).toHaveCount(0);
  await company.getByLabel('Company name').fill('Acme Pharma');
  await company.getByLabel('Contact person').fill('Asha Rao');
  await company.getByLabel('Email').fill('asha@acme.test');
  // Feedback 2026-12-19: every field is checked before saving, with the error under the field.
  await company.getByLabel('Country').selectOption({ label: 'India (+91)' });
  await company.getByLabel('Phone').fill('9878989898989898989');
  await company.getByLabel('Website').fill('not a site');
  await company.getByRole('button', { name: 'Save company' }).click();
  await expect(company.getByText(/Not a valid India \(\+91\) phone number/)).toBeVisible();
  await expect(company.getByText(/Enter a website address/)).toBeVisible();
  await expect(company.getByLabel('Phone')).toHaveAttribute('aria-invalid', 'true');
  await company.getByLabel('Phone').fill('98765 43210');
  await company.getByLabel('Website').fill('www.acme.test');
  // Issue #143: no survey title or footer on the company (each survey sets its own).
  await expect(company.getByLabel('Default survey title')).toHaveCount(0);
  await company.getByRole('button', { name: 'Save company' }).click();
  const list = page.getByTestId('companies-list');
  await expect(list).toContainText('Acme Pharma');
  await expect(list).toContainText('+91 98765 43210');
  await expect(list).toContainText('asha@acme.test');
  await expect(page.getByTestId('company-Acme Pharma').getByTestId('company-kind')).toHaveText('Client');
  await page.getByRole('button', { name: 'Edit Acme Pharma' }).click();
  await expect(page.getByTestId('company-editor')).toBeVisible();
  await expect(page.getByRole('button', { name: '+ Add company' })).toHaveCount(0);
  await page.getByTestId('company-editor').getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: '+ Add company' }).click();
  company = page.getByTestId('company-editor');
  await company.getByLabel(/^Client/).uncheck();
  await company.getByRole('button', { name: 'Save company' }).click();
  await expect(company.getByText('Tick Client, Vendor or both.')).toBeVisible();
  await company.getByLabel(/^Vendor/).check();
  await company.getByLabel('Company name').fill('Panel');
  await company.getByLabel('Contact person').fill('Ravi Kumar');
  await company.getByLabel('Email').fill('ravi@panel.test');
  await company.getByLabel('Country').selectOption({ label: 'India (+91)' });
  await company.getByLabel('Phone').fill('9876543211');
  await company.getByLabel('Complete URL', { exact: true }).fill('panel.test/c');
  await company.getByRole('button', { name: 'Save company' }).click();
  await expect(company.getByText('A vendor needs a vendor ID (used on links as vid=…).')).toBeVisible();
  await expect(company.getByText(/Fix these links .*Complete/)).toBeVisible();
  await company.getByLabel('Vendor ID (on links as vid=…)').fill('PN');
  await company.getByLabel('Complete URL', { exact: true }).fill('https://panel.test/c?u=[UID]');
  // Kunal 2026-12-30: the main end links are required, since surveys take the vendor as registered here.
  await company.getByRole('button', { name: 'Save company' }).click();
  await expect(company.getByText('Enter the end links for: Terminate, Quota full, Security reject.')).toBeVisible();
  await company.getByLabel('Terminate URL', { exact: true }).fill('https://panel.test/t?u=[UID]');
  await company.getByLabel('Quota full URL', { exact: true }).fill('https://panel.test/q?u=[UID]');
  await company.getByLabel('Security reject URL', { exact: true }).fill('https://panel.test/s?u=[UID]');
  await shot(page, 'm4-company-vendor-form');
  await company.getByRole('button', { name: 'Save company' }).click();
  await expect(page.getByTestId('company-Panel').getByTestId('company-kind')).toHaveText('Vendor');
  await page.getByRole('radio', { name: /^Vendors/ }).click();
  await expect(list).not.toContainText('Acme Pharma');
  await page.getByRole('radio', { name: /^All/ }).click();
  await shot(page, 'm4-companies-list');

  // --- Survey for a client from the list (issue #144: no project folder; vendors are in the survey) ---
  await createSurvey(page, 'Panel survey', { client: 'Acme Pharma' });
  await page.getByRole('tab', { name: 'JSON' }).click();
  await page.getByLabel('Survey definition JSON').fill(demo);
  await page.getByRole('button', { name: 'Save JSON' }).click();
  // Save JSON saves, reloads and opens Build (ADR 0090); wait for that before saving again.
  await expect(page.getByTestId('import-done')).toContainText('JSON import complete');
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByText(/Saved draft v1/)).toBeVisible();
  // The German respondent below needs Germany as the survey's market (ADR 0064).
  await autoLaunchOnline(page, 'DE');
  await page.getByRole('button', { name: 'Publish' }).click();
  await expect(page.getByText(/Published version 1/)).toBeVisible();
  const surveyId = page.url().match(/\/surveys\/([^/?#]+)/)![1];

  // Vendors & redirects opens once the survey is published (Kunal, 2026-12-30).
  await openVendors(page);
  await expect(page.getByLabel('Survey client')).toHaveValue(/.+/);

  // Survey default for terminates. The survey's redirect defaults panel shows only on drafts, and drafts have
  // no Vendors & redirects tab (Kunal, 2026-12-30), so it is set through the API; it still fills gaps.
  const project = (await (await page.request.get(`/api/surveys/${surveyId}`)).json()) as { projectId: string };
  const savedDefaults = await page.request.put(`/api/projects/${project.projectId}/redirect-defaults`, {
    data: { urls: { terminate: 'https://project.test/t?u=[UID]&s=[STATUS]' }, words: {}, countries: {} },
    headers: { 'x-zapx-csrf': '1' },
  });
  expect(savedDefaults.ok()).toBe(true);
  await page.goto(`/surveys/${surveyId}?tab=vendors`);
  await expect(page.getByTestId('survey-vendors')).toBeVisible();

  // --- Direct vendor from the company list, with a German override and callbacks ---
  await page.getByLabel('Vendor to add', { exact: true }).selectOption({ label: 'Panel (vid=PN)' });
  // Kunal 2026-12-30: the vendor's registered details are shown (not typed again), and adding it shows its unique link.
  const details = page.getByTestId('vendor-details');
  await expect(details).toContainText('ravi@panel.test');
  await expect(details).toContainText('https://panel.test/s?u=[UID]');
  await expect(page.getByRole('button', { name: '+ Add vendor' })).toHaveCount(0);
  // ADR 0086: the offer per survey country is asked at addition; Add stays off until CPI and completes are in.
  const offer = details.getByTestId('vendor-offer-form');
  await expect(offer.getByLabel('Contact person at Panel')).toHaveValue('Ravi Kumar');
  await expect(details.getByRole('button', { name: '+ Add Panel to this survey' })).toBeDisabled();
  await offer.getByLabel('Target group for Germany').fill('Adults 18+');
  await offer.getByLabel('LOI for Germany').fill('12');
  await offer.getByLabel('IR for Germany').fill('40');
  await offer.getByLabel('CPI for Germany').fill('3.5');
  await offer.getByLabel('Completes for Germany').fill('200');
  await shot(page, 'm4-vendor-details-before-add');
  await details.getByRole('button', { name: '+ Add Panel to this survey' }).click();
  await expect(page.getByTestId('vendor-card-PN')).toContainText('0 / 200 completes');
  await expect(page.getByTestId('vendor-country-PN-DE')).toContainText('Adults 18+');
  const unique = page.getByTestId('vendor-survey-link');
  await expect(unique).toContainText('Unique survey link for Panel');
  await expect(unique.getByLabel('Live link for Panel')).toHaveValue(/\/s\/[^?]+\?vid=PN&uid=$/);
  await shot(page, 'm4-vendor-unique-link');
  // Panel is on the survey now, so it is no longer offered.
  await expect(page.getByLabel('Vendor to add', { exact: true }).locator('option', { hasText: 'Panel (vid=PN)' })).toHaveCount(0);
  // Exact: added after launch, the vendor joins the survey's country (Germany), whose row has "Edit vendor".
  await page.getByRole('button', { name: 'Link settings for Panel' }).click();
  const editor = page.getByTestId('vendor-editor');
  // Name, vendor ID and end links come from the Companies page.
  await expect(editor.getByLabel('Vendor ID on links (vid)')).toHaveValue('PN');
  await expect(editor.getByLabel('Complete URL', { exact: true })).toHaveValue('https://panel.test/c?u=[UID]');
  await editor.getByLabel('New country code (vendor)').fill('de');
  await editor.getByRole('button', { name: 'Add country' }).click();
  await editor.getByLabel('DE Complete URL').fill('https://panel-de.test/c?u=[UID]');
  await editor.getByLabel('Callback URL (GET, same placeholders)').fill('https://panel.test/postback?uid=[UID]&s=[STATUS]');
  await editor.getByTestId('callback-settings').getByLabel('Complete', { exact: true }).check();
  await editor.getByRole('button', { name: 'Save vendor' }).click();
  await expect(page.getByTestId('vendor-editor')).toHaveCount(0);
  // First: the vendor list. Added after launch, the vendor also joins the survey's country, which lists it too.
  await expect(page.getByRole('cell', { name: /Panel vid=PN/ }).first()).toBeVisible();

  // Redirect QA by country shows which rule wins. Exact: the survey's country (Germany) lists the vendor too.
  await page.getByRole('button', { name: 'Link settings for Panel' }).click();
  await editor.getByLabel('Preview country').fill('DE');
  await editor.getByRole('button', { name: 'Preview every status for UID TEST123' }).click();
  const preview = editor.getByTestId('redirect-preview');
  await expect(preview.getByRole('row', { name: /^Complete/ })).toContainText(
    'https://panel-de.test/c?u=TEST123  (static, vendor + country)',
  );
  // The vendor's registered Terminate link wins over the survey default (complete registration, 2026-12-30).
  await expect(preview.getByRole('row', { name: /^Terminate/ })).toContainText('https://panel.test/t?u=TEST123  (static, vendor)');

  await editor.getByRole('button', { name: 'Close' }).click();

  // --- A German respondent completes and goes to the German URL ---

  const r = await context.newPage();
  await r.goto(`http://localhost:5173/s/${surveyId}?vid=PN&uid=E2E-DE&cc=DE`);
  await r.getByRole('spinbutton', { name: 'How old are you?' }).fill('40');
  await r.getByLabel('Woman', { exact: true }).check();
  await r.getByRole('button', { name: 'Next' }).click();
  await r.getByLabel('None of these', { exact: true }).check();
  await r.getByRole('button', { name: 'Next' }).click();
  await r.getByRole('textbox').fill('ok');
  await r.getByRole('button', { name: 'Next' }).click();
  await expect.poll(() => redirects.find((u) => u.includes('E2E-DE'))).toBe('https://panel-de.test/c?u=E2E-DE');

  // --- Vendor logs: the redirect, and the queued callback ---
  await page.goto(`/surveys/${surveyId}?tab=vendors`);
  // Exact: the survey's country (Germany) lists the vendor too, with an "Edit vendor" button.
  await page.getByRole('button', { name: 'Link settings for Panel' }).click();
  const logs = page.getByTestId('vendor-logs');
  await expect(logs.getByRole('row', { name: /complete/ }).first()).toContainText('https://panel.test/postback?uid=E2E-DE&s=complete');
  await logs.getByRole('tab', { name: 'Redirect log' }).click();
  await expect(logs.getByRole('row', { name: /E2E-DE/ })).toContainText('vendor + country');
  await expect(logs.getByRole('row', { name: /E2E-DE/ })).toContainText('https://panel-de.test/c?u=E2E-DE');

  // --- PROJEXA vendor form ---
  await page.getByTestId('vendor-editor').getByRole('button', { name: 'Close' }).click();
  await page.getByLabel('Vendor to add', { exact: true }).selectOption('preset:samptrek');
  await page.getByRole('button', { name: '+ Add vendor' }).click();
  const px = page.getByTestId('projexa-settings');
  await expect(px).toContainText('has not been tested against a running SampTrek yet');
  await page.getByRole('button', { name: 'Save vendor' }).click();
  await expect(page.getByTestId('vendor-editor').getByRole('alert')).toContainText('SampTrek needs its base URL');
  await px.getByLabel('SampTrek base URL').fill('https://projexa.example.com');
  await px.getByLabel(/SampTrek client secret/).fill('a-client-secret-from-projexa');
  await page.getByRole('button', { name: 'Save vendor' }).click();
  // Added after launch, it also joined the survey's country (Germany), so it shows twice.
  await expect(page.getByTestId('country-DE').getByRole('cell', { name: /SampTrek vid=PX/ })).toBeVisible();
  await page.getByRole('button', { name: 'Link settings for SampTrek' }).click();
  await expect(page.getByTestId('projexa-settings').getByText('(saved; leave empty to keep)')).toBeVisible();
  await expect(page.getByTestId('projexa-settings').getByLabel(/SampTrek client secret/)).toHaveValue('');
});
