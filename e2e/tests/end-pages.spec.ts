/**
 * Interactive end pages (Kunal, 2026-12-26, ADR 0060): respondents see one end page per outcome (complete,
 * terminate, over quota, security) with a countdown; without an end link they go to www.sampledge.com
 * after 5 seconds, and they can continue at once or stay on the page.
 */
import { expect, test, type Page } from '@playwright/test';
import { ensureLaunchCountry } from './confirm-helper';

const run = `ep${Date.now().toString(36)}`;
const csrf = { 'x-zapx-csrf': '1' };

const shot = async (p: Page, name: string) => {
  if (!process.env.SHOTS) return;
  await p.waitForTimeout(1300); // let the icon and confetti animations finish
  await p.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

const definition = {
  schemaVersion: 1,
  title: 'Coffee study',
  terminations: [{ id: 'T_NO', condition: 'Q1 == 2', status: 'terminate' }],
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
  ],
};

test('end pages count down and go to www.sampledge.com when no end link is set', async ({ page, browser }) => {
  test.setTimeout(120_000);
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E End pages ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  const project = await (await page.request.post('/api/projects', { data: { name: `End ${run}` }, headers: csrf })).json();
  const survey = await (await page.request.post(`/api/projects/${project.id}/surveys`, { data: { name: 'Coffee' }, headers: csrf })).json();
  expect((await page.request.put(`/api/surveys/${survey.id}/draft`, { data: { definition }, headers: csrf })).ok()).toBe(true);
  await ensureLaunchCountry(page, survey.id);
  expect((await page.request.post(`/api/surveys/${survey.id}/publish`, { headers: csrf })).ok()).toBe(true);

  const ctx = await browser.newContext({ baseURL: 'http://localhost:5173', viewport: { width: 1280, height: 860 } });
  // The Sampledge site is not opened in tests: a stand-in page answers instead.
  await ctx.route('https://www.sampledge.com/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<title>Sampledge</title><h1>Sampledge home</h1>' }),
  );
  const r = await ctx.newPage();

  // --- Complete: countdown from 5, then the Sampledge site ---
  await r.goto(`/s/${survey.id}?uid=EP-1`);
  await r.getByLabel('Yes').check();
  await r.getByRole('button', { name: 'Next' }).click();
  const end = r.getByTestId('survey-end');
  await expect(end).toHaveAttribute('data-status', 'complete');
  await expect(end.getByRole('heading', { name: 'Survey complete!' })).toBeVisible();
  await expect(end.getByTestId('survey-end-status')).toHaveText('Complete');
  await expect(end.getByText('Taking you to www.sampledge.com in 5 s')).toBeVisible();
  await shot(r, 'end-complete');
  const started = Date.now();
  await r.waitForURL('https://www.sampledge.com/', { timeout: 10_000 });
  expect(Date.now() - started).toBeGreaterThan(3_500);
  await expect(r.getByRole('heading', { name: 'Sampledge home' })).toBeVisible();

  // --- Terminate: Stay pauses the redirect, Continue now goes at once ---
  await r.goto(`http://localhost:5173/s/${survey.id}?uid=EP-2`);
  await r.getByLabel('No').check();
  await r.getByRole('button', { name: 'Next' }).click();
  await expect(end).toHaveAttribute('data-status', 'terminate');
  await expect(end.getByRole('heading', { name: 'Not a match this time' })).toBeVisible();
  await shot(r, 'end-terminate');
  await end.getByTestId('survey-end-stay').click();
  await expect(end.getByText('Redirect paused.')).toBeVisible();
  await r.waitForTimeout(6_000);
  expect(r.url()).toContain('localhost:5173');
  await end.getByTestId('survey-end-continue').click();
  await r.waitForURL('https://www.sampledge.com/');

  await ctx.close();
});

/** The other outcomes, rendered by the runtime from the end state the server sends. */
for (const [status, title, message] of [
  ['quota_full', 'This survey is full', 'Thank you for your interest. We already have enough responses from people like you.'],
  ['security_reject', 'Security check', 'This survey link is not valid.'],
] as const) {
  test(`end page for ${status}`, async ({ browser }) => {
    const ctx = await browser.newContext({ baseURL: 'http://localhost:5173', viewport: { width: 1280, height: 860 } });
    await ctx.route('**/api/public/s/*/start', (route) =>
      route.fulfill({
        json: {
          state: 'finished',
          status,
          message,
          redirectUrl: 'https://www.sampledge.com',
          isTest: false,
          end: {
            title,
            delaySeconds: 5,
            fallback: true,
            redirecting: 'Taking you to {site} in {n} s',
            continueLabel: 'Continue now',
            stayLabel: 'Stay on this page',
            paused: 'Redirect paused.',
          },
        },
      }),
    );
    const r = await ctx.newPage();
    await r.goto(`/s/anysurvey?uid=X-${status}`);
    const end = r.getByTestId('survey-end');
    await expect(end.getByRole('heading', { name: title })).toBeVisible();
    await expect(end.getByTestId('survey-end-redirect')).toBeVisible();
    await shot(r, `end-${status.replace('_', '-')}`);
    await end.getByTestId('survey-end-stay').click();
    await ctx.close();
  });
}
