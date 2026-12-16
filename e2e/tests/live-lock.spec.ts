/**
 * Live survey lock and quick project status (Kunal, 2026-12-16).
 * - The test link opens the questions before the first publish (no more "This survey is not available").
 * - Once published, the Build tab is a view-only list of questions; "Edit questions" asks first, and
 *   edits to questions that are live are called out until the next publish.
 * - The project list changes status only Draft -> Live (once a survey is published) and Live <-> Hold; other changes are made in the
 *   project, after a confirmation.
 */
import { expect, test } from '@playwright/test';

const run = `lk${Date.now().toString(36)}`;
const csrf = { 'x-zapx-csrf': '1' };

test('test link before publish, live lock, and quick project status', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Live lock ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Projects' })).toBeVisible();

  const project = await (await page.request.post('/api/projects', { data: { name: `Lock ${run}` }, headers: csrf })).json();
  const survey = await (
    await page.request.post(`/api/projects/${project.id}/surveys`, { data: { name: 'Lock survey' }, headers: csrf })
  ).json();

  // 1. Draft survey: the test link shows the first question page.
  const links = await (await page.request.get(`/api/surveys/${survey.id}/links`)).json();
  const respondent = await page.context().newPage();
  await respondent.goto(links.testUrl);
  await expect(respondent.getByRole('button', { name: /next|continue|submit/i }).first()).toBeVisible();
  await expect(respondent.getByText('This survey is not available')).toHaveCount(0);
  await respondent.close();

  // 2. Before publishing, the builder is editable.
  await page.goto(`/surveys/${survey.id}`);
  await expect(page.getByTestId('live-lock-banner')).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Survey outline' })).toBeVisible();

  // 3. After publishing: view-only list, and editing asks first.
  expect((await page.request.post(`/api/surveys/${survey.id}/publish`, { headers: csrf })).ok()).toBe(true);
  await page.reload();
  await expect(page.getByTestId('live-question-list')).toBeVisible();
  await expect(page.getByTestId('live-lock-banner')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Survey outline' })).toHaveCount(0);

  await page.getByTestId('unlock-questions').click();
  const dialog = page.getByTestId('confirm-dialog');
  await expect(dialog).toContainText('Edit the questions of a live survey?');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByTestId('live-question-list')).toBeVisible();

  await page.getByTestId('unlock-questions').click();
  await dialog.getByRole('button', { name: 'Yes, edit questions' }).click();
  await expect(page.getByTestId('live-question-list')).toHaveCount(0);
  await expect(page.getByTestId('live-lock-banner')).toHaveCount(0);
  const outline = page.getByRole('navigation', { name: 'Survey outline' });
  await outline.locator('button.item.q').first().click();
  const text = page.getByLabel(/question text/i).first();
  await text.click();
  await text.press('End');
  await text.pressSequentially(' (edited)');
  await expect(page.getByTestId('live-changes-notice')).toContainText('You edited questions that are live');

  // 4. Project list: Draft -> Live only; Live <-> Hold.
  await page.goto('/projects');
  const row = page.getByRole('row', { name: new RegExp(`Lock ${run}`) });
  const status = row.getByTestId('project-quick-status');
  // The live survey makes the project Live already.
  await expect(status).toHaveValue('RUNNING');
  await expect(status.locator('option')).toHaveText(['Live', 'Hold']);
  await status.selectOption('PAUSED');
  await expect(status).toHaveValue('PAUSED');

  const draftProject = await (await page.request.post('/api/projects', { data: { name: `Draft ${run}` }, headers: csrf })).json();
  await page.reload();
  // Nothing published in it yet: it stays Draft, with no Live choice (2026-12-16).
  const draftRow = page.getByRole('row', { name: new RegExp(`Draft ${run}`) });
  await expect(draftRow.getByTestId('project-quick-status')).toHaveCount(0);
  await expect(draftRow).toContainText('Draft');

  // 5. Inside the project any status can be chosen, after a confirmation.
  await page.goto(`/projects/${draftProject.id}`);
  await expect(page.getByLabel('Project status').locator('option[value="RUNNING"]')).toBeDisabled();
  await page.getByLabel('Project status').selectOption('APPROVED');
  await expect(dialog).toContainText('Change project status to Approved?');
  await dialog.getByRole('button', { name: 'Change status' }).click();
  await expect(page.getByLabel('Project status')).toHaveValue('APPROVED');
  await page.goto('/projects');
  await expect(page.getByRole('row', { name: new RegExp(`Draft ${run}`) }).getByTestId('project-quick-status')).toHaveCount(0);
});
