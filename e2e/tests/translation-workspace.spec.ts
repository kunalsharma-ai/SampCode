/**
 * Kunal, 2026-12-16:
 * 1. Themes & appearance is a sub-section of Settings: "Application view settings".
 * 2. Languages lists every programmed question and answer with its translation next to it, offers every
 *    language, translates automatically with Google Translate (key in Settings > Integrations, saved for this
 *    run by global-setup.ts against the stand-in below) and shows the question translated on the right;
 *    translations can be typed by hand or corrected after the automatic pass.
 * 3. The survey page has no separate Preview tab any more.
 */
import { createServer, type Server } from 'node:http';
import { expect, test, type Locator, type Page } from '@playwright/test';

const run = `tw${Date.now().toString(36)}`;
const csrf = { 'x-zapx-csrf': '1' };

const shot = async (p: Page, name: string, el?: Locator) => {
  if (!process.env.SHOTS) return;
  await (el ?? p).screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

/** Google Translate stand-in: "translates" by prefixing the target language, keeps protected spans. */
let google: Server;
test.beforeAll(async () => {
  google = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const body = raw ? JSON.parse(raw) : { q: [] };
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(
        JSON.stringify({
          data: {
            translations: (body.q as string[]).map((h) => ({
              translatedText: `[${body.target}] ${h}`,
            })),
          },
        }),
      );
    });
  });
  await new Promise<void>((r) => google.listen(5195, '127.0.0.1', r));
});
test.afterAll(async () => {
  await new Promise<void>((r) => (google ? google.close(() => r()) : r()));
});

