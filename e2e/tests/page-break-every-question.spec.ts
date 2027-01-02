/**
 * Issue #262: "Page break after every question" at the top of the Build outline puts each question on its
 * own page in one click (with a confirmation), and "Remove all page breaks" or Undo reverses it.
 * Set SHOTS=<folder> to also save screenshots.
 */
import { expect, test, type Page } from '@playwright/test';

const run = `pb${Date.now().toString(36)}`;
const csrf = { 'x-zapx-csrf': '1' };
const shot = async (p: Page, name: string) => {
  if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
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
        { type: 'single', id: 'Q2', text: 'Do you like crisps?', options: yesNo, condition: 'Q1 == 1' },
        { type: 'numeric', id: 'Q3', text: 'How many packs a week?' },
      ],
    },
    { id: 'P2', questions: [{ type: 'open', id: 'Q4', text: 'Anything else?' }] },
  ],
};

test('page break after every question, and remove all page breaks', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Page breaks ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  const survey = await (await page.request.post('/api/surveys', { data: { name: 'Snacks', title: 'Snacks' }, headers: csrf })).json();
  const surveyId = survey.id ?? survey.survey?.id;
  expect((await page.request.put(`/api/surveys/${surveyId}/draft`, { data: { definition }, headers: csrf })).ok()).toBe(true);
  const draft = async () => (await (await page.request.get(`/api/surveys/${surveyId}/draft`)).json()).version.definition;
  const layout = (def: { pages: { questions: { id: string }[] }[] }) => def.pages.map((p) => p.questions.map((q) => q.id));

  await page.goto(`/surveys/${surveyId}`);
  const outline = page.getByRole('navigation', { name: 'Survey outline' });
  const breakAll = outline.getByRole('button', { name: 'Page break after every question' });
  await expect(breakAll).toBeVisible();
  await expect(outline.getByTestId('outline-page-break')).toHaveCount(1);

  // Cancelling the confirmation changes nothing.
  await breakAll.click();
  const dialog = page.getByRole('alertdialog', { name: 'Put every question on its own page?' });
  await expect(dialog).toBeVisible();
  await shot(page, 'page-break-every-question-confirm');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(outline.getByTestId('outline-page-break')).toHaveCount(1);

  // Confirm: 4 questions, 4 pages, 3 page breaks, nothing after the last question.
  await breakAll.click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Add page breaks' }).click();
  await expect(outline.getByTestId('outline-page-break')).toHaveCount(3);
  await expect(page.getByTestId('page-break-note')).toHaveText('Added 2 page breaks: every question now has its own page.');
  await expect(breakAll).toBeDisabled();
  await shot(page, 'page-break-every-question-done');

  // Undo brings the old layout back; Redo puts the page breaks back.
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(outline.getByTestId('outline-page-break')).toHaveCount(1);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(outline.getByTestId('outline-page-break')).toHaveCount(3);

  // Saved and reloaded, in the same order with the same logic.
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByText(/Saved draft v\d+/)).toBeVisible();
  const split = await draft();
  expect(layout(split)).toEqual([['Q1'], ['Q2'], ['Q3'], ['Q4']]);
  expect(split.pages[1].questions[0].condition).toBe('Q1 == 1');
  await page.reload();
  await expect(outline.getByTestId('outline-page-break')).toHaveCount(3);

  // Remove all page breaks: everything joins one page.
  await outline.getByRole('button', { name: 'Remove all page breaks' }).click();
  await page.getByRole('alertdialog', { name: 'Remove all page breaks?' }).getByRole('button', { name: 'Remove page breaks' }).click();
  await expect(outline.getByTestId('outline-page-break')).toHaveCount(0);
  await expect(page.getByTestId('page-break-note')).toHaveText('Removed 3 page breaks.');
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByText(/Saved draft v\d+/)).toBeVisible();
  expect(layout(await draft())).toEqual([['Q1', 'Q2', 'Q3', 'Q4']]);

  // The single "page break here" still works after that.
  await outline.getByRole('button', { name: 'Insert page break after question 2' }).click();
  await expect(outline.getByTestId('outline-page-break')).toHaveCount(1);
});
