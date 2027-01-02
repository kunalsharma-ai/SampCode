/**
 * Section covers and end page variants (ADR 0105): Build turns a page into a section with a cover screen;
 * respondents see the cover, then the questions with the section band; each outcome has its own branded end
 * page wording, editable in Design > Brand & topic.
 */
import { expect, test, type Page } from '@playwright/test';
import { ensureLaunchCountry } from './confirm-helper';

const run = `sc${Date.now().toString(36)}`;
const csrf = { 'x-zapx-csrf': '1' };

const shot = async (p: Page, name: string) => {
  if (!process.env.SHOTS) return;
  await p.waitForTimeout(700);
  await p.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

const definition = {
  schemaVersion: 1,
  title: 'Travel plans 2027',
  terminations: [{ id: 'T_NO', condition: 'Q1 == 3', status: 'terminate' }],
  pages: [
    {
      id: 'P1',
      title: 'Your last trip',
      description: 'Tell us about the last time you travelled for fun.',
      questions: [
        {
          type: 'single',
          id: 'Q1',
          text: 'How did you travel?',
          options: [
            { code: 1, label: 'By plane' },
            { code: 2, label: 'By train' },
            { code: 3, label: 'I have not travelled' },
          ],
        },
      ],
    },
    {
      id: 'P2',
      title: 'Planning ahead',
      description: 'Now a few questions about the trips you are planning.',
      section: { cover: true, kicker: 'Part 2 of 2' },
      questions: [
        {
          type: 'scale',
          id: 'Q2',
          text: 'How likely are you to travel abroad this year?',
          min: 1,
          max: 5,
          minLabel: 'Not likely',
          maxLabel: 'Very likely',
        },
      ],
    },
  ],
};

async function signUp(page: Page) {
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Sections ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();
}

test('section covers and end page wording per outcome', async ({ page, browser }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1500, height: 1000 });
  await signUp(page);

  const created = await page.request.post('/api/surveys', {
    data: { name: 'Travel plans', experience: { panel: 't2o', audience: 'consumer', topic: 'travel' } },
    headers: csrf,
  });
  const id = (await created.json()).id as string;
  expect((await page.request.put(`/api/surveys/${id}/draft`, { data: { definition }, headers: csrf })).ok()).toBe(true);

  // --- Build: page 1 becomes a section with a cover ---
  await page.goto(`/surveys/${id}`);
  const outline = page.getByRole('navigation', { name: 'Survey outline' });
  await outline
    .getByRole('button', { name: /^Page 1\b/ })
    .first()
    .click();
  const editor = page.getByTestId('section-cover-editor');
  await expect(editor).toBeVisible();
  await editor.getByTestId('section-cover-toggle').check();
  await editor.getByTestId('section-cover-kicker').fill('Part 1 of 2');
  await editor.getByTestId('section-cover-icon').selectOption('plane');
  await editor.scrollIntoViewIfNeeded();
  await shot(page, 'p4-build-section-cover');
  await expect
    .poll(async () => (await (await page.request.get(`/api/surveys/${id}/draft`)).json()).version.definition.pages[0].section, {
      timeout: 15_000,
    })
    .toEqual({ cover: true, kicker: 'Part 1 of 2', icon: 'plane' });

  // --- Design: own wording for "Screened out" ---
  await page.getByRole('tab', { name: 'Design' }).click();
  const variants = page.getByTestId('end-page-variants');
  await variants.scrollIntoViewIfNeeded();
  await expect(variants.getByLabel('Completed title')).toHaveAttribute('placeholder', 'Thank you!');
  await variants.getByLabel('Screened out title').fill('Not this time');
  await expect
    .poll(async () => (await (await page.request.get(`/api/surveys/${id}/draft`)).json()).version.presentation.experience.endPages, {
      timeout: 15_000,
    })
    .toEqual({ terminate: { title: 'Not this time' } });
  await shot(page, 'p4-design-end-pages');

  await ensureLaunchCountry(page, id);
  expect((await page.request.post(`/api/surveys/${id}/publish`, { headers: csrf })).ok()).toBe(true);

  for (const [device, width, height] of [
    ['desktop', 1280, 900],
    ['tablet', 820, 1100],
    ['phone', 390, 844],
  ] as const) {
    const ctx = await browser.newContext({ baseURL: 'http://localhost:5173', viewport: { width, height } });
    const r = await ctx.newPage();
    await r.goto(`/s/${id}?uid=SC-${device}`);
    const cover = r.getByTestId('section-cover');
    await expect(cover).toContainText('Part 1 of 2');
    await expect(cover.getByRole('heading', { name: 'Your last trip' })).toBeVisible();
    await expect(cover.locator('[data-icon], svg').first()).toBeVisible();
    const overflow = await r.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    await shot(r, `p4-live-cover-${device}`);
    await cover.getByTestId('section-cover-start').click();
    await expect(r.getByText('How did you travel?')).toBeVisible();
    await expect(r.getByTestId('section-band')).toBeVisible();
    await r.getByText('By train', { exact: true }).click();
    await r.getByRole('button', { name: 'Next' }).click();
    // Second section: its own cover with the topic icon, then the question.
    await expect(r.getByTestId('section-cover')).toContainText('Part 2 of 2');
    await shot(r, `p4-live-cover2-${device}`);
    await r.getByTestId('section-cover-start').click();
    await r.getByRole('radio', { name: /^5/ }).check({ force: true });
    await r.getByRole('button', { name: 'Next' }).click();
    await expect(r.getByTestId('survey-end')).toHaveAttribute('data-status', 'complete');
    await expect(r.getByTestId('survey-end')).toContainText('Thank you for being part of Turn2Opinion.');
    await shot(r, `p4-live-complete-${device}`);

    // Screened out: the survey's own title and the panel's message.
    await r.goto(`/s/${id}?uid=SC-out-${device}`);
    await r.getByTestId('section-cover-start').click();
    await r.getByText('I have not travelled', { exact: true }).click();
    await r.getByRole('button', { name: 'Next' }).click();
    const end = r.getByTestId('survey-end');
    await expect(end).toHaveAttribute('data-status', 'terminate');
    await expect(end.getByRole('heading', { name: 'Not this time' })).toBeVisible();
    await expect(end).toContainText('different profile');
    await shot(r, `p4-live-screened-out-${device}`);
    await ctx.close();
  }
});
