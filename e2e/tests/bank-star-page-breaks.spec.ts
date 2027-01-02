/**
 * Kunal's builder points (2026-12-17):
 * - A star (bookmark) on a question saves it into the question bank through a pop-up, instead of a fixed button.
 * - Each page has a title section: title, description and an optional image (a logo or product picture).
 * - A page break can be put after a question (the questions after it move to a new page) and removed again.
 * - Exports: SPSS .sav next to CSV and Excel.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';

const run = `bs${Date.now().toString(36)}`;
const csrf = { 'x-zapx-csrf': '1' };

const shot = async (p: Page, name: string, el?: Locator) => {
  if (!process.env.SHOTS) return;
  await (el ?? p).screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

const yesNo = [
  { code: 1, label: 'Yes' },
  { code: 2, label: 'No' },
];
const definition = {
  schemaVersion: 1,
  title: 'Snack study',
  pages: [
    {
      id: 'P1',
      questions: [
        { type: 'single', id: 'Q1', text: 'Do you eat snacks?', options: yesNo },
        { type: 'single', id: 'Q2', text: 'Do you like crisps?', options: yesNo },
        { type: 'numeric', id: 'Q3', text: 'How many packs a week?' },
      ],
    },
    { id: 'P2', questions: [{ type: 'open', id: 'Q4', text: 'Anything else?' }] },
  ],
};

// A 1×1 PNG.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

test('question bank star, page title section and page breaks', async ({ page }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Bank star ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  const project = await (await page.request.post('/api/projects', { data: { name: `Snacks ${run}` }, headers: csrf })).json();
  const survey = await (await page.request.post(`/api/projects/${project.id}/surveys`, { data: { name: 'Snacks' }, headers: csrf })).json();
  expect((await page.request.put(`/api/surveys/${survey.id}/draft`, { data: { definition }, headers: csrf })).ok()).toBe(true);
  const draft = async () => (await (await page.request.get(`/api/surveys/${survey.id}/draft`)).json()).version.definition;

  await page.goto(`/surveys/${survey.id}`);
  const outline = page.getByRole('navigation', { name: 'Survey outline' });
  await outline.getByRole('button', { name: /^Q1\b/ }).click();

  // --- Star: no fixed "Save to question bank" button any more ---
  await expect(page.getByRole('button', { name: 'Save to question bank' })).toHaveCount(0);
  const star = page.getByRole('button', { name: 'Save question Q1 to the question bank' });
  await expect(star).toHaveAttribute('aria-pressed', 'false');
  await shot(page, 'star-off', page.locator('.q-head'));
  await star.click();
  const dialog = page.getByRole('dialog', { name: 'Save Q1 to the question bank' });
  await expect(dialog.getByLabel('Title in the bank')).toHaveValue('Do you eat snacks?');
  await expect(star).toHaveAttribute('aria-pressed', 'true');
  await dialog.getByLabel('Category').fill('Screener');
  await shot(page, 'star-popup');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog.getByText('Saved. Anyone in your organization')).toBeVisible();
  await dialog.getByRole('button', { name: 'Close', exact: true }).last().click();
  await expect(dialog).toHaveCount(0);
  await expect(star).toHaveAttribute('aria-pressed', 'true');
  const bank = await (await page.request.get('/api/library?kind=QUESTION')).json();
  expect(bank.map((i: { name: string; category: string }) => `${i.name}|${i.category}`)).toContain('Do you eat snacks?|Screener');
  // Cancelling a new star leaves it off.
  await outline.getByRole('button', { name: /^Q2\b/ }).click();
  const star2 = page.getByRole('button', { name: 'Save question Q2 to the question bank' });
  await star2.click();
  await page.getByRole('dialog', { name: 'Save Q2 to the question bank' }).getByRole('button', { name: 'Cancel' }).click();
  await expect(star2).toHaveAttribute('aria-pressed', 'false');
  // The star stays on after a reload for the question saved.
  await page.reload();
  await outline.getByRole('button', { name: /^Q1\b/ }).click();
  await expect(page.getByRole('button', { name: 'Save question Q1 to the question bank' })).toHaveAttribute('aria-pressed', 'true');

  // --- Page break after Q1: Q2 and Q3 move to a new page 2 ---
  await expect(page.getByTestId('outline-page')).toHaveCount(2);
  await page.getByRole('button', { name: 'Page break after this question' }).click();
  await expect(page.getByTestId('outline-page')).toHaveCount(3);
  await expect(page.getByTestId('outline-page').nth(1).getByRole('button', { name: /^Q2\b/ })).toBeVisible();
  await expect(page.getByTestId('outline-page-break')).toHaveCount(2);
  await shot(page, 'page-break-outline', outline);
  // The outline's "page break here" (on an opened page) splits Q2 | Q3 too.
  await outline.getByRole('button', { name: 'Insert page break after question 2' }).click();
  await expect(page.getByTestId('outline-page')).toHaveCount(4);
  await expect
    .poll(async () => {
      await page.getByRole('button', { name: 'Save draft' }).click();
      return (await draft()).pages.map((p: { questions: Array<{ id: string }> }) => p.questions.map((q) => q.id).join('+'));
    })
    .toEqual(['Q1', 'Q2', 'Q3', 'Q4']);
  // Remove the page breaks again: everything joins page 1.
  await outline.getByRole('button', { name: 'Remove page break before page 3' }).click();
  await expect(page.getByTestId('outline-page')).toHaveCount(3);
  await outline.getByRole('button', { name: 'Page 2', exact: true }).click();
  await page.getByRole('button', { name: 'Join with page 1' }).click();
  await expect(page.getByTestId('outline-page')).toHaveCount(2);
  await expect(page.getByTestId('outline-page').first().getByRole('button', { name: /^Q3\b/ })).toBeVisible();

  // --- Page title section with description and image ---
  await outline.getByRole('button', { name: 'Page 1', exact: true }).click();
  const intro = page.getByTestId('page-title-section');
  await intro.getByRole('textbox', { name: 'Page title' }).fill('Your snacking');
  await intro.getByLabel('Page description').fill('A few quick questions about the snacks you eat.');
  const img = page.getByTestId('page-image');
  await img.getByLabel('Upload logo or image (file)').setInputFiles({ name: 'crisps-pack.png', mimeType: 'image/png', buffer: PNG });
  await expect(img.getByLabel('Describe the image (for screen readers)')).toHaveValue('crisps-pack');
  await img.getByLabel('Describe the image (for screen readers)').fill('Crisps pack');
  await expect(page.getByRole('button', { name: 'Save page 1 to the question bank as a block' })).toBeVisible();
  await shot(page, 'page-title-section', page.locator('.editor > section'));
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect
    .poll(async () => {
      const p = (await draft()).pages[0];
      return `${p.title}|${p.description}|${p.image?.alt}`;
    })
    .toBe('Your snacking|A few quick questions about the snacks you eat.|Crisps pack');
  await page.getByRole('tab', { name: 'Design', exact: true }).click();
  const shown = page.getByTestId('page-intro').first();
  await expect(shown.getByRole('heading', { name: 'Your snacking' })).toBeVisible();
  await expect(shown).toContainText('A few quick questions about the snacks you eat.');
  await expect(shown.getByRole('img', { name: 'Crisps pack' })).toBeVisible();
  await shot(page, 'page-intro-preview');
});
