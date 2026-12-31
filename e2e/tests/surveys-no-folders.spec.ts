/**
 * Issue #144: no survey folders. The dashboard lists surveys (no project list or New project form), every
 * survey has its own Vendors & redirects tab, a copy is a survey of its own, the lists show publish
 * information and the top-bar search finds surveys only.
 * Set SHOTS=<folder> to also save screenshots.
 */
import { expect, test, type Page } from '@playwright/test';
import { createSurvey } from './survey-helper';
import { ensureLaunchCountry } from './confirm-helper';

const run = `nf${Date.now().toString(36)}`;
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};
const definition = {
  schemaVersion: 1,
  title: 'No folders',
  pages: [{ id: 'P1', questions: [{ id: 'Q1', type: 'numeric', text: 'How old are you?', min: 0, max: 120 }] }],
};

test('surveys without folders: dashboard list, own vendors tab, own copy, publish information', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E No folders ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  // Dashboard: no project list, no New project form, no Projects number.
  await expect(page.getByRole('heading', { name: 'New project' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Create project' })).toHaveCount(0);
  await expect(page.getByTestId('kpi-projects')).toHaveCount(0);
  await expect(page.getByTestId('band-surveys')).toContainText('Total surveys');

  const id = await createSurvey(page, `Wave ${run}`);
  // The survey's address bar trail has no project folder.
  await expect(page.getByRole('link', { name: 'Project', exact: true })).toHaveCount(0);
  // Kunal 2026-12-30: a draft has no Share & manage or Vendors & redirects tab. It opens on Build, and its
  // test link, survey access, template, copy and delete are under Draft tools in QA lab.
  const tabs = page.getByRole('tablist', { name: 'Survey sections' });
  await expect(tabs.getByRole('tab', { name: 'Build' })).toHaveAttribute('aria-selected', 'true');
  await expect(tabs.getByRole('tab', { name: 'Share & manage' })).toHaveCount(0);
  await expect(tabs.getByRole('tab', { name: 'Vendors & redirects' })).toHaveCount(0);
  await tabs.getByRole('tab', { name: 'QA lab' }).click();
  const draftTools = page.getByTestId('draft-tools');
  await expect(draftTools.getByRole('heading', { name: 'Draft tools' })).toBeVisible();
  await expect(draftTools.getByTestId('open-test-link')).toHaveAttribute('href', /test=/);
  await expect(draftTools.getByRole('heading', { name: 'Survey access' })).toBeVisible();
  await expect(draftTools.getByRole('button', { name: 'Delete' })).toBeVisible();
  await shot(page, 'draft-tools');
  // An old link to a hidden tab says when it opens.
  await page.goto(`/surveys/${id}?tab=vendors`);
  await expect(page.getByTestId('tab-after-publish')).toContainText('Vendors & redirects opens once the survey is published');

  const headers = { 'x-zapx-csrf': '1' };
  expect((await page.request.put(`/api/surveys/${id}/draft`, { data: { definition }, headers })).ok()).toBe(true);
  await ensureLaunchCountry(page, id);
  expect((await page.request.post(`/api/surveys/${id}/publish`, { headers })).ok()).toBe(true);
  // Once published, both tabs appear. The survey's own redirect defaults stay hidden: end links come from
  // the Companies page vendor details.
  await page.goto(`/surveys/${id}?tab=vendors`);
  await expect(page.getByTestId('survey-vendors')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Sample vendors' })).toBeVisible();
  // Kunal 2026-12-31: the Survey access card is not on Vendors & redirects.
  await expect(page.getByRole('heading', { name: 'Survey access' })).toHaveCount(0);
  await expect(page.getByTestId('vendors-shared-note')).toHaveCount(0);
  await expect(page.getByTestId('end-links-from-companies')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Survey redirect defaults' })).toHaveCount(0);
  await expect(tabs.getByRole('tab', { name: 'Share & manage' })).toBeVisible();
  await page.getByRole('tab', { name: 'QA lab' }).click();
  await expect(page.getByTestId('draft-tools')).toHaveCount(0);
  await shot(page, 'survey-vendors-tab');

  // All surveys: publish information per row; a copy is its own survey (not in a shared folder).
  await page.goto('/surveys');
  const row = page
    .getByTestId('survey-table')
    .getByRole('row', { name: new RegExp(`Wave ${run}`) })
    .first();
  await expect(row.getByTestId('survey-publish-info')).toContainText('Version 1');
  await row.getByRole('button', { name: `Copy survey Wave ${run}` }).click();
  await page.getByTestId('copy-survey-dialog').getByRole('button', { name: 'Copy survey', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: `Wave ${run} (copy)` })).toBeVisible();
  // The copy is a draft: no Vendors & redirects tab until it is published.
  await expect(page.getByRole('tab', { name: 'Vendors & redirects' })).toHaveCount(0);
  await page.goto('/surveys');
  await expect(
    page
      .getByTestId('survey-table')
      .getByRole('row', { name: new RegExp(`Wave ${run} \\(copy\\)`) })
      .getByTestId('survey-publish-info'),
  ).toHaveText('Not published yet');
  await shot(page, 'all-surveys-publish-info');

  // Dashboard lists the surveys with their publish information.
  await page.goto('/');
  const dash = page.getByTestId('dashboard-surveys');
  const original = dash.getByRole('row').filter({ has: page.getByRole('link', { name: `Wave ${run}`, exact: true }) });
  await expect(original.getByTestId('survey-publish-info')).toContainText('Version 1');
  await shot(page, 'dashboard-surveys');

  // Top-bar search: surveys only.
  await page.getByRole('combobox', { name: 'Search all surveys' }).fill(run);
  await expect(page.getByRole('option', { name: new RegExp(`Wave ${run}`) }).first()).toBeVisible();
  await expect(page.getByRole('option', { name: /Project/ })).toHaveCount(0);
});
