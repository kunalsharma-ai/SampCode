import type { Page } from '@playwright/test';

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
 * A published survey's Build tab is a view-only question list (2026-12-16). Specs that edit a live
 * survey's questions click "Edit questions" and confirm, as a person would.
 */
export async function unlockLiveQuestions(page: Page): Promise<void> {
  await page.getByTestId('unlock-questions').click();
  await page.getByTestId('confirm-dialog').getByRole('button', { name: 'Yes, edit questions' }).click();
  await page.getByTestId('live-lock-banner').waitFor({ state: 'detached' });
}
