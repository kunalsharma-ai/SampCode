/**
 * Greetings (Kunal 2026-12-31, ADR 0095): the first-visit welcome after signing up, the dashboard's daily line,
 * the greeting manager (Settings > Greetings) with its preview, a member's own choices, and the survey-created strip.
 * Automated browsers normally get no greetings; this spec asks for them (localStorage flag).
 */
import { expect, test } from '@playwright/test';

const run = Date.now().toString(36);

test('greetings: first visit, manager, preview, own choices and survey strip', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => localStorage.setItem('sampcode.greetings.allowAutomated', '1'));
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Greetings ${run}`);
  await page.getByLabel('Your name').fill('Gita Greeter');
  await page.getByLabel('Email').fill(`greet-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();

  // First visit: the full-screen welcome with real facts, a next step and keyboard dismissal.
  const stage = page.getByTestId('welcome-intro');
  await expect(stage).toBeVisible();
  await expect(stage).toHaveAttribute('data-category', 'first_time');
  // One of the first-visit messages names the organization instead of the person (library first-3), picked at random.
  await expect(stage.getByRole('heading', { level: 1 })).toContainText(/Gita|E2E Greetings/);
  await expect(page.getByTestId('intro-skip')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(stage).toHaveCount(0);

  // The dashboard greets inline (time of day + a line of the day).
  await expect(page.getByTestId('dashboard-greeting')).toContainText('Gita');
  await expect(page.getByTestId('dashboard-greeting-line')).toBeVisible();

  // Greeting manager: switch a kind off, add a message, preview it as a card, save.
  await page.goto('/settings/greetings');
  await expect(page.getByTestId('greetings-manager')).toBeVisible();
  await expect(page.getByTestId('greetings-save')).toBeDisabled();
  await page.getByTestId('greeting-cat-plan-on').click();
  await page.getByTestId('greeting-add-message').click();
  await page.getByTestId('greeting-msg-title').fill('Hello {name}, quotas first!');
  await page.getByTestId('greeting-msg-add').click();
  await expect(page.getByTestId('greeting-own-message')).toContainText('Hello {name}, quotas first!');
  await page.getByTestId('greeting-own-message').getByRole('button', { name: 'Preview: Hello {name}, quotas first!' }).click();
  const card = page.getByTestId('greeting-card');
  await expect(card).toContainText('Hello Gita, quotas first!');
  await expect(card).toHaveAttribute('role', 'status');
  await page.getByTestId('greeting-close').click();
  await expect(card).toHaveCount(0);
  await page.getByTestId('greetings-save').click();
  await expect(page.getByText('Greetings saved')).toBeVisible();
  await page.reload();
  await expect(page.getByTestId('greeting-cat-plan-on')).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByTestId('greeting-own-message')).toHaveCount(1);

  // Full-screen preview of a milestone: badge, Escape closes it.
  await page.getByTestId('greeting-preview-achievement').click();
  await expect(stage).toHaveAttribute('data-category', 'achievement');
  await expect(page.getByTestId('greeting-badge')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(stage).toHaveCount(0);

  // Own choices: light greetings and sounds, saved to the account.
  await page.goto('/settings/appearance');
  const prefs = page.getByTestId('greeting-prefs');
  await prefs.getByRole('radio', { name: 'Light' }).click();
  await page.getByTestId('greeting-sound').click();
  await expect(page.getByTestId('greeting-volume')).toBeVisible();
  await expect(prefs.getByText('Saved to your account.')).toBeVisible();
  const saved = await page.request.get('/api/me/greetings');
  expect((await saved.json()).prefs).toMatchObject({ level: 'light', sound: true });

  // A new survey from the Create survey dialog opens with the "first survey" strip.
  await page.goto('/surveys');
  await page.getByTestId('quick-create').click();
  await page.getByTestId('quick-new-survey').click();
  const dialog = page.getByRole('dialog', { name: 'Create a survey' });
  await dialog.getByLabel('Survey title').fill('Greeting study');
  await dialog.getByRole('button', { name: 'Create survey' }).click();
  const strip = page.getByTestId('greeting-ribbon');
  await expect(strip).toContainText('Your first survey is born!');
  await page.getByTestId('greeting-ribbon-close').click();
  await expect(strip).toHaveCount(0);
});
