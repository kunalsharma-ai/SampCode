/**
 * Kunal's survey tool points (2026-12-16):
 * - Survey settings: optional parts (terminations, quotas, variables…) folded behind a + sign; a logo or
 *   image can be uploaded with the welcome text.
 * - RDG button (only after publishing, in Quotas & data next to the exports): random data that follows the survey logic, downloaded as Excel or CSV.
 * - Analysis only once the survey is published; it opens with a frequencies view and has no Dashboard.
 * - The main dashboard has no survey preview any more.
 */
import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { autoLaunchOnline } from './confirm-helper';

const run = `st${Date.now().toString(36)}`;
const csrf = { 'x-zapx-csrf': '1' };

const shot = async (p: Page, name: string, el?: Locator) => {
  if (!process.env.SHOTS) return;
  await (el ?? p).screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

const definition = {
  schemaVersion: 1,
  title: 'Coffee study',
  welcome: 'Welcome to our coffee study.',
  pages: [
    {
      id: 'P1',
      questions: [
        {
          type: 'single',
          id: 'Q1',
          text: 'Do you drink coffee?',
          options: [
            { code: 1, label: 'Yes' },
            { code: 2, label: 'No' },
          ],
        },
      ],
    },
    {
      id: 'P2',
      questions: [
        {
          type: 'single',
          id: 'Q2',
          text: 'How often?',
          options: [
            { code: 1, label: 'Daily' },
            { code: 2, label: 'Weekly' },
          ],
        },
      ],
    },
  ],
  terminations: [{ id: 'T1', condition: 'Q1 == 2', status: 'terminate' }],
};

// A 1×1 PNG.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

test('more options, welcome image, RDG, analysis after publish and dashboard without preview', async ({ page }) => {
  test.setTimeout(150_000);
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Survey tools ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  const project = await (await page.request.post('/api/projects', { data: { name: `Tools ${run}` }, headers: csrf })).json();
  const survey = await (await page.request.post(`/api/projects/${project.id}/surveys`, { data: { name: 'Coffee' }, headers: csrf })).json();
  expect((await page.request.put(`/api/surveys/${survey.id}/draft`, { data: { definition }, headers: csrf })).ok()).toBe(true);

  // --- Dashboard: no survey preview ---
  await page.goto('/');
  // The command centre is the default dashboard (Kunal 2026-12-31); the AI Copilot card is under Customize.
  await expect(page.getByTestId('command-centre')).toBeVisible();
  await expect(page.getByRole('heading', { name: /Survey preview/ })).toHaveCount(0);
  await expect(page.getByText('Device preview')).toHaveCount(0);

  // --- Survey settings: + options folded away ---
  await page.goto(`/surveys/${survey.id}`);
  await expect(page.getByRole('tab', { name: 'Build' })).toBeVisible();
  // Fieldwork and data tabs only once the survey is live (Kunal, 2026-12-16).
  for (const name of ['Distribution', 'Interviewers', 'Quality & fieldwork', 'Quotas & data', 'Analysis'])
    await expect(page.getByRole('tab', { name })).toHaveCount(0);
  // QA lab stays in draft so the logic can be tested before launch.
  await expect(page.getByRole('tab', { name: 'QA lab' })).toBeVisible();
  await shot(page, 'draft-tabs', page.getByRole('tablist', { name: 'Survey sections' }));
  // Opens on the first question (the question list), not on the survey settings.
  await expect(page.getByRole('heading', { name: /Q1/ }).first()).toBeVisible();
  // No survey link bar while the survey is a draft.
  await expect(page.getByTestId('survey-link-bar')).toHaveCount(0);
  // Nor the pinned fieldwork strip: it appears once the survey has been published.
  await expect(page.getByTestId('fieldwork-strip')).toHaveCount(0);
  await page
    .getByRole('navigation', { name: 'Survey outline' })
    .getByRole('button', { name: /^Survey settings/ })
    .click();
  const more = page.getByTestId('more-options');
  await expect(more).toBeVisible();
  const terminations = page.getByTestId('more-terminations');
  await expect(terminations.getByRole('button', { name: /^Terminations/ })).toHaveAttribute('aria-expanded', 'false');
  await expect(terminations.getByText('1', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '+ Termination' })).toHaveCount(0);
  await shot(page, 'more-options-closed', more);
  await terminations.getByRole('button', { name: /^Terminations/ }).click();
  await expect(page.getByRole('button', { name: '+ Termination' })).toBeVisible();
  await page
    .getByTestId('more-quotas')
    .getByRole('button', { name: /^Quotas/ })
    .click();
  await page.getByRole('button', { name: '+ Quota' }).click();
  await expect(page.getByTestId('more-quotas').getByText('1', { exact: true })).toBeVisible();
  await shot(page, 'more-options-open', more);
  // One option open at a time: Quotas replaced Terminations; pressing Quotas again closes it.
  await expect(page.getByRole('button', { name: '+ Termination' })).toHaveCount(0);
  await page
    .getByTestId('more-quotas')
    .getByRole('button', { name: /^Quotas/ })
    .click();
  await expect(page.getByTestId('more-option-body')).toHaveCount(0);

  // --- Welcome image ---
  const welcome = page.getByTestId('welcome-image');
  await welcome.getByLabel('Upload logo or image (file)').setInputFiles({ name: 'acme-logo.png', mimeType: 'image/png', buffer: PNG });
  await expect(welcome.getByLabel('Describe the image (for screen readers)')).toHaveValue('acme-logo');
  await welcome.getByLabel('Describe the image (for screen readers)').fill('Acme logo');
  await shot(page, 'welcome-image', welcome);
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect
    .poll(async () => (await (await page.request.get(`/api/surveys/${survey.id}/draft`)).json()).version.definition.welcomeImage?.alt)
    .toBe('Acme logo');
  // The separate Preview tab was removed (2026-12-16): Design has the whole-survey preview.
  await page.getByRole('tab', { name: 'Design', exact: true }).click();
  await expect(page.getByTestId('survey-welcome').getByRole('img', { name: 'Acme logo' }).first()).toBeVisible();
  await expect(page.getByTestId('survey-welcome').first()).toContainText('Welcome to our coffee study.');

  // --- RDG is hidden while the survey is a draft that was never published ---
  await expect(page.getByRole('button', { name: 'RDG' })).toHaveCount(0);

  // --- Analysis after publish: opens with frequencies, no Dashboard, crosstab cross-break picker ---
  await autoLaunchOnline(page);
  await page.getByRole('button', { name: 'Publish' }).click();
  await expect(page.getByText(/Published version \d+/)).toBeVisible();
  const dialog = page.getByRole('dialog').filter({ hasText: /published/i });
  if (await dialog.count()) await page.keyboard.press('Escape');
  await page.reload();
  for (const name of ['Distribution', 'Interviewers', 'Quality & fieldwork', 'Quotas & data'])
    await expect(page.getByRole('tab', { name })).toBeVisible();

  // --- RDG appears once the survey is published, in Quotas & data (not the top bar): random data that follows the logic ---
  await expect(page.locator('header.nx-head').getByRole('button', { name: 'RDG' })).toHaveCount(0);
  await page.getByRole('tab', { name: 'Quotas & data' }).click();
  await page.getByRole('button', { name: 'RDG' }).click();
  const rdg = page.getByTestId('rdg-dialog');
  await rdg.getByLabel('Respondents', { exact: true }).fill('40');
  await rdg.getByLabel('File type').selectOption('csv');
  await rdg.getByLabel('Seed (optional)').fill('e2e');
  const [download] = await Promise.all([page.waitForEvent('download'), rdg.getByRole('button', { name: 'Generate and download' }).click()]);
  expect(download.suggestedFilename()).toBe('Coffee_RDG_40.csv');
  const csv = readFileSync(await download.path(), 'utf8')
    .replace(/^\uFEFF/, '')
    .trim()
    .split(/\r\n/);
  const head = csv[0]!.split(',');
  const rows = csv.slice(1).map((l) => Object.fromEntries(l.split(',').map((v, i) => [head[i]!, v])));
  expect(rows).toHaveLength(40);
  expect(rows.filter((r) => r.Q1 === '2').every((r) => r.status === 'terminate' && r.Q2 === '')).toBe(true);
  expect(rows.filter((r) => r.Q1 === '1').every((r) => r.status === 'complete' && r.Q2 !== '')).toBe(true);
  await expect(rdg.getByTestId('rdg-summary')).toContainText('Downloaded 40 rows');
  await shot(page, 'rdg-dialog', rdg);
  await rdg.getByRole('button', { name: 'Close' }).click();

  await page.getByRole('tab', { name: 'Analysis' }).click();
  await expect(page.getByTestId('analysis-results')).toContainText('0 interviews');
  await expect(page.getByRole('radio', { name: 'Dashboard' })).toHaveCount(0);
  await page.getByRole('radio', { name: 'Crosstab' }).click();
  await expect(page.getByLabel('Cross-break by (columns)')).toBeVisible();
  await shot(page, 'analysis-crosstab');
});
