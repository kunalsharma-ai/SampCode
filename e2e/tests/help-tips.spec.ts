/**
 * "i" help cards: every page header, section, survey tab and question type has a neon info button
 * that explains what the feature is for, how to use it and where to use it (apps/studio/lib/help.ts).
 */
import { expect, test, type Locator, type Page } from '@playwright/test';

const run = `h${Date.now().toString(36)}`;

const shot = async (p: Page, name: string, el?: Locator) => {
  if (!process.env.SHOTS) return;
  await (el ?? p).screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

/** The pop-up is wholly inside the window. */
async function expectOnScreen(p: Page, el: Locator) {
  const box = await el.boundingBox();
  const vp = p.viewportSize();
  expect(box && vp).toBeTruthy();
  if (!box || !vp) return;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(vp.width + 0.5);
  expect(box.y + box.height).toBeLessThanOrEqual(vp.height + 0.5);
}

test('help cards explain pages, sections, tabs and question types', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Help ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin@${run}.e2e.test`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  // A dashboard section: click opens the card, Escape closes it and returns focus.
  const journeyHelp = page
    .getByTestId('dashboard-surveys')
    .getByRole('heading', { name: /Surveys/ })
    .getByRole('button', { name: 'Help' });
  await journeyHelp.click();
  const card = page.getByRole('dialog', { name: 'Surveys' });
  await expect(card).toContainText('What it is for');
  await expect(card).toContainText('How to use it');
  await expect(card).toContainText('Where and when to use it');
  await page.keyboard.press('Escape');
  await expect(card).toBeHidden();
  await expect(journeyHelp).toBeFocused();

  // Survey workspace: the page header and the open tab have their own card.
  await page.getByTestId('hero-create-survey').click();
  const dialog = page.getByRole('dialog', { name: 'Create a survey' });
  await dialog.getByLabel('Survey title').fill('Help wave 1');
  await dialog.getByRole('button', { name: 'Create survey' }).click();
  await expect(page.getByRole('heading', { name: 'Help wave 1' })).toBeVisible();

  await page.getByRole('heading', { level: 1 }).getByRole('button', { name: 'Help' }).click();
  await expect(page.getByRole('dialog', { name: 'Survey workspace' })).toBeVisible();
  await page.mouse.click(5, 5);
  await expect(page.getByRole('dialog', { name: 'Survey workspace' })).toBeHidden();

  await page.getByRole('tab', { name: 'Build' }).click();
  await page.getByRole('button', { name: 'What is this tab for?' }).click();
  await expect(page.getByRole('dialog', { name: 'Build' })).toContainText('visual questionnaire builder');
  await page.keyboard.press('Escape');

  // Question types: "New question" opens every type as a card in the middle of the screen. Resting the mouse
  // on a card shows its help and a live demo (Kunal, 2026-12-16); each card also has a small (i) for the same
  // (2026-12-26), for when "Preview on hover" is switched off.
  await page.getByTestId('new-question').click();
  const library = page.getByRole('dialog', { name: 'New question' });
  await expect(library.getByRole('heading', { name: 'More types' })).toBeVisible();
  const rows = library.getByTestId('question-type-card');
  expect(await rows.count()).toBeGreaterThan(20);
  await expect(library.getByRole('button', { name: 'Help' })).toHaveCount(await rows.count());
  await expect(library.getByRole('button', { name: /^Demo of / })).toHaveCount(0);
  await page.mouse.move(2, 2);
  await library.getByRole('button', { name: 'Add Best-Worst Scaling (MaxDiff)' }).hover();
  const typeCard = page.getByRole('dialog', { name: '31. Best-Worst Scaling (MaxDiff)' });
  await expect(typeCard).toContainText('Select best and worst options');

  // ... with a live demo of the type, run by the real survey renderer, that can be tried in the card.
  await expect(typeCard.getByTestId('type-demo-peek').locator('.zx-card')).toBeVisible();
  await expect(typeCard.getByTestId('type-demo-peek')).toContainText('Most important');
  await expectOnScreen(page, typeCard);
  await shot(page, 'type-demo-01-picker');
  await page.keyboard.press('Escape');
  await expect(typeCard).toBeHidden();
  // Escape closed only the help card; the picker stays open.
  await expect(library).toBeVisible();

  // Moving the mouse away closes it; the "More types" have one too.
  await page.mouse.move(2, 2);
  await library.getByRole('button', { name: 'Add Card sort' }).hover();
  const sortCard = page.getByRole('dialog', { name: 'Card sort' });
  await expect(sortCard.getByTestId('type-demo-peek').locator('.zx-card')).toBeVisible();
  await expectOnScreen(page, sortCard);
  await shot(page, 'type-demo-02-library');
  await page.mouse.move(2, 2);
  await expect(sortCard).toBeHidden();

  // A click adds the question straight away, without waiting for the help.
  const before = await page.getByRole('navigation', { name: 'Survey outline' }).locator('button.item.q').count();
  await library.getByRole('button', { name: 'Add Card sort' }).click();
  await expect(library).toBeHidden();
  await expect(page.getByRole('navigation', { name: 'Survey outline' }).locator('button.item.q')).toHaveCount(before + 1);
});
