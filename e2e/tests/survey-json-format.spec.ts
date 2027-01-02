/**
 * Issue #257: the JSON tab hands the SampCode format to AI tools (Copy format for AI tools, Download example
 * JSON). The example imports through the real Save JSON path as is, and its screener ends the interview with the
 * rule's own message while eligible respondents continue. Set SHOTS=<folder> to also save screenshots.
 */
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { ensureLaunchCountry } from './confirm-helper';

const run = `jf${Date.now().toString(36)}`;
const shot = async (p: Page, name: string) => {
  if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

test('JSON tab: format for AI tools, example imports and screens out with its message', async ({ page, browser, context }) => {
  test.setTimeout(150_000);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E JSON format ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  const headers = { 'x-zapx-csrf': '1' };
  const call = async (path: string, data: unknown) => {
    const res = await page.request.post(`/api${path}`, { data, headers });
    expect(res.ok(), `${path}: ${await res.text()}`).toBe(true);
    return res.json();
  };
  const survey = await call('/surveys', { name: 'Coffee', title: 'Coffee' });
  const surveyId = survey.id ?? survey.survey?.id;

  await page.goto(`/surveys/${surveyId}?tab=json`);
  const help = page.getByTestId('json-format-help');
  await expect(help).toBeVisible();

  // Copy format for AI tools: the guide and the example go to the clipboard.
  await help.getByRole('button', { name: 'Copy format for AI tools' }).click();
  await expect(help.getByRole('button', { name: 'Copied' })).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain('SampCode survey definition');
  expect(copied).toContain('"message"?: string');
  expect(copied).toContain('T_UNDER18');
  await shot(page, 'json-format-for-ai-tools');

  // Download example JSON, paste it, Save JSON: it imports as is and Build opens.
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    help.getByRole('button', { name: 'Download example JSON' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('sampcode-survey-example.json');
  const example = readFileSync((await download.path())!, 'utf8');
  await page.getByLabel('Survey definition JSON').fill(example);
  await page.getByRole('button', { name: 'Save JSON' }).click();
  await expect(page.getByRole('tab', { name: 'Build' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('import-done')).toContainText('4 pages');
  const draft = (await (await page.request.get(`/api/surveys/${surveyId}/draft`)).json()).version.definition;
  expect(draft.terminations.map((t: { id: string; message?: string }) => [t.id, Boolean(t.message)])).toEqual([
    ['T_UNDER18', true],
    ['T_NO_COFFEE', true],
  ]);

  // Live: an under-18 respondent sees the rule's own message; an adult coffee drinker goes on.
  await ensureLaunchCountry(page, surveyId);
  await call(`/surveys/${surveyId}/publish`, {});
  const ctx = await browser.newContext({ baseURL: 'http://localhost:5173' });
  const answerScreener = async (age: string, often: string) => {
    const r = await ctx.newPage();
    await r.goto(`/s/${surveyId}`);
    const start = r.getByRole('button', { name: /^Start/ });
    if (await start.isVisible().catch(() => false)) await start.click();
    await r.getByLabel('How old are you?').fill(age);
    await r.getByRole('radio', { name: often }).check();
    await r.getByRole('button', { name: 'Next' }).click();
    return r;
  };
  const young = await answerScreener('16', 'Every day');
  await expect(young.getByText('This survey is only for people aged 18 or over.')).toBeVisible();
  await shot(young, 'json-example-screened-out');
  const adult = await answerScreener('30', 'Every day');
  await expect(adult.getByText('Where do you buy coffee?')).toBeVisible();
  await ctx.close();
});
