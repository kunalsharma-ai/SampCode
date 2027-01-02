/**
 * Brand + Audience + Topic design engine (ADR 0102): a survey created for a panel audience and topic shows the
 * panel's logo and colours, a branded welcome page, section bands, meaningful answer icons and a branded thank
 * you page on the live link. Panels are never mixed.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { ensureLaunchCountry } from './confirm-helper';

const run = `be${Date.now().toString(36)}`;
const csrf = { 'x-zapx-csrf': '1' };

const shot = async (p: Page, name: string, el?: Locator) => {
  if (!process.env.SHOTS) return;
  await p.waitForTimeout(900);
  await (el ?? p).screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: !el });
};

const definition = {
  schemaVersion: 1,
  title: 'Electric vehicles and you',
  welcome: 'We would like to hear how you choose, drive and charge your car. There are no right or wrong answers.',
  intro: {
    enabled: true,
    title: 'Electric vehicles and you',
    instructions: 'Answer based on your own experience.\nPick the answer that fits best.\nYou can stop at any time.',
  },
  outro: { enabled: true, title: 'Thank you for driving this research forward!' },
  pages: [
    {
      id: 'P1',
      title: 'Your car today',
      description: 'A few questions about the car you drive most often.',
      questions: [
        {
          type: 'single',
          id: 'Q1',
          text: 'Which fuel does your main car use?',
          required: true,
          options: [
            { code: 1, label: 'Petrol' },
            { code: 2, label: 'Diesel' },
            { code: 3, label: 'Battery electric (BEV)' },
            { code: 4, label: 'Plug-in hybrid' },
            { code: 5, label: 'Other' },
          ],
        },
      ],
    },
    {
      id: 'P2',
      title: 'Choosing your next car',
      questions: [
        {
          type: 'multi',
          id: 'Q2',
          text: 'What matters most when choosing a car?',
          options: [
            { code: 1, label: 'Price' },
            { code: 2, label: 'Safety' },
            { code: 3, label: 'Charging network' },
            { code: 4, label: 'Design' },
            { code: 5, label: 'Performance' },
            { code: 6, label: 'None of these', exclusive: true },
          ],
        },
      ],
    },
  ],
};

async function signUp(page: Page) {
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Brand engine ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();
}

test('panel brand, audience and topic drive every respondent screen', async ({ page, browser }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1500, height: 1000 });
  await signUp(page);

  // --- Create survey: panel, audience and topic ---
  await page.getByTestId('dashboard-new-survey').click();
  const dialog = page.getByRole('dialog', { name: 'Create a survey' });
  await expect(dialog.getByTestId('create-survey-client')).toBeEnabled();
  await dialog.getByTestId('create-survey-client').selectOption({ label: 'No client' });
  await dialog.getByLabel('Survey title').fill('EV study');
  await dialog.getByTestId('create-survey-panel').selectOption('t2o');
  await expect(dialog.getByTestId('create-survey-audience')).toHaveValue('consumer');
  await dialog.getByTestId('create-survey-topic').selectOption('automotive');
  await shot(page, 'p1-create-survey-brand', dialog);
  await dialog.getByRole('button', { name: 'Create survey' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'EV study' })).toBeVisible({ timeout: 20_000 });
  const surveyId = new URL(page.url()).pathname.split('/').pop()!;

  const draft = await (await page.request.get(`/api/surveys/${surveyId}/draft`)).json();
  expect(draft.version.presentation.experience).toMatchObject({ panel: 't2o', audience: 'consumer', topic: 'automotive' });
  expect(draft.version.presentation.theme.accent).toBe('#1f5bff');

  expect((await page.request.put(`/api/surveys/${surveyId}/draft`, { data: { definition }, headers: csrf })).ok()).toBe(true);
  const pres = { ...draft.version.presentation, experience: { ...draft.version.presentation.experience, minutes: 8 } };
  expect(
    (await page.request.put(`/api/surveys/${surveyId}/draft/presentation`, { data: { presentation: pres }, headers: csrf })).ok(),
  ).toBe(true);

  // --- Design > Brand & topic ---
  await page.reload();
  await page.getByRole('tab', { name: 'Design' }).click();
  const pane = page.getByTestId('brand-topic-pane');
  await expect(pane).toBeVisible();
  await expect(pane.locator('[data-panel="t2o"]')).toHaveAttribute('aria-checked', 'true');
  await expect(pane.locator('[data-topic="automotive"]')).toHaveAttribute('aria-checked', 'true');
  await shot(page, 'p1-design-brand-topic');

  // --- Build: answer icons per answer ---
  await page.getByRole('tab', { name: 'Build' }).click();
  await page.getByRole('navigation', { name: 'Survey outline' }).getByText('Which fuel does your main car use?').click();
  await expect(page.getByTestId('question-answer-icons')).toBeChecked();
  await expect(page.getByLabel('Icon for Petrol')).toBeVisible();
  await shot(page, 'p1-build-answer-icons');

  // --- Live link ---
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
    await r.goto(`/s/${surveyId}?uid=BE-${device}`);
    const intro = r.getByTestId('survey-intro');
    await expect(intro).toHaveAttribute('data-panel', 't2o');
    await expect(r.getByTestId('brand-header').getByRole('img', { name: 'Turn2Opinion' })).toBeVisible();
    await expect(intro.getByTestId('welcome-facts')).toContainText('About 8 minutes');
    await expect(intro.getByTestId('welcome-privacy')).toContainText('support@turn2opinion.com');
    await expect(r.getByRole('img', { name: /MyHealthOpinions|MyFrequentRewards/ })).toHaveCount(0);
    await shot(r, `p1-live-welcome-${device}`);
    await intro.getByRole('button', { name: /Start survey/ }).click();
    await expect(r.getByTestId('section-band')).toContainText('Your car today');
    const opts = r.locator('.zx-icon-options');
    await expect(opts).toBeVisible();
    await expect(opts.locator('[data-icon="fuel"]')).toHaveCount(2);
    await expect(opts.locator('[data-icon="battery-charging"]')).toHaveCount(1);
    await shot(r, `p1-live-question-${device}`);
    await r.getByText('Battery electric (BEV)').click();
    await r.getByRole('button', { name: /Next/ }).click();
    await expect(r.getByTestId('section-band')).toContainText('Choosing your next car');
    await r.getByText('Safety').click();
    await r.getByText('Charging network').click();
    await shot(r, `p1-live-multi-${device}`);
    await r.getByRole('button', { name: /Submit|Finish|Next/ }).click();
    await expect(r.getByText('Thank you for driving this research forward!')).toBeVisible();
    await expect(r.getByTestId('branded-end')).toBeVisible();
    await shot(r, `p1-live-thanks-${device}`);
    await ctx.close();
  }

  // --- Every panel audience gets its own look (welcome page on the live link) ---
  const looks: Array<[string, string, string]> = [
    ['t2o', 'business', 'finance'],
    ['mfr', 'rewards', 'consumer'],
    ['mho', 'hcp', 'healthcare'],
    ['mho', 'healthcare', 'pharma'],
    ['mho', 'patient', 'healthcare'],
    ['mho', 'caregiver', 'healthcare'],
    ['mho', 'team', 'healthcare'],
    ['none', '', 'travel'],
  ];
  for (const [panel, audience, topic] of looks) {
    const created = await page.request.post('/api/surveys', {
      data: { name: `Look ${panel} ${audience} ${topic}`, experience: { panel, topic, ...(audience ? { audience } : {}) } },
      headers: csrf,
    });
    expect(created.ok(), await created.text()).toBe(true);
    const id = (await created.json()).id as string;
    const cur = await (await page.request.get(`/api/surveys/${id}/draft`)).json();
    await page.request.put(`/api/surveys/${id}/draft`, { data: { definition }, headers: csrf });
    await page.request.put(`/api/surveys/${id}/draft/presentation`, {
      data: { presentation: { ...cur.version.presentation, experience: { ...cur.version.presentation.experience, minutes: 12 } } },
      headers: csrf,
    });
    await ensureLaunchCountry(page, id);
    const published = await page.request.post(`/api/surveys/${id}/publish`, { headers: csrf });
    expect(published.ok(), await published.text()).toBe(true);
    const ctx = await browser.newContext({ baseURL: 'http://localhost:5173', viewport: { width: 1280, height: 900 } });
    const r = await ctx.newPage();
    await r.goto(`/s/${id}?uid=BE-${panel}-${audience}-${topic}`);
    await expect(r.getByTestId('survey-intro')).toHaveAttribute('data-panel', panel);
    await shot(r, `p1-look-${panel}-${audience || 'own'}-${topic}`);
    await r
      .getByTestId('survey-intro')
      .getByRole('button', { name: /Start survey/ })
      .click();
    await expect(r.getByTestId('section-band')).toBeVisible();
    await shot(r, `p1-look-${panel}-${audience || 'own'}-${topic}-question`);
    await ctx.close();
  }
});
