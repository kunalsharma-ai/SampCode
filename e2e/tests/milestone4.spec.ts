/**
 * Milestone 4 acceptance test, through the real UI: organization AI settings, project redirect
 * defaults, a direct vendor with a country override and callbacks, redirect QA by country, a
 * respondent redirected by the country rule, the redirect log and callback deliveries, and the
 * PROJEXA vendor form.
 */
import { expect, test, type Page } from '@playwright/test';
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
  await expect(page.getByRole('heading', { name: 'Projects' })).toBeVisible();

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
  // Issue #135: the client's default survey title and footer.
  await company.getByLabel('Default survey title').fill('Acme customer panel');
  await company.getByLabel('Default survey footer').fill('Your answers are confidential.');
  await company.getByRole('button', { name: 'Save company' }).click();
  const list = page.getByTestId('companies-list');
  await expect(list).toContainText('Acme Pharma');
  await expect(list).toContainText('+91 98765 43210');
  await expect(list).toContainText('asha@acme.test');
  await expect(page.getByTestId('company-Acme Pharma').getByTestId('company-kind')).toHaveText('Client');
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
  await shot(page, 'm4-company-vendor-form');
  await company.getByRole('button', { name: 'Save company' }).click();
  await expect(page.getByTestId('company-Panel').getByTestId('company-kind')).toHaveText('Vendor');
  await page.getByRole('radio', { name: /^Vendors/ }).click();
  await expect(list).not.toContainText('Acme Pharma');
  await page.getByRole('radio', { name: /^All/ }).click();
  await shot(page, 'm4-companies-list');

  // --- Project (client picked from the list), survey ---
  // Issue #141: All surveys has no New project form any more; the dashboard keeps one.
  await page.getByRole('link', { name: 'Dashboard' }).first().click();
  // Wait for the dashboard: "Name" also matches the settings page's "Member name" field.
  await expect(page.getByRole('heading', { name: 'New project' })).toBeVisible();
  await page.getByLabel('Name').fill('Global panel');
  await page.getByTestId('new-project-client').selectOption({ label: 'Acme Pharma' });
  await page.getByRole('button', { name: 'Create project' }).click();
  // "Project created" acknowledgement, then the project's setup page.
  await page.getByTestId('project-created-dialog').getByRole('button', { name: 'Set up project now' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Global panel' })).toBeVisible();
  await expect(page.getByLabel('Project client')).toHaveValue(/.+/);

  // Project default for terminates
  const defaults = page.getByTestId('project-redirect-defaults');
  // A project without default links opens the editor straight away.
  await expect(defaults.getByRole('button', { name: 'Hide' })).toBeVisible();
  await defaults.getByLabel('Terminate URL', { exact: true }).fill('https://project.test/t?u=[UID]&s=[STATUS]');
  await defaults.getByRole('button', { name: 'Save defaults' }).click();
  await expect(defaults.getByText('Saved')).toBeVisible();

  // --- Direct vendor from the company list, with a German override and callbacks ---
  await page.getByLabel('Vendor to add').selectOption({ label: 'Panel (vid=PN)' });
  await page.getByRole('button', { name: '+ Add vendor' }).click();
  const editor = page.getByTestId('vendor-editor');
  // Name, vendor ID and end links come from the Companies page.
  await expect(editor.getByLabel('Vendor ID on links (vid)')).toHaveValue('PN');
  await expect(editor.getByLabel('Complete URL', { exact: true })).toHaveValue('https://panel.test/c?u=[UID]');
  await editor.getByLabel('Name').fill('Panel');
  await editor.getByLabel('Vendor ID on links (vid)').fill('PN');
  await editor.getByLabel('Complete URL', { exact: true }).fill('https://panel.test/c?u=[UID]');
  await editor.getByLabel('New country code (vendor)').fill('de');
  await editor.getByRole('button', { name: 'Add country' }).click();
  await editor.getByLabel('DE Complete URL').fill('https://panel-de.test/c?u=[UID]');
  await editor.getByLabel('Callback URL (GET, same placeholders)').fill('https://panel.test/postback?uid=[UID]&s=[STATUS]');
  await editor.getByTestId('callback-settings').getByLabel('Complete', { exact: true }).check();
  await editor.getByRole('button', { name: 'Save vendor' }).click();
  await expect(page.getByTestId('vendor-editor')).toHaveCount(0);
  await expect(page.getByRole('cell', { name: /Panel vid=PN/ })).toBeVisible();

  // Redirect QA by country shows which rule wins
  await page
    .getByRole('row', { name: /Panel vid=PN/ })
    .getByRole('button', { name: 'Edit' })
    .click();
  await editor.getByLabel('Preview country').fill('DE');
  await editor.getByRole('button', { name: 'Preview every status for UID TEST123' }).click();
  const preview = editor.getByTestId('redirect-preview');
  await expect(preview.getByRole('row', { name: /^Complete/ })).toContainText(
    'https://panel-de.test/c?u=TEST123  (static, vendor + country)',
  );
  await expect(preview.getByRole('row', { name: /^Terminate/ })).toContainText(
    'https://project.test/t?u=TEST123&s=terminate  (static, project)',
  );

  // --- A German respondent completes and goes to the German URL ---
  await editor.getByRole('button', { name: 'Close' }).click();
  await page.getByPlaceholder('New survey name').fill('Panel survey');
  await page.getByRole('button', { name: 'Create survey' }).click();
  await page.getByRole('tab', { name: 'JSON' }).click();
  await page.getByLabel('Survey definition JSON').fill(demo);
  await page.getByRole('button', { name: 'Apply JSON' }).click();
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByText(/Saved draft v1/)).toBeVisible();
  await page.getByRole('button', { name: 'Publish' }).click();
  await expect(page.getByText(/Published version 1/)).toBeVisible();
  const surveyId = page.url().match(/\/surveys\/([^/?#]+)/)![1];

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
  await page.goto('/');
  // The project name opens its survey; the folder icon next to it opens the project page (2026-12-16).
  await page.getByRole('link', { name: 'Project page of Global panel' }).click();
  await page
    .getByRole('row', { name: /Panel vid=PN/ })
    .getByRole('button', { name: 'Edit' })
    .click();
  const logs = page.getByTestId('vendor-logs');
  await expect(logs.getByRole('row', { name: /complete/ }).first()).toContainText('https://panel.test/postback?uid=E2E-DE&s=complete');
  await logs.getByRole('tab', { name: 'Redirect log' }).click();
  await expect(logs.getByRole('row', { name: /E2E-DE/ })).toContainText('vendor + country');
  await expect(logs.getByRole('row', { name: /E2E-DE/ })).toContainText('https://panel-de.test/c?u=E2E-DE');

  // --- PROJEXA vendor form ---
  await page.getByRole('button', { name: 'Close' }).click();
  await page.getByLabel('Vendor to add').selectOption('preset:samptrek');
  await page.getByRole('button', { name: '+ Add vendor' }).click();
  const px = page.getByTestId('projexa-settings');
  await expect(px).toContainText('has not been tested against a running SampTrek yet');
  await page.getByRole('button', { name: 'Save vendor' }).click();
  await expect(page.getByTestId('vendor-editor').getByRole('alert')).toContainText('SampTrek needs its base URL');
  await px.getByLabel('SampTrek base URL').fill('https://projexa.example.com');
  await px.getByLabel(/SampTrek client secret/).fill('a-client-secret-from-projexa');
  await page.getByRole('button', { name: 'Save vendor' }).click();
  await expect(page.getByRole('cell', { name: /SampTrek vid=PX/ })).toBeVisible();
  await page
    .getByRole('row', { name: /SampTrek vid=PX/ })
    .getByRole('button', { name: 'Edit' })
    .click();
  await expect(page.getByTestId('projexa-settings').getByText('(saved; leave empty to keep)')).toBeVisible();
  await expect(page.getByTestId('projexa-settings').getByLabel(/SampTrek client secret/)).toHaveValue('');
});
