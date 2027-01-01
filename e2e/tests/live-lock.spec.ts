/**
 * Live survey lock and quick project status (Kunal, 2026-12-16).
 * - The test link opens the questions before the first publish (no more "This survey is not available").
 * - Once published, the questions are locked: Build, JSON, Programmer, AI & import and Design are hidden
 *   (Kunal, 2026-12-26) and the view-only question list opens in Share & manage. "Edit questions" asks
 *   first and brings the tabs back; edits to questions that are live are called out until the next publish.
 * - A published survey's status goes Live <-> Hold from All surveys (issue #144: the project list and page are gone).
 */
import { expect, test } from '@playwright/test';
import { ensureLaunchCountry } from './confirm-helper';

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
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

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

  // 3. After publishing: the editing tabs are hidden, the list is view only, and editing asks first.
  await ensureLaunchCountry(page, survey.id);
  expect((await page.request.post(`/api/surveys/${survey.id}/publish`, { headers: csrf })).ok()).toBe(true);
  await page.reload();
  const tabs = page.getByRole('tablist', { name: 'Survey sections' });
  const editingTabs = ['Build', 'JSON', 'Programmer', 'AI & import', 'Design'];
  // Round 2 (Kunal 2026-12-31): a published survey opens on its Overview dashboard.
  await expect(tabs.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('survey-overview')).toBeVisible();
  for (const name of editingTabs) await expect(tabs.getByRole('tab', { name, exact: true })).toHaveCount(0);
  await expect(tabs.getByRole('tab', { name: 'Languages' })).toBeVisible();
  await expect(tabs.getByRole('tab', { name: 'Analysis' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Survey outline' })).toHaveCount(0);
  await tabs.getByRole('tab', { name: 'Share & manage' }).click();
  await page.getByTestId('view-live-questions').click();
  await expect(page.getByTestId('live-question-list')).toBeVisible();

  // A link to a hidden tab opens the Overview instead.
  await page.goto(`/surveys/${survey.id}?tab=design`);
  await expect(tabs.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true');

  // Other tabs say why the editing tabs are gone, with Edit questions.
  await tabs.getByRole('tab', { name: 'QA lab' }).click();
  await expect(page.getByTestId('live-lock-banner')).toContainText('Build, JSON, Programmer, AI & import and Design are hidden');
  await page.getByTestId('unlock-questions').click();
  const dialog = page.getByTestId('confirm-dialog');
  await expect(dialog).toContainText('Edit the questions of a live survey?');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  for (const name of editingTabs) await expect(tabs.getByRole('tab', { name, exact: true })).toHaveCount(0);

  await page.getByTestId('unlock-questions').click();
  await dialog.getByRole('button', { name: 'Yes, edit questions' }).click();
  await expect(tabs.getByRole('tab', { name: 'Build', exact: true })).toHaveAttribute('aria-selected', 'true');
  for (const name of editingTabs) await expect(tabs.getByRole('tab', { name, exact: true })).toBeVisible();
  await expect(page.getByTestId('live-question-list')).toHaveCount(0);
  await expect(page.getByTestId('live-lock-banner')).toHaveCount(0);
  const outline = page.getByRole('navigation', { name: 'Survey outline' });
  await outline.locator('button.item.q').first().click();
  const text = page.getByLabel(/question text/i).first();
  await text.click();
  await text.press('End');
  await text.pressSequentially(' (edited)');
  await expect(page.getByTestId('live-changes-notice')).toContainText('You edited questions that are live');

  // 4. Issue #144: no project list. A published survey goes Live <-> Hold from All surveys; a draft has no choice.
  await page.goto('/surveys');
  const row = page.getByTestId('survey-table').getByRole('row', { name: /Lock survey/ });
  const status = row.getByTestId('survey-quick-status');
  await expect(status).toHaveValue('LIVE');
  await expect(status.locator('option')).toHaveText(['Live', 'Hold']);
  await status.selectOption('PAUSED');
  await expect(status).toHaveValue('PAUSED');

  await page.request.post('/api/surveys', { data: { name: `Draft ${run}` }, headers: csrf });
  await page.reload();
  const draftRow = page.getByTestId('survey-table').getByRole('row', { name: new RegExp(`Draft ${run}`) });
  await expect(draftRow.getByTestId('survey-quick-status')).toHaveCount(0);
  await expect(draftRow).toContainText('Draft');
});
