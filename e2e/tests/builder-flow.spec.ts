/**
 * Survey builder flow (Kunal, 2026-12-16):
 * - The survey link on the dashboard opens the survey's question list while it is a draft, and its
 *   survey link page once it is live, where the question list can be viewed (locked) or edited after a warning.
 * - The outline has a clear "New question" button that opens the question types in the middle of the
 *   screen, and a separate "New page" pane.
 * - The survey link can end with a custom variable (?pid=) that is created in the questionnaire.
 */
import { join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { ensureLaunchCountry } from './confirm-helper';

const run = `bf${Date.now().toString(36)}`;
const csrf = { 'x-zapx-csrf': '1' };

const shot = async (p: Page, name: string, el?: Locator) => {
  if (!process.env.SHOTS) return;
  await (el ?? p).screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

test('dashboard link, new question picker, new page pane, live lock and end variable', async ({ page }) => {
  test.setTimeout(150_000);
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Builder flow ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  const project = await (await page.request.post('/api/projects', { data: { name: `Flow ${run}` }, headers: csrf })).json();
  const survey = await (
    await page.request.post(`/api/projects/${project.id}/surveys`, { data: { name: 'Flow survey' }, headers: csrf })
  ).json();

  // 1. Draft: the survey link on the dashboard opens the question list straight away (issue #144: no project folder link).
  await page.goto('/');
  const row = page.getByTestId('dashboard-surveys').getByRole('row', { name: /Flow survey/ });
  await expect(row.getByRole('link', { name: /Project page/ })).toHaveCount(0);
  await row.getByTestId('survey-open-link').click();
  await expect(page).toHaveURL(new RegExp(`/surveys/${survey.id}\\?tab=build`));
  const outline = page.getByRole('navigation', { name: 'Survey outline' });
  await expect(outline).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Build' })).toHaveAttribute('aria-selected', 'true');

  // 2. "New question": the question types open in the middle of the screen; a click adds one.
  await expect(outline.getByTestId('new-question-pane')).toBeVisible();
  await expect(outline.getByTestId('new-page-pane')).toBeVisible();
  await shot(page, 'builder-01-outline-panes', outline);
  const before = await outline.locator('button.item.q').count();
  await outline.getByTestId('new-question').click();
  const picker = page.getByRole('dialog', { name: 'New question' });
  await expect(picker).toBeVisible();
  // "Next to" lists every question; the new one goes after the last question unless another is chosen.
  const nextTo = picker.getByTestId('picker-next-to');
  await expect(nextTo).toHaveValue(String(before - 1));
  await expect(nextTo.locator('option')).toHaveCount(before);
  await expect(nextTo.locator('option').first()).toHaveText(/^After 1\. .*\(ID Q1, Page 1\)$/);
  const box = await picker.boundingBox();
  const vp = page.viewportSize()!;
  expect(Math.abs(box!.x + box!.width / 2 - vp.width / 2)).toBeLessThan(40);
  await picker.getByLabel('Search question types').fill('net promoter');
  await shot(page, 'builder-02-new-question-picker');
  await picker.getByLabel('Search question types').fill('');
  await shot(page, 'builder-02b-new-question-picker-all');
  await picker.getByTestId('question-type-card').first().getByRole('button', { name: /^Add / }).click();
  await expect(picker).toBeHidden();
  await expect(outline.locator('button.item.q')).toHaveCount(before + 1);
  await expect(outline.locator('button.item.q').last()).toHaveAttribute('aria-label', /^Q2 /);

  // Choosing "After Q1" puts the new question between Q1 and Q2.
  await outline.getByTestId('new-question').click();
  await nextTo.selectOption({ index: 0 });
  await shot(page, 'builder-02c-next-to', picker);
  await picker.getByRole('button', { name: 'Add Text Entry' }).click();
  await expect(outline.locator('button.item.q')).toHaveCount(before + 2);
  await expect(outline.locator('button.item.q').nth(1)).toHaveAttribute('aria-label', /^Q3 /);
  await expect(outline.locator('button.item.q').last()).toHaveAttribute('aria-label', /^Q2 /);
  // IDs stay as they are; the question number follows the order (2. is Q3 now, 3. is Q2).
  await expect(outline.locator('button.item.q .outline-num')).toHaveText(['1.', '2.', '3.']);
  await expect(page.getByTestId('question-number')).toHaveText('Question 2');
  await shot(page, 'builder-02d-numbers-and-ids', outline);

  // Escape closes the picker without adding anything.
  await outline.getByTestId('new-question').click();
  await expect(picker).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(picker).toBeHidden();
  await expect(outline.locator('button.item.q')).toHaveCount(before + 2);

  // Answer options: tidy columns, "−" removes an answer, "+" adds an optional picture (2026-12-16).
  await outline.locator('button.item.q').first().click();
  const opts = page.locator('.options-editor');
  for (const width of [1366, 1024, 390]) {
    await page.setViewportSize({ width, height: 800 });
    // Headers stay on one line (no "AN / CH / OR").
    for (const th of await opts.locator('thead th').all()) expect((await th.boundingBox())!.height).toBeLessThan(48);
    await shot(page, `builder-07-options-${width}`, opts);
  }
  await page.setViewportSize({ width: 1280, height: 720 });
  const firstRow = opts.locator('tbody tr').first();
  await expect(firstRow.getByRole('button', { name: /^Remove answer / })).toHaveText('−');
  await expect(firstRow.getByRole('combobox')).toHaveCount(0);
  await expect(firstRow.getByRole('button', { name: /^Add a picture to / })).toHaveText('+');
  await firstRow.getByLabel('Upload (file)').setInputFiles(join(__dirname, '../fixtures', 'pack-blue.png'));
  await expect(firstRow.locator('img.option-thumb')).toBeVisible();
  await firstRow.getByRole('button', { name: /^Remove the picture of / }).click();
  await expect(firstRow.locator('img.option-thumb')).toHaveCount(0);
  // With a picture in the survey, "+" offers it or a new upload.
  await firstRow.getByRole('button', { name: /^Add a picture to / }).click();
  await expect(firstRow.getByRole('menuitem', { name: 'Upload a picture…' })).toBeVisible();
  await firstRow.getByRole('menuitem', { name: /pack-blue/ }).click();
  await expect(firstRow.locator('img.option-thumb')).toBeVisible();
  const count = await opts.locator('tbody tr').count();
  await opts
    .locator('tbody tr')
    .nth(1)
    .getByRole('button', { name: /^Remove answer / })
    .click();
  await expect(opts.locator('tbody tr')).toHaveCount(count - 1);

  // 3. "New page" is its own pane: it adds a page and asks for its first question.
  const pages = await outline.getByTestId('outline-page').count();
  await outline.getByTestId('new-page').click();
  const pagePicker = page.getByRole('dialog', { name: 'New page: choose its first question' });
  await expect(pagePicker).toBeVisible();
  await expect(pagePicker.getByTestId('picker-next-to')).toHaveCount(0);
  await pagePicker.getByRole('button', { name: 'Add Information text' }).click();
  await expect(outline.getByTestId('outline-page')).toHaveCount(pages + 1);
  await expect(outline.getByTestId('outline-page').last()).toContainText(`Page ${pages + 1}`);

  // 5. Custom end variable on the survey link: ?pid= and a variable pid in the questionnaire. A draft has no
  // Share & manage tab (Kunal, 2026-12-30): the end variable and test link are under Draft tools in QA lab.
  await page.getByRole('tab', { name: 'QA lab' }).click();
  const endVar = page.getByTestId('draft-tools').getByTestId('end-variable');
  // By default the survey link ends with ?uid= (2026-12-28).
  await expect(page.getByLabel('Test link')).toHaveValue(/&uid=$/);
  await endVar.getByLabel('End variable name').fill('uid');
  await expect(endVar).toContainText('used by SampCode links');
  await endVar.getByLabel('End variable name').fill('pid');
  await endVar.getByRole('button', { name: 'Add variable' }).click();
  await expect(endVar.getByRole('status')).toContainText('Variable pid created');
  await expect(page.getByLabel('Test link')).toHaveValue(/&pid=$/);
  await shot(page, 'builder-03-end-variable', endVar);
  // The variable is in the questionnaire (saved with the draft).
  await expect
    .poll(async () => {
      const d = await (await page.request.get(`/api/surveys/${survey.id}/draft`)).json();
      return (d.version.definition.urlVariables ?? []).map((v: { id: string; param: string }) => `${v.id}:${v.param}`);
    })
    .toContain('pid:pid');

  // Live: the dashboard link opens the survey link page; the question list is locked but viewable.
  await ensureLaunchCountry(page, survey.id);
  expect((await page.request.post(`/api/surveys/${survey.id}/publish`, { headers: csrf })).ok()).toBe(true);
  const confirmDialog = page.getByTestId('confirm-dialog');
  await page.goto('/');
  await page
    .getByTestId('dashboard-surveys')
    .getByRole('row', { name: /Flow survey/ })
    .getByTestId('survey-open-link')
    .click();
  await expect(page).toHaveURL(new RegExp(`/surveys/${survey.id}\\?tab=share`));
  const bar = page.getByTestId('live-questions-bar');
  await expect(bar).toContainText('locked');
  await expect(page.getByTestId('survey-id-link').getByLabel('Survey link with respondent ID')).toHaveValue(
    new RegExp(`/s/${survey.id}\\?pid=$`),
  );
  await shot(page, 'builder-04-live-link-page');

  // 1. Editing a running study asks first, with what happens to the data.
  await bar.getByTestId('edit-live-questions').click();
  await expect(confirmDialog).toContainText('already live');
  await expect(confirmDialog).toContainText('new columns stay empty');
  await shot(page, 'builder-05-edit-live-warning', confirmDialog);
  await confirmDialog.getByRole('button', { name: 'Cancel' }).click();
  // The Build tab is hidden while locked (2026-12-26), so the view-only list opens in Share & manage.
  await expect(page.getByRole('tab', { name: 'Build', exact: true })).toHaveCount(0);
  await bar.getByTestId('view-live-questions').click();
  await expect(page.getByTestId('live-question-list')).toBeVisible();
  await page.getByTestId('edit-live-questions').click();
  await confirmDialog.getByRole('button', { name: 'Yes, edit questions' }).click();
  await expect(page.getByRole('navigation', { name: 'Survey outline' })).toBeVisible();
  await expect(page.getByTestId('live-question-list')).toHaveCount(0);
});
