/**
 * Issue #133: surveys and projects share one pane (All surveys). There is no separate Projects entry in the
 * menu; /projects shows the same page. A published survey goes Live / Hold from the list, "Customize" adds
 * optional columns (client, category, completes against the target, terminations, quota full, incidence
 * rate) and remembers them. Issue #141 took the New project form off this page (surveys are filed by client).
 * Set SHOTS=<folder> to also save screenshots.
 */
import { expect, test, type Page } from '@playwright/test';
import { ensureLaunchCountry } from './confirm-helper';

const run = `sp${Date.now().toString(36)}`;
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};
const definition = {
  schemaVersion: 1,
  title: 'One page',
  pages: [{ id: 'P1', questions: [{ id: 'Q1', type: 'numeric', text: 'How old are you?', min: 0, max: 120 }] }],
};

test('one pane for surveys and projects with status, customize and new project', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E One pane ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  const headers = { 'x-zapx-csrf': '1' };
  const call = async (path: string, data: unknown, method: 'post' | 'put' = 'post') => {
    const res = await page.request[method](`/api${path}`, { data, headers });
    expect(res.ok(), `${path}: ${await res.text()}`).toBe(true);
    return res.json();
  };
  const client = await call('/companies', { kind: 'CLIENT', name: 'Acme Health' });
  const project = await call('/projects', { name: 'Cardio tracker', clientId: client.id, category: 'HEALTHCARE' });
  const live = await call(`/projects/${project.id}/surveys`, { name: 'Cardio wave 1' });
  await call(`/surveys/${live.id}/draft`, { definition }, 'put');
  await ensureLaunchCountry(page, live.id);
  await call(`/surveys/${live.id}/publish`, {});
  // The completes needed, as asked after publishing (Kunal, 2026-12-24).
  await call(`/surveys/${live.id}/target`, { targetCompletes: 100 }, 'put');
  await call(`/projects/${project.id}/surveys`, { name: 'Cardio wave 2' });

  // One menu entry; /projects is the same page.
  const nav = page.getByRole('navigation').first();
  await expect(page.getByRole('link', { name: 'Projects', exact: true })).toHaveCount(0);
  await page.goto('/projects');
  await expect(page.getByRole('heading', { level: 1, name: 'All surveys' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'All surveys' })).toHaveAttribute('aria-current', 'page');
  const table = page.getByTestId('survey-table');
  await expect(table).toContainText('Cardio wave 1');
  // Issue #141: rows show the client, not a project folder.
  await expect(page.getByRole('row', { name: /Cardio wave 1/ }).getByTestId('survey-client')).toHaveText('Acme Health');

  // Default view: no extra columns.
  await expect(table.getByRole('columnheader', { name: 'Incidence rate' })).toHaveCount(0);

  // Status from the list: the published survey goes on Hold and back; a draft has no choice.
  const liveRow = page.getByRole('row', { name: /Cardio wave 1/ });
  const status = liveRow.getByTestId('survey-quick-status');
  await expect(status).toHaveValue('LIVE');
  await expect(status.locator('option')).toHaveText(['Live', 'Hold']);
  await status.selectOption('PAUSED');
  await expect(status).toHaveValue('PAUSED');
  expect((await (await page.request.get(`/api/surveys/${live.id}`)).json()).status).toBe('PAUSED');
  await page.getByRole('tab', { name: 'Hold' }).click();
  await expect(table).toContainText('Cardio wave 1');
  await expect(table).not.toContainText('Cardio wave 2');
  await page.getByRole('tab', { name: 'All', exact: true }).click();
  await liveRow.getByTestId('survey-quick-status').selectOption('LIVE');
  await expect(liveRow.getByTestId('survey-quick-status')).toHaveValue('LIVE');
  const draftRow = page.getByRole('row', { name: /Cardio wave 2/ });
  await expect(draftRow.getByTestId('survey-quick-status')).toHaveCount(0);
  await expect(draftRow).toContainText('Draft');

  // Customize: tick extra columns; they stay after a reload; back to the default view.
  await page.getByTestId('customize-columns').click();
  const menu = page.getByRole('group', { name: 'Extra columns' });
  for (const c of ['Client', 'Category', 'Completes / target', 'Terminations', 'Quota full', 'Incidence rate'])
    await menu.getByLabel(c, { exact: true }).check();
  await shot(page, 'surveys-customize-menu');
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(liveRow.locator('td[data-label="Client"]')).toHaveText('Acme Health');
  await expect(liveRow.locator('td[data-label="Category"]')).toHaveText('Healthcare');
  await expect(liveRow.locator('td[data-label="Completes / target"]')).toHaveText('0/100');
  await expect(liveRow.locator('td[data-label="Terminations"]')).toHaveText('0');
  await expect(liveRow.locator('td[data-label="Quota full"]')).toHaveText('0');
  await expect(liveRow.locator('td[data-label="Incidence rate"]')).toHaveText('—');
  // Kunal 2026-12-28: the link cell has the copy and open buttons only, no link text.
  const linkCell = liveRow.locator('td[data-label="Survey link"]');
  await expect(linkCell.getByRole('link', { name: /^Open / })).toBeVisible();
  await expect(linkCell).toHaveText('');
  await shot(page, 'surveys-extra-columns');
  await page.reload();
  await expect(page.getByTestId('survey-table').getByRole('columnheader', { name: 'Incidence rate' })).toBeVisible();
  await page.getByTestId('customize-columns').click();
  await page.getByRole('button', { name: 'Back to the default view' }).click();
  await expect(page.getByTestId('survey-table').getByRole('columnheader', { name: 'Incidence rate' })).toHaveCount(0);
  await page.keyboard.press('Escape');

  // Issue #141: no New project button or form on the page any more.
  await expect(page.getByTestId('new-project')).toHaveCount(0);
  await expect(page.getByTestId('new-project-form')).toHaveCount(0);

  // Issue #144: publish information on every row.
  await expect(liveRow.getByTestId('survey-publish-info')).toContainText('Version 1');
  await expect(draftRow.getByTestId('survey-publish-info')).toHaveText('Not published yet');

  // The survey's Vendors & redirects tab (no project page any more) shows and changes the category.
  await page.goto(`/surveys/${live.id}?tab=vendors`);
  await expect(page.getByLabel('Survey category')).toHaveValue('HEALTHCARE');
  await page.getByLabel('Survey category').selectOption('B2B');
  await expect
    .poll(async () => ((await (await page.request.get(`/api/projects/${project.id}`)).json()) as { category: string }).category)
    .toBe('B2B');
});
