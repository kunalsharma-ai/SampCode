/**
 * Issue #144: no survey folders. Surveys are created from the Create survey dialog (dashboard or All surveys),
 * and each survey's vendors and member access are in its "Vendors & redirects" tab, shown once it is published.
 */
import { expect, type Page } from '@playwright/test';

/** Creates a survey from the dashboard's New survey button and waits for its builder. */
export async function createSurvey(page: Page, name: string, opts: { client?: string } = {}) {
  await page.goto('/');
  await page.getByTestId('dashboard-new-survey').click();
  const dialog = page.getByRole('dialog', { name: 'Create a survey' });
  await expect(dialog.getByTestId('create-survey-client')).toBeEnabled();
  await dialog.getByTestId('create-survey-client').selectOption({ label: opts.client ?? 'No client' });
  await dialog.getByLabel('Survey title').fill(name);
  await dialog.getByRole('button', { name: 'Create survey' }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  return new URL(page.url()).pathname.split('/').pop()!;
}

/** Opens the survey's Vendors & redirects tab. */
export async function openVendors(page: Page) {
  await page.getByRole('tab', { name: 'Vendors & redirects' }).click();
  await expect(page.getByTestId('survey-vendors')).toBeVisible();
}