test('application view settings, translation workspace with Google Translate, no Preview tab', async ({ page }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Translate ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  // --- 1. Settings > Application view settings; no separate menu entry ---
  await expect(page.getByRole('link', { name: 'Themes & appearance' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Settings', exact: true }).first().click();
  const sections = page.getByTestId('settings-nav');
  await expect(sections.getByRole('link', { name: 'Organization' })).toBeVisible();
  await sections.getByRole('link', { name: 'Application view settings' }).click();
  await expect(page).toHaveURL(/\/settings\/appearance$/);
  await expect(page.getByRole('heading', { name: 'Application view settings', level: 1 })).toBeVisible();
  await expect(sections.getByRole('link', { name: 'Application view settings' })).toHaveAttribute('aria-current', 'page');
  await shot(page, 'tw-1-application-view-settings');
  // Old address still works.
  await page.goto('/appearance');
  await expect(page).toHaveURL(/\/settings\/appearance$/);

  // --- A survey with programmed questions and answers ---
  const project = await (await page.request.post('/api/projects', { data: { name: `Translate ${run}` }, headers: csrf })).json();
  const survey = await (
    await page.request.post(`/api/projects/${project.id}/surveys`, { data: { name: 'Brand study' }, headers: csrf })
  ).json();
  const draft = await (await page.request.get(`/api/surveys/${survey.id}/draft`)).json();
  const version = draft.version ?? draft;
  await page.request.put(`/api/surveys/${survey.id}/draft`, {
    headers: csrf,
    data: {
      expectedUpdatedAt: version.updatedAt,
      definition: {
        ...version.definition,
        pages: [
          {
            id: 'P1',
            questions: [
              {
                id: 'Q1',
                type: 'single',
                text: 'Which brand do you buy most often?',
                options: [
                  { code: 1, label: 'Alpha' },
                  { code: 2, label: 'Beta' },
                  { code: 3, label: 'Gamma' },
                ],
              },
              { id: 'Q2', type: 'open', text: 'Why do you prefer it?' },
            ],
          },
        ],
      },
    },
  });

  // The API reads saved integrations every few seconds; wait until it has the key global-setup saved.
  await expect
    .poll(async () => (await (await page.request.get(`/api/surveys/${survey.id}/translate/engines`)).json()).google, { timeout: 30_000 })
    .toBe(true);
  await page.goto(`/surveys/${survey.id}`);
  // --- 3. No separate Preview tab; the test link stays at the top ---
  await expect(page.getByRole('tab', { name: 'Languages' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Preview', exact: true })).toHaveCount(0);

  // --- 2. Translation workspace ---
  await page.getByRole('tab', { name: 'Languages' }).click();
  const picker = page.getByLabel('Choose a language');
  // The tab's code loads when the tab opens (2026-12-31 performance work), so wait for the picker first.
  await expect(picker).toBeVisible();
  // Every language Google Translate supports is offered.
  expect(await picker.locator('option').count()).toBeGreaterThan(120);
  await picker.selectOption('fr');
  await picker.selectOption('hi');
  await expect(page.getByTestId('language-list')).toContainText('Français');
  await expect(page.getByTestId('language-list')).toContainText('हिन्दी');
  await page
    .getByTestId('language-list')
    .getByRole('button', { name: /Français/ })
    .click();

  // Every programmed question and answer is listed with an empty translation next to it.
  const q1 = page.getByTestId('lang-question-Q1');
  await expect(q1).toContainText('Which brand do you buy most often?');
  await expect(q1.locator('tr.lang-row')).toHaveCount(4);
  await expect(q1.locator('tr.lang-row').nth(1)).toContainText('Answer 1');
  await expect(page.getByTestId('lang-question-Q2')).toContainText('Why do you prefer it?');

  // The right pane shows the question as respondents see it.
  const pane = page.getByTestId('translation-preview');
  await expect(pane).toContainText('Which brand do you buy most often?');
  await expect(pane.getByRole('heading', { name: /Survey view: Français/ })).toBeVisible();
  await expect(page.getByTestId('survey-view-note')).toContainText('exactly as respondents see it in Français');
  await shot(page, 'tw-2-workspace-empty');

  // Automatic translation of one question with Google Translate.
  await expect(page.getByRole('radio', { name: 'Google Translate' })).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('translate-group-Q1').click();
  await expect(page.getByTestId('translate-notice')).toContainText('Translated with Google Translate (Français: 4 of 4)');
  const q1Text = q1.getByRole('textbox').first();
  await expect(q1Text).toHaveValue('[fr] Which brand do you buy most often?');
  await expect(q1.locator('tr.lang-row').first()).toContainText('to review');
  await expect(pane).toContainText('[fr] Which brand do you buy most often?');
  await expect(pane).toContainText('[fr] Beta');

  // Manual correction after the automatic pass: counts as reviewed, and the pane follows.
  await q1Text.fill('Quelle marque achetez-vous le plus souvent ?');
  await expect(q1.locator('tr.lang-row').first()).toContainText('reviewed');
  await expect(pane).toContainText('Quelle marque achetez-vous le plus souvent ?');
  await shot(page, 'tw-3-workspace-google-and-manual');

  // Manual translation one by one: Q2 typed by hand; its pane shows it.
  const q2Text = page.getByTestId('lang-question-Q2').getByRole('textbox').first();
  await q2Text.fill('Pourquoi la préférez-vous ?');
  await page.getByTestId('lang-question-Q2').getByRole('button', { name: 'View' }).click();
  await expect(pane).toContainText('Pourquoi la préférez-vous ?');

  // Then every remaining text in every language at once; nothing typed by hand is overwritten.
  await page.getByTestId('translate-all-languages').click();
  await expect(page.getByTestId('translate-notice')).toContainText('हिन्दी:');
  await expect(q1Text).toHaveValue('Quelle marque achetez-vous le plus souvent ?');
  await expect(q2Text).toHaveValue('Pourquoi la préférez-vous ?');
  await page.getByTestId('language-list').getByRole('button', { name: /हिन्दी/ }).click();
  await expect(page.getByTestId('lang-question-Q1').getByRole('textbox').first()).toHaveValue('[hi] Which brand do you buy most often?');
  await expect(pane).toContainText('[hi] Why do you prefer it?');
  await shot(page, 'tw-4-workspace-hindi');

  // Approving the machine translations makes the language ready.
  await page.getByRole('button', { name: 'Approve all machine translations' }).click();
  await expect(page.getByTestId('language-summary')).not.toContainText('to review');
});
