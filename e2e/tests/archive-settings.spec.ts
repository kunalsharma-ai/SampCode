/**
 * Kunal 2026-12-30: no "Archived" tab on All surveys; the row's Archive button works only for Draft or Closed
 * surveys and asks first; archived surveys are listed under Settings > Archived surveys (before Operation log),
 * where an admin restores them after entering their own password (ADR 0078); a never-published draft can also be deleted permanently.
 * Kunal 2026-12-31: an archived survey cannot be opened until it is restored (plain-text names, direct URL shows a notice).
 * Set SHOTS=<folder> to also save screenshots.
 */
import { expect, test, type Page } from '@playwright/test';
import { ensureLaunchCountry } from './confirm-helper';

const run = `arc${Date.now().toString(36)}`;
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true });
};

test('archive only Draft or Closed surveys, list and restore them under Settings', async ({ page }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Archive ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  const headers = { 'x-zapx-csrf': '1' };
  const make = async (name: string) => {
    const res = await page.request.post('/api/surveys', { data: { name }, headers });
    expect(res.ok(), await res.text()).toBe(true);
    return ((await res.json()) as { id: string }).id;
  };
  await make('Draft study');
  const liveId = await make('Live study');
  await ensureLaunchCountry(page, liveId);
  const pub = await page.request.post(`/api/surveys/${liveId}/publish`, { headers });
  expect(pub.ok(), await pub.text()).toBe(true);

  // All surveys: no Archived tab any more.
  await page.goto('/surveys');
  await expect(page.getByRole('tablist', { name: 'Status' }).getByRole('tab')).toHaveText([
    'All',
    'Draft',
    'Live',
    'Hold',
    'Closed',
    'Invoicing',
  ]);
  const table = page.getByTestId('survey-table');
  // A live survey cannot be archived (nor a Hold one); a draft can.
  await expect(table.getByRole('button', { name: 'Archive Live study' })).toBeDisabled();
  await expect(table.getByRole('button', { name: 'Archive Draft study' })).toBeEnabled();

  // Archive asks first: Cancel keeps the survey.
  await table.getByRole('button', { name: 'Archive Draft study' }).click();
  const dialog = page.getByTestId('confirm-dialog');
  await expect(dialog).toContainText('Archive Draft study?');
  await shot(page, 'archive-confirm');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(table.getByText('Draft study', { exact: true })).toBeVisible();
  await table.getByRole('button', { name: 'Archive Draft study' }).click();
  await dialog.getByRole('button', { name: 'Archive survey' }).click();
  await expect(table.getByText('Draft study', { exact: true })).toHaveCount(0);

  // Closed surveys can be archived too.
  const closed = await page.request.post(`/api/surveys/${liveId}/status`, { data: { status: 'CLOSED' }, headers });
  expect(closed.ok(), await closed.text()).toBe(true);
  await page.reload();
  await page.getByTestId('survey-table').getByRole('button', { name: 'Archive Live study' }).click();
  await page.getByTestId('confirm-dialog').getByRole('button', { name: 'Archive survey' }).click();
  await expect(page.getByTestId('survey-table')).toHaveCount(0);

  // Settings > Archived surveys, just before Operation log.
  await page.getByRole('complementary', { name: 'Main' }).getByRole('link', { name: 'Settings', exact: true }).click();
  await expect(page.getByTestId('settings-nav').getByRole('link').last()).toHaveText('Operation log');
  const tabs = (await page.getByTestId('settings-nav').getByRole('link').allInnerTexts()).map((t) => t.trim());
  expect(tabs.slice(-2)).toEqual(['Archived surveys', 'Operation log']);
  await page.getByTestId('settings-nav').getByRole('link', { name: 'Archived surveys' }).click();
  await expect(page).toHaveURL(/\/settings\/archived$/);
  const archived = page.getByTestId('archived-surveys');
  await expect(archived.locator('tbody tr')).toHaveCount(2);
  // Names are plain text, not links: an archived survey opens only after it is restored.
  await expect(archived.getByRole('link')).toHaveCount(0);
  expect((await archived.getByTestId('archived-name').allInnerTexts()).sort()).toEqual(['Draft study', 'Live study']);
  await expect(page.getByTestId('archived-restore-note')).toContainText('restore it first');
  await shot(page, 'settings-archived-surveys');

  // Opening it by its address shows why and where to restore it, never the survey.
  await page.goto(`/surveys/${liveId}`);
  const notice = page.getByTestId('survey-archived');
  await expect(notice).toContainText('This survey is archived');
  await expect(page.getByRole('tab', { name: 'Build' })).toHaveCount(0);
  await shot(page, 'archived-survey-direct-url');
  await notice.getByRole('link', { name: 'Go to Archived surveys' }).click();
  await expect(page).toHaveURL(/\/settings\/archived$/);

  // Restore puts it back in All surveys with the status it had, after the admin's own password (ADR 0078).
  await archived.getByRole('button', { name: 'Restore Draft study' }).click();
  const pw = page.getByTestId('password-confirm-dialog');
  await expect(pw).toContainText('Restore Draft study?');
  await pw.getByTestId('confirm-password').fill('not-my-password');
  await pw.getByRole('button', { name: 'Restore survey' }).click();
  await expect(pw).toContainText('Your current password is incorrect');
  await shot(page, 'restore-password');
  await pw.getByTestId('confirm-password').fill('e2e-password-123');
  await pw.getByRole('button', { name: 'Restore survey' }).click();
  await expect(pw).toHaveCount(0);
  await expect(page.getByTestId('archived-notice')).toContainText('Draft study');
  await expect(archived.locator('tbody tr')).toHaveCount(1);
  // A survey that was ever published can only be restored, never deleted permanently.
  await expect(archived.getByRole('button', { name: 'Delete Live study permanently' })).toHaveCount(0);

  // A draft that was never published can be deleted permanently, after a warning.
  const scratch = await make('Scratch study');
  expect((await page.request.post(`/api/surveys/${scratch}/archive`, { headers })).ok()).toBe(true);
  await page.reload();
  await archived.getByRole('button', { name: 'Delete Scratch study permanently' }).click();
  await expect(pw).toContainText('cannot be restored');
  await pw.getByTestId('confirm-password').fill('e2e-password-123');
  await shot(page, 'delete-permanently-password');
  await pw.getByRole('button', { name: 'Delete permanently' }).click();
  await expect(page.getByTestId('archived-notice')).toContainText('Scratch study was deleted permanently');
  await expect(archived.getByText('Scratch study', { exact: true })).toHaveCount(0);
  expect((await page.request.get(`/api/surveys/${scratch}`)).status()).toBe(404);

  // Restored Live study (it was Closed) comes back to All surveys as Closed and opens again.
  await archived.getByRole('button', { name: 'Restore Live study' }).click();
  await pw.getByTestId('confirm-password').fill('e2e-password-123');
  await pw.getByRole('button', { name: 'Restore survey' }).click();
  await expect(page.getByTestId('archived-notice')).toContainText('Live study');

  await page.goto('/surveys');
  const all = page.getByTestId('survey-table');
  await expect(all.getByText('Draft study', { exact: true })).toBeVisible();
  await expect(all.locator('tr', { hasText: 'Live study' }).locator('.badge.closed')).toBeVisible();
  await page.goto(`/surveys/${liveId}`);
  await expect(page.getByTestId('survey-archived')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: /Live study/ }).first()).toBeVisible();

  // The old dashboard link (?archived=1) opens the Settings list.
  await page.goto('/surveys?archived=1');
  await expect(page).toHaveURL(/\/settings\/archived$/);
});
