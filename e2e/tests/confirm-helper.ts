import { expect, type Page } from '@playwright/test';

/**
 * The studio asks before destructive actions with its own confirm dialog
 * (components/neon/ConfirmDialog.tsx), not window.confirm. Specs that only need to get past it call
 * this once: whenever the dialog shows, its confirm button is pressed before Playwright's next action
 * or assertion. confirm-dialog.spec.ts tests the dialog itself (cancel, Escape, focus).
 */
export async function autoConfirm(page: Page): Promise<void> {
  const dialog = page.getByTestId('confirm-dialog');
  await page.addLocatorHandler(dialog, async (d) => {
    await d.locator('.nx-confirm-actions button').last().click();
  });
}

/**
 * A published survey's questions are locked (2026-12-16), and Build, JSON, Programmer, AI & import and
 * Design are hidden (2026-12-26). Specs that edit a live survey's questions click "Edit questions" and
 * confirm, as a person would; that brings the tabs back and opens Build.
 */
export async function unlockLiveQuestions(page: Page): Promise<void> {
  await page.getByTestId('unlock-questions').click();
  await page.getByTestId('confirm-dialog').getByRole('button', { name: 'Yes, edit questions' }).click();
  await page.getByTestId('live-lock-banner').waitFor({ state: 'detached' });
  await expect(page.getByRole('tab', { name: 'Build' })).toHaveAttribute('aria-selected', 'true');
}

/**
 * Distribution, Interviewers, Quality & fieldwork, Quotas & data and Analysis show once the survey
 * is published (Kunal, 2026-12-16). Specs that use them on a new survey save the draft, publish it through
 * the API and reload the survey page.
 */
export async function publishForFieldworkTabs(page: Page): Promise<void> {
  const save = page.getByRole('button', { name: 'Save draft' });
  if (await save.isVisible()) await save.click();
  await expect(page.getByTestId('autosave-state')).not.toHaveText(/Unsaved|Saving/);
  const id = new URL(page.url()).pathname.split('/')[2];
  const res = await page.request.post(`/api/surveys/${id}/publish`, { headers: { 'x-zapx-csrf': '1' } });
  if (!res.ok()) throw new Error(`Publishing ${id} failed: ${res.status()} ${await res.text()}`);
  await page.reload();
  await page.getByRole('tab', { name: 'Distribution' }).waitFor();
}

/**
 * Kunal 2026-12-26: the first publish asks whether the survey is launched online or as a phone
 * survey. Specs that publish through the Publish button call this before it to launch online.
 * phone-app.spec.ts tests the choice itself.
 */
export async function autoLaunchOnline(page: Page): Promise<void> {
  await page.addLocatorHandler(page.getByTestId('launch-mode-dialog'), async (d) => {
    await d.getByTestId('launch-online').check();
    await d.getByTestId('launch-confirm').click();
  });
}
