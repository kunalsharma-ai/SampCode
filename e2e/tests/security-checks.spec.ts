/**
 * Security checks (Kunal, 2026-12-30, ADR 0075): organization defaults in Settings › Security checks, a
 * whole-survey choice and a vendor override in the survey's own Security checks tab (after Analysis, Kunal
 * 2026-12-31; no longer in Vendors & redirects). Saved choices
 * persist and win over the defaults. Set SHOTS=<folder> to also save screenshots.
 */
import { expect, test, type Locator } from '@playwright/test';
import { createSurvey } from './survey-helper';
import { ensureLaunchCountry } from './confirm-helper';

const run = `sc${Date.now().toString(36)}`;
const shot = async (part: Locator, name: string) => {
  if (process.env.SHOTS) await part.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};
const definition = {
  schemaVersion: 1,
  title: 'Security checks',
  pages: [{ id: 'P1', questions: [{ id: 'Q1', type: 'open', text: 'Anything to add?' }] }],
};
const choose = (scope: Locator, check: string, value: 'Inherit' | 'On' | 'Off') =>
  scope.getByTestId(`security-${check}`).getByRole('radio', { name: value, exact: true }).click();

test('security checks: defaults, survey and vendor overrides', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Security ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  // Organization defaults: Gate survey and Captcha on (as in Kunal's reference screen).
  await page.goto('/settings/security');
  const org = page.getByTestId('org-security-checks');
  await choose(org, 'gate', 'On');
  await choose(org, 'captcha', 'On');
  await org.getByTestId('org-security-checks-save').click();
  await expect(org.getByRole('status')).toHaveText('Saved');
  await shot(page.getByTestId('org-security'), 'security-settings');
  await page.reload();
  await expect(page.getByTestId('security-gate').getByRole('radio', { name: 'On', exact: true })).toHaveAttribute('aria-checked', 'true');

  // IPinfo is not set up here: TOR detection is greyed out, cannot be turned on, and links to the setup.
  const tor = org.getByTestId('security-tor');
  await expect(tor).toHaveAttribute('data-unavailable', 'true');
  await expect(tor.getByTestId('security-tor-setup-needed')).toHaveText('Setup needed');
  await expect(tor.getByRole('radio', { name: 'On', exact: true })).toBeDisabled();
  await expect(tor.getByRole('link', { name: /Settings > Integrations/ })).toHaveAttribute('href', '/settings/integrations');
  await shot(tor, 'security-tor-setup-needed');

  const headers = { 'x-zapx-csrf': '1' };
  const id = await createSurvey(page, `Secure ${run}`);
  const survey = await (await page.request.get(`/api/surveys/${id}`)).json();
  const r = await page.request.post(`/api/projects/${survey.projectId}/vendors`, { data: { name: 'Alpha', code: 'AL' }, headers });
  expect(r.ok(), await r.text()).toBe(true);
  expect((await page.request.put(`/api/surveys/${id}/draft`, { data: { definition }, headers })).ok()).toBe(true);
  await ensureLaunchCountry(page, id, ['DE']);
  expect((await page.request.post(`/api/surveys/${id}/publish`, { headers })).ok()).toBe(true);

  await page.reload();
  // Its own tab, right after Analysis; Vendors & redirects no longer has the card.
  const tabs = page.getByRole('tablist', { name: 'Survey sections' }).getByRole('tab');
  await expect(page.getByRole('tab', { name: 'Security checks' })).toBeVisible();
  const names = await tabs.allInnerTexts();
  expect(names.map((n) => n.trim()).indexOf('Security checks')).toBe(names.map((n) => n.trim()).indexOf('Analysis') + 1);
  await page.getByRole('tab', { name: 'Vendors & redirects' }).click();
  await expect(page.getByTestId('survey-vendors')).toBeVisible();
  await expect(page.getByTestId('survey-security')).toHaveCount(0);
  await page.getByRole('tab', { name: 'Security checks' }).click();
  await expect(page.getByTestId('breadcrumb')).toContainText('Security checks');
  const box = page.getByTestId('survey-security');
  await expect(box.getByTestId('security-captcha-now')).toHaveText(/On · from organization default/);
  await expect(box.getByTestId('vendor-security-AL-diff')).toHaveText('Same as whole survey');

  // Whole survey: Captcha off for every respondent.
  const surveyChecks = box.getByTestId('survey-security-checks');
  await choose(surveyChecks, 'captcha', 'Off');
  await surveyChecks.getByTestId('survey-security-checks-save').click();
  await expect(surveyChecks.getByRole('status')).toHaveText('Saved');

  // Vendor Alpha overrides it: Captcha back on, Duplicate detection on.
  await box.getByTestId('vendor-security-AL-edit').click();
  const vendorChecks = box.getByTestId('vendor-security-checks');
  await expect(vendorChecks.getByTestId('security-captcha-now')).toHaveText(/Off · from this survey/);
  await choose(vendorChecks, 'captcha', 'On');
  await choose(vendorChecks, 'duplicates', 'On');
  await vendorChecks.getByTestId('vendor-security-checks-save').click();
  await expect(vendorChecks.getByRole('status')).toHaveText('Saved');
  await expect(box.getByTestId('vendor-security-AL-set')).toHaveText('Captcha On · Duplicate detection On');
  await expect(box.getByTestId('vendor-security-AL-diff')).toContainText('Captcha On');
  await shot(box, 'security-vendor-override');
  await shot(page.getByRole('tablist', { name: 'Survey sections' }), 'security-tab-bar');

  // The saved choices persist and apply: Alpha's respondents get the captcha, the open link does not.
  const saved = await (await page.request.get(`/api/surveys/${id}/security`)).json();
  expect(saved.layer).toEqual({ captcha: false });
  expect(saved.vendors[0].layer).toEqual({ captcha: true, duplicates: true });
  const client = { cookies: true, traits: { screen: '1x1x24', tz: 'Europe/Berlin', langs: 'en', platform: 'x' } };
  const start = await page.request.post(`/api/public/s/${id}/start`, { data: { query: { vid: 'AL', uid: 'R1' }, client } });
  expect((await start.json()).state).toBe('captcha');
});
