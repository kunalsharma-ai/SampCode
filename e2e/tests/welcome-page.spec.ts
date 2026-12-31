/**
 * Welcome page (Kunal, 2026-12-25, ADR 0058): Survey settings has one place for the survey introduction
 * and instructions; respondents see them on a page of their own before the first question and press
 * Start. Checked in the studio preview, on the test link and on the live link.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { ensureLaunchCountry } from './confirm-helper';

const run = `wp${Date.now().toString(36)}`;
const csrf = { 'x-zapx-csrf': '1' };

const shot = async (p: Page, name: string, el?: Locator) => {
  if (!process.env.SHOTS) return;
  await p.waitForTimeout(800); // let the card's fade-in finish
  await (el ?? p).screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

const definition = {
  schemaVersion: 1,
  title: 'Coffee study',
  welcome: 'Thank you for joining our coffee study.',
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
    { id: 'P2', questions: [{ type: 'open', id: 'Q2', text: 'What do you like about it?' }] },
  ],
};

test('welcome page with instructions and a Start button before the first question', async ({ page, browser }) => {
  test.setTimeout(150_000);
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Welcome page ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  const project = await (await page.request.post('/api/projects', { data: { name: `Welcome ${run}` }, headers: csrf })).json();
  const survey = await (await page.request.post(`/api/projects/${project.id}/surveys`, { data: { name: 'Coffee' }, headers: csrf })).json();
  expect((await page.request.put(`/api/surveys/${survey.id}/draft`, { data: { definition }, headers: csrf })).ok()).toBe(true);

  // --- Studio: Survey settings > Welcome page ---
  await page.goto(`/surveys/${survey.id}`);
  await page
    .getByRole('navigation', { name: 'Survey outline' })
    .getByRole('button', { name: /^Survey settings/ })
    .click();
  const section = page.getByTestId('welcome-page-section');
  await expect(section.getByLabel('Instructions (one per line)')).toHaveCount(0);
  await section.getByLabel('Show a welcome page with instructions before the first question').check();
  await section.getByLabel('Welcome page heading').fill('Before you begin');
  await section
    .getByLabel('Instructions (one per line)')
    .fill('- The survey takes about 5 minutes.\n- There are no right or wrong answers.\n- Please answer honestly.');
  await section.getByLabel('Start button text').fill("Let's start");
  await shot(page, 'welcome-page-settings', section);
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect
    .poll(async () => (await (await page.request.get(`/api/surveys/${survey.id}/draft`)).json()).version.definition.intro?.startLabel)
    .toBe("Let's start");

  // --- Studio preview (Design tab) ---
  await page.getByRole('tab', { name: 'Design', exact: true }).click();
  const preview = page.getByTestId('survey-intro').first();
  await expect(preview.getByRole('heading', { name: 'Before you begin' })).toBeVisible();
  await expect(preview).toContainText('Thank you for joining our coffee study.');
  await expect(preview.getByRole('listitem')).toHaveText([
    'The survey takes about 5 minutes.',
    'There are no right or wrong answers.',
    'Please answer honestly.',
  ]);
  await preview.getByRole('button', { name: "Let's start" }).click();
  await expect(page.getByText('Do you drink coffee?').first()).toBeVisible();

  // --- Test link (draft) ---
  const links = await (await page.request.get(`/api/surveys/${survey.id}/links`)).json();
  const tester = await page.context().newPage();
  await tester.goto(links.testUrl);
  await expect(tester.getByTestId('survey-intro').getByRole('heading', { name: 'Before you begin' })).toBeVisible();
  await expect(tester.getByText('Do you drink coffee?')).toHaveCount(0);
  await tester.getByRole('button', { name: "Let's start" }).click();
  await expect(tester.getByText('Do you drink coffee?')).toBeVisible();
  await tester.close();

  // --- Live link ---
  await ensureLaunchCountry(page, survey.id);
  expect((await page.request.post(`/api/surveys/${survey.id}/publish`, { headers: csrf })).ok()).toBe(true);
  const ctx = await browser.newContext({ baseURL: 'http://localhost:5173' });
  const r = await ctx.newPage();
  await r.goto(`/s/${survey.id}?uid=WP-1`);
  const intro = r.getByTestId('survey-intro');
  await expect(intro.getByRole('heading', { name: 'Before you begin' })).toBeVisible();
  await expect(intro.getByRole('listitem')).toHaveCount(3);
  // The welcome text is on the welcome page, not repeated above the first question.
  await shot(r, 'welcome-page-live');
  await intro.getByRole('button', { name: "Let's start" }).click();
  await expect(r.getByText('Do you drink coffee?')).toBeVisible();
  await expect(r.getByTestId('survey-welcome')).toHaveCount(0);
  await shot(r, 'welcome-page-first-question');
  await r.getByLabel('Yes').check();
  await r.getByRole('button', { name: 'Next' }).click();
  await expect(r.getByText('What do you like about it?')).toBeVisible();
  await expect(r.getByTestId('survey-intro')).toHaveCount(0);
  await ctx.close();
});
