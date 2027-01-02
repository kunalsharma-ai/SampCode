/**
 * Issue #264: the Welcome page is the first item and the Thank you page the last item of the Build outline,
 * each with templates, a formatted-text editor (Visual + HTML), a background and a device preview.
 * Respondents see both on the live link; unsafe HTML never reaches them.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { ensureLaunchCountry } from './confirm-helper';

const run = `wt${Date.now().toString(36)}`;
const csrf = { 'x-zapx-csrf': '1' };

const shot = async (p: Page, name: string, el?: Locator) => {
  if (!process.env.SHOTS) return;
  await p.waitForTimeout(600);
  await (el ?? p).screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

const definition = {
  schemaVersion: 1,
  title: 'Coffee study',
  pages: [{ id: 'P1', questions: [{ type: 'open', id: 'Q1', text: 'What do you like about coffee?' }] }],
};

test('design the Welcome and Thank you pages and see them on the live link', async ({ page, browser }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Special pages ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  const project = await (await page.request.post('/api/projects', { data: { name: `Pages ${run}` }, headers: csrf })).json();
  const survey = await (await page.request.post(`/api/projects/${project.id}/surveys`, { data: { name: 'Coffee' }, headers: csrf })).json();
  expect((await page.request.put(`/api/surveys/${survey.id}/draft`, { data: { definition }, headers: csrf })).ok()).toBe(true);

  await page.goto(`/surveys/${survey.id}`);
  const outline = page.getByRole('navigation', { name: 'Survey outline' });
  // First and last items of the outline, both Off at the start.
  await expect(outline.getByTestId('outline-welcome-page')).toContainText('Off');
  await expect(outline.getByTestId('outline-thank-you-page')).toContainText('Off');

  // --- Welcome page: template, then HTML content with something unsafe in it ---
  await outline.getByTestId('outline-welcome-page').click();
  const welcome = page.getByTestId('welcome-page-section');
  await welcome.getByLabel('Show a welcome page before the first question').check();
  await welcome
    .getByTestId('page-templates')
    .getByRole('button', { name: /Corporate/ })
    .click();
  await expect(welcome.getByLabel('Welcome page heading')).not.toHaveValue('');
  await welcome.getByRole('button', { name: 'HTML' }).click();
  await welcome
    .getByLabel('Content (HTML)')
    .fill(
      '<h2 style="text-align: center; color: #1d4ed8">Hello coffee lovers</h2><p><b>Five minutes</b>, promise.</p><script>alert(1)</script>',
    );
  await expect(welcome.getByTestId('rich-html-warnings')).toContainText('<script>');
  const wPreview = welcome.getByTestId('special-page-preview');
  await expect(wPreview.getByRole('heading', { name: 'Hello coffee lovers' })).toBeVisible();
  await wPreview.getByRole('button', { name: 'Phone' }).click();
  await shot(page, 'welcome-page-designer', welcome);
  await expect(outline.getByTestId('outline-welcome-page')).toContainText('On');

  // --- Thank you page: template, heading, button ---
  await outline.getByTestId('outline-thank-you-page').click();
  const thanks = page.getByTestId('thank-you-page-section');
  await thanks.getByLabel('Show a designed thank you page to respondents who complete').check();
  await thanks
    .getByTestId('page-templates')
    .getByRole('button', { name: /Celebrate/ })
    .click();
  await thanks.getByLabel('Thank you page heading').fill('Cheers, you are done!');
  await thanks.getByLabel('Button text').fill('Visit Sampledge');
  await thanks.getByLabel('Button link').fill('http://not-secure.example');
  await expect(thanks.getByRole('alert')).toContainText('https://');
  await thanks.getByLabel('Button link').fill('https://www.sampledge.com');
  const tPreview = thanks.getByTestId('special-page-preview');
  await expect(tPreview.getByText('Cheers, you are done!')).toBeVisible();
  await expect(tPreview.getByTestId('survey-thanks-link')).toHaveText('Visit Sampledge');
  await shot(page, 'thank-you-page-designer', thanks);

  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect
    .poll(async () => (await (await page.request.get(`/api/surveys/${survey.id}/draft`)).json()).version.definition.outro?.buttonUrl)
    .toBe('https://www.sampledge.com');

  // --- Live link ---
  await ensureLaunchCountry(page, survey.id);
  expect((await page.request.post(`/api/surveys/${survey.id}/publish`, { headers: csrf })).ok()).toBe(true);
  const ctx = await browser.newContext({ baseURL: 'http://localhost:5173' });
  const r = await ctx.newPage();
  const dialogs: string[] = [];
  r.on('dialog', (d) => {
    dialogs.push(d.message());
    void d.dismiss();
  });
  await r.goto(`/s/${survey.id}?uid=WT-1`);
  const content = r.getByTestId('survey-intro-content');
  await expect(content.getByRole('heading', { name: 'Hello coffee lovers' })).toBeVisible();
  await expect(content.locator('b')).toHaveText('Five minutes');
  expect(await r.locator('script:text("alert")').count()).toBe(0);
  await shot(r, 'welcome-page-live-designed');
  await r.getByTestId('survey-intro').getByRole('button').last().click();
  await r.getByLabel('What do you like about coffee?').fill('The smell');
  await r.getByRole('button', { name: /Submit|Finish|Next/ }).click();
  await expect(r.getByText('Cheers, you are done!')).toBeVisible();
  const link = r.getByTestId('survey-thanks-link');
  await expect(link).toHaveText('Visit Sampledge');
  await expect(link).toHaveAttribute('href', 'https://www.sampledge.com');
  await expect(link).toHaveAttribute('target', '_blank');
  // No end link on this survey: the designed page stays instead of moving to the Sampledge site.
  await expect(r.getByText(/Taking you to/)).toHaveCount(0);
  await shot(r, 'thank-you-page-live');
  expect(dialogs).toEqual([]);
  await ctx.close();
});
