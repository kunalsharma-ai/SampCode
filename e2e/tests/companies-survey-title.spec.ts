/**
 * Issues #135 and #143: each survey gets its own title and footer in the Create survey dialog (the Companies
 * page has no survey title or footer any more), and respondents see the title on top and the footer under
 * the survey once it is published. The Design tab marks the title as required.
 * Set SHOTS=<folder> to also save screenshots.
 */
import { expect, test, type Page } from '@playwright/test';
import { ensureLaunchCountry } from './confirm-helper';

const run = `ct${Date.now().toString(36)}`;
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

const definition = {
  schemaVersion: 1,
  title: 'Title check',
  pages: [{ id: 'P1', questions: [{ id: 'Q1', type: 'numeric', text: 'How old are you?', min: 0, max: 120 }] }],
};

test('client survey title and footer reach the survey and its respondents', async ({ page, browser }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Titles ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  const headers = { 'x-zapx-csrf': '1' };
  const call = async (path: string, data: unknown, method: 'post' | 'put' = 'post') => {
    const res = await page.request[method](`/api${path}`, { data, headers });
    expect(res.ok(), `${path}: ${await res.text()}`).toBe(true);
    return res.json();
  };
  await call('/companies', { kind: 'CLIENT', name: 'Acme Health' });

  // Issue #143: the company form (ticked as client) has no survey title or footer.
  await page.goto('/companies?kind=CLIENT&new=1');
  await expect(page.getByTestId('company-vendor').or(page.getByLabel('Notes'))).toBeVisible();
  await expect(page.getByTestId('company-survey-defaults')).toHaveCount(0);
  await expect(page.getByText('Default survey title')).toHaveCount(0);

  // The dialog's title follows the survey name until typed; the footer starts empty.
  await page.goto('/surveys');
  await page.getByTestId('new-survey').click();
  const dialog = page.getByRole('dialog', { name: 'Create a survey' });
  await dialog.getByTestId('create-survey-client').selectOption({ label: 'Acme Health' });
  await dialog.getByLabel('Survey title').fill('Wave 1');
  await expect(dialog.getByLabel('Title shown to respondents')).toHaveValue('Wave 1');
  await expect(dialog.getByLabel('Footer shown to respondents')).toHaveValue('');
  await dialog.getByLabel('Footer shown to respondents').fill('Privacy: acme.test/privacy');
  await shot(page, 'create-survey-title-footer');
  await dialog.getByLabel('Title shown to respondents').fill('');
  await dialog.getByRole('button', { name: 'Create survey' }).click();
  // The title is required.
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Title shown to respondents').fill('Acme panel 2027');
  await dialog.getByRole('button', { name: 'Create survey' }).click();
  await expect(page.getByRole('heading', { name: 'Wave 1' })).toBeVisible();
  const surveyId = new URL(page.url()).pathname.split('/').pop()!;

  // Design tab: the title is there and marked required; clearing it shows the message.
  await page.getByRole('tab', { name: 'Design', exact: true }).click();
  const titleBox = page.getByLabel('Survey title (shown above the questions)');
  if (!(await titleBox.isVisible())) await page.getByRole('tab', { name: 'Customize' }).click();
  await expect(titleBox).toHaveValue('Acme panel 2027');
  await expect(page.getByLabel('Footer (small print under the survey)')).toHaveValue('Privacy: acme.test/privacy');
  await titleBox.fill('');
  await expect(page.getByText('A survey needs a title. If it stays empty, publishing uses the survey name.')).toBeVisible();
  await titleBox.fill('Acme panel 2027');
  await expect(titleBox).toHaveAttribute('aria-required', 'true');

  // Respondents see the title on top and the footer under the survey.
  await call(`/surveys/${surveyId}/draft`, { definition }, 'put');
  await ensureLaunchCountry(page, surveyId);
  await call(`/surveys/${surveyId}/publish`, {});
  const ctx = await browser.newContext({ baseURL: 'http://localhost:5173' });
  const r = await ctx.newPage();
  await r.goto(`/s/${surveyId}`);
  await expect(r.locator('.zx-header-text')).toHaveText('Acme panel 2027');
  await expect(r.locator('.zx-footer-text')).toHaveText('Privacy: acme.test/privacy');
  if (process.env.SHOTS) await r.screenshot({ path: `${process.env.SHOTS}/respondent-title-footer.png` });
  await ctx.close();
});
