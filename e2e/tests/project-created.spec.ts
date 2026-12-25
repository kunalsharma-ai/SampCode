/**
 * "New project" acknowledgement (client feedback 2026-12-11): after "Create project" a dialog in the
 * centre of the screen confirms the project was created, then opens the project's setup page on its
 * own, where the next step (add the first survey, then its questions) is shown and focused.
 */
import { expect, test } from '@playwright/test';

const run = `pc${Date.now().toString(36)}`;

test('creating a project shows a centred acknowledgement and opens its setup', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E PC ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`e2e-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Projects' })).toBeVisible();

  // Issue #141: the New project form is on the dashboard only.
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'New project' })).toBeVisible();
  await page.getByLabel('Name').fill('Acknowledged study');
  await page.getByRole('button', { name: 'Create project' }).click();

  const dialog = page.getByTestId('project-created-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('heading', { name: 'Project created' })).toBeVisible();
  await expect(dialog).toContainText('Acknowledged study is ready');
  await expect(dialog.getByRole('button', { name: 'Set up project now' })).toBeFocused();

  // The dialog sits in the middle of the screen.
  const box = (await dialog.boundingBox())!;
  const view = page.viewportSize()!;
  expect(Math.abs(box.x + box.width / 2 - view.width / 2)).toBeLessThan(20);
  expect(Math.abs(box.y + box.height / 2 - view.height / 2)).toBeLessThan(20);

  // With no click it opens the project's setup by itself after a short countdown.
  await expect(page).toHaveURL(/\/projects\/[^/?]+\?setup=1$/, { timeout: 10_000 });
  await expect(page.getByRole('heading', { level: 1, name: 'Acknowledged study' })).toBeVisible();
  await expect(page.getByTestId('project-setup-next')).toContainText('Next step: add your first survey');
  await expect(page.getByPlaceholder('New survey name')).toBeFocused();

  // Adding the survey opens the builder for its questions.
  await page.getByPlaceholder('New survey name').fill('First wave');
  await page.getByRole('button', { name: 'Create survey' }).click();
  await expect(page.getByRole('heading', { name: 'First wave' })).toBeVisible();
});
