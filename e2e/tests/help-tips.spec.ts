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
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Projects' })).toBeVisible();

  // A dashboard section: click opens the card, Escape closes it and returns focus.
  const journeyHelp = page.getByRole('heading', { name: /Survey journey/ }).getByRole('button', { name: 'Help' });
  await journeyHelp.click();
  const card = page.getByRole('dialog', { name: 'Survey journey' });
  await expect(card).toContainText('What it is for');
  await expect(card).toContainText('How to use it');
  await expect(card).toContainText('Where and when to use it');
  await page.keyboard.press('Escape');
  await expect(card).toBeHidden();
  await expect(journeyHelp).toBeFocused();

  // Survey workspace: the page header and the open tab have their own card.
  await page.getByTestId('hero-create-survey').click();
  const dialog = page.getByRole('dialog', { name: 'Create a survey' });
  await dialog.getByLabel('New project title').fill('Help tracker');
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

  // Question types: the card follows the library type chosen for the next question.
  await page.getByLabel('New question type').selectOption('lib:maxdiff');
  await page.getByRole('button', { name: 'Help', description: 'About 31. Best-Worst Scaling (MaxDiff)' }).click();
  await expect(page.getByRole('dialog', { name: '31. Best-Worst Scaling (MaxDiff)' })).toContainText('Select best and worst options');

  // ... with a live demo of the type, run by the real survey renderer, that can be tried in the card.
  const typeCard = page.getByRole('dialog', { name: '31. Best-Worst Scaling (MaxDiff)' });
  await expect(typeCard.getByTestId('type-demo-peek').locator('.zx-card')).toBeVisible();
  await expect(typeCard.getByTestId('type-demo-peek')).toContainText('Most important');
  await shot(page, 'type-demo-01-picker', typeCard);
  await page.keyboard.press('Escape');
  await expect(typeCard).toBeHidden();

  // Mouse hover alone opens it, and the card stays inside the screen.
  await page.getByLabel('New question type').selectOption('lib:single');
  const pickerInfo = page.getByRole('button', { name: 'Help', description: /^About \d+\. / });
  await page.mouse.move(2, 2);
  await pickerInfo.hover();
  const hoverCard = page.getByRole('dialog').filter({ has: page.getByTestId('type-demo-peek') });
  await expect(hoverCard.getByTestId('type-demo-peek').locator('.zx-card')).toBeVisible();
  await expectOnScreen(page, hoverCard);
  await page.mouse.move(2, 2);
  await expect(hoverCard).toBeHidden();

  // Every type in the question library has the (i) with a demo, the "More types" too.
  await page.getByRole('button', { name: 'Question library' }).click();
  const library = page.getByRole('dialog', { name: 'Question library' });
  await expect(library.getByRole('heading', { name: 'More types' })).toBeVisible();
  const rows = library.locator('tbody tr');
  expect(await library.getByRole('button', { name: 'Help' }).count()).toBe(await rows.count());
  const cardSort = rows.filter({ hasText: 'Card sort' });
  await cardSort.getByRole('button', { name: 'Help' }).hover();
  const sortCard = page.getByRole('dialog', { name: 'Card sort' });
  await expect(sortCard.getByTestId('type-demo-peek').locator('.zx-card')).toBeVisible();
  await expectOnScreen(page, sortCard);
  await shot(page, 'type-demo-02-library');

  // Touch screens (a tap is a click; hover is ignored for touch): it opens, sized to the phone.
  await page.mouse.move(2, 2);
  await page.setViewportSize({ width: 390, height: 760 });
  await rows.first().getByRole('button', { name: 'Help' }).click();
  const tapCard = page.getByRole('dialog').filter({ has: page.getByTestId('type-demo-peek') });
  await expect(tapCard.getByTestId('type-demo-peek').locator('.zx-card')).toBeVisible();
  await expectOnScreen(page, tapCard);
  await shot(page, 'type-demo-03-phone');
});
