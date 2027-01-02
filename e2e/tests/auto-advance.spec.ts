/**
 * Auto-advance (ADR 0103): with "Go to the next question as soon as an answer is picked" on, single choice and
 * NPS / rating answers move on by themselves after a short pause. Multiple choice never does, arrow-key moves
 * never do, and "Stay here" keeps the respondent on the page. Answers are saved through the normal Next path.
 */
import { expect, test, type Page } from '@playwright/test';
import { ensureLaunchCountry } from './confirm-helper';

const run = `aa${Date.now().toString(36)}`;
const csrf = { 'x-zapx-csrf': '1' };

const shot = async (p: Page, name: string) => {
  if (!process.env.SHOTS) return;
  await p.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

const definition = {
  schemaVersion: 1,
  title: 'Rewards and you',
  intro: { enabled: true, title: 'Rewards and you' },
  outro: { enabled: true, title: 'Thank you for your answers!' },
  pages: [
    {
      id: 'P1',
      title: 'Shopping',
      questions: [
        {
          type: 'single',
          id: 'Q1',
          text: 'Where do you shop most often?',
          required: true,
          options: [
            { code: 1, label: 'In store' },
            { code: 2, label: 'Online' },
            { code: 3, label: 'Both equally' },
          ],
        },
      ],
    },
    {
      id: 'P2',
      title: 'Recommending',
      questions: [{ type: 'scale', id: 'N1', text: 'How likely are you to recommend your favourite store?', nps: true, required: true }],
    },
    {
      id: 'P3',
      title: 'Rewards',
      questions: [
        {
          type: 'multi',
          id: 'Q3',
          text: 'Which rewards do you like?',
          options: [
            { code: 1, label: 'Gift cards' },
            { code: 2, label: 'Cash back' },
            { code: 3, label: 'Points' },
          ],
        },
      ],
    },
    {
      id: 'P4',
      title: 'Frequency',
      questions: [
        {
          type: 'single',
          id: 'Q4',
          text: 'How often do you redeem rewards?',
          options: [
            { code: 1, label: 'Every week' },
            { code: 2, label: 'Every month' },
            { code: 3, label: 'A few times a year' },
          ],
        },
      ],
    },
  ],
};

async function signUp(page: Page) {
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Auto advance ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();
}

test('single choice and NPS move on by themselves; multi, arrow keys and Stay here do not', async ({ page, browser }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1500, height: 1000 });
  await signUp(page);

  const created = await page.request.post('/api/surveys', {
    data: { name: 'Auto advance study', experience: { panel: 'mfr', audience: 'rewards', topic: 'retail' } },
    headers: csrf,
  });
  expect(created.ok(), await created.text()).toBe(true);
  const surveyId = (await created.json()).id as string;
  expect((await page.request.put(`/api/surveys/${surveyId}/draft`, { data: { definition }, headers: csrf })).ok()).toBe(true);

  // --- Design > Brand & topic: turn it on ---
  await page.goto(`/surveys/${surveyId}`);
  await page.getByRole('tab', { name: 'Design' }).click();
  const pane = page.getByTestId('brand-topic-pane');
  await expect(pane).toBeVisible();
  await expect(pane.getByTestId('auto-advance-toggle')).not.toBeChecked();
  await expect(pane.getByTestId('auto-advance-delay')).toHaveCount(0);
  await pane.getByTestId('auto-advance-toggle').check();
  await pane.getByTestId('auto-advance-delay').selectOption('1000');
  await expect
    .poll(
      async () => (await (await page.request.get(`/api/surveys/${surveyId}/draft`)).json()).version.presentation.experience.autoAdvance,
      {
        timeout: 15_000,
      },
    )
    .toEqual({ enabled: true, delayMs: 1000 });
  await pane.getByTestId('auto-advance-toggle').scrollIntoViewIfNeeded();
  await shot(page, 'p2-design-auto-advance');

  await ensureLaunchCountry(page, surveyId);
  const pub = await page.request.post(`/api/surveys/${surveyId}/publish`, { headers: csrf });
  expect(pub.ok(), await pub.text()).toBe(true);

  const sizes = [
    ['desktop', 1280, 900],
    ['tablet', 820, 1100],
    ['phone', 390, 844],
  ] as const;
  for (const [device, width, height] of sizes) {
    const ctx = await browser.newContext({ baseURL: 'http://localhost:5173', viewport: { width, height } });
    const r = await ctx.newPage();
    await r.goto(`/s/${surveyId}?uid=AA-${device}`);
    await r
      .getByTestId('survey-intro')
      .getByRole('button', { name: /Start survey/ })
      .click();

    // Single choice: click an answer, the survey moves on without Next.
    await expect(r.getByText('Where do you shop most often?')).toBeVisible();
    await r.getByText('Online', { exact: true }).click();
    await expect(r.getByTestId('auto-advance-note')).toContainText('Moving on to the next question');
    await shot(r, `p2-live-single-pending-${device}`);
    await expect(r.getByText('How likely are you to recommend your favourite store?')).toBeVisible({ timeout: 5000 });

    // NPS: Stay here keeps the page; Next still works.
    await r.getByRole('radio', { name: '9', exact: true }).check({ force: true });
    await expect(r.getByTestId('auto-advance-stay')).toBeVisible();
    await shot(r, `p2-live-nps-pending-${device}`);
    await r.getByTestId('auto-advance-stay').click();
    await r.waitForTimeout(1600);
    await expect(r.getByText('How likely are you to recommend your favourite store?')).toBeVisible();
    await r.getByRole('button', { name: 'Next' }).click();

    // Multiple choice never moves on by itself.
    await expect(r.getByText('Which rewards do you like?')).toBeVisible();
    await r.getByText('Cash back', { exact: true }).click();
    await r.waitForTimeout(1600);
    await expect(r.getByText('Which rewards do you like?')).toBeVisible();
    await expect(r.getByTestId('auto-advance-stay')).toHaveCount(0);
    await shot(r, `p2-live-multi-stays-${device}`);
    await r.getByRole('button', { name: 'Next' }).click();

    // Arrow keys move through the answers without leaving the page.
    await expect(r.getByText('How often do you redeem rewards?')).toBeVisible();
    await r.getByText('Every week', { exact: true }).click();
    await expect(r.getByTestId('auto-advance-stay')).toBeVisible();
    await r.getByTestId('auto-advance-stay').click();
    await r.getByRole('radio', { name: /Every week/ }).focus();
    await r.keyboard.press('ArrowDown');
    await expect(r.getByRole('radio', { name: /Every month/ })).toBeChecked();
    await r.waitForTimeout(1600);
    await expect(r.getByText('How often do you redeem rewards?')).toBeVisible();
    await r.getByRole('button', { name: 'Next' }).click();

    await expect(r.getByText('Thank you for your answers!')).toBeVisible();
    await ctx.close();
  }

  // Each run completed through the normal save path (no double submits, no lost pages).
  const rows = (await (await page.request.get(`/api/surveys/${surveyId}/responses`)).json()) as Array<{ uid: string; status: string }>;
  expect(rows.filter((x) => x.uid.startsWith('AA-')).map((x) => x.status.toLowerCase())).toEqual(['complete', 'complete', 'complete']);
});
