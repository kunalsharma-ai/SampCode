/**
 * Issue #139: on the question bank's "Saved surveys" tab, each card has "Start a survey from it" and a red trash
 * icon in one row (no "Remove" text button). Hovering the icon shows a "Remove" tooltip, and clicking it still
 * removes the survey after the confirm dialog. The row stays on one line down to phone width.
 */
import { expect, test, type Page } from '@playwright/test';

const run = `lri${Date.now().toString(36)}`;
const csrf = { 'x-zapx-csrf': '1' };
const shot = async (p: Page, name: string) => {
  if (!process.env.SHOTS) return;
  await p.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

const definition = {
  schemaVersion: 1,
  title: 'Saved snack study',
  pages: [{ id: 'P1', questions: [{ type: 'open', id: 'Q1', text: 'Anything else?' }] }],
};

test('saved survey cards: trash icon beside "Start a survey from it", with a Remove tooltip', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Bank remove ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  for (const name of ['Snack study', 'Drinks study']) {
    const res = await page.request.post('/api/library', { data: { kind: 'SURVEY', name, content: definition }, headers: csrf });
    expect(res.ok()).toBe(true);
  }

  await page.goto('/library');
  await page.getByRole('tab', { name: 'Saved surveys' }).click();
  const card = page.locator('article', { has: page.getByRole('heading', { name: 'Snack study' }) });
  const start = card.getByRole('button', { name: 'Start a survey from it' });
  const trash = card.getByRole('button', { name: 'Remove Snack study' });
  await expect(start).toBeVisible();
  await expect(trash).toBeVisible();
  // Icon only: no "Remove" text on the button.
  await expect(trash).toHaveText('');
  // Keeps the red danger colour.
  const color = await trash.evaluate((el) => getComputedStyle(el).color);
  const [r, g, b] = (color.match(/\d+/g) ?? []).map(Number);
  expect(r).toBeGreaterThan(g! + 40);
  expect(r).toBeGreaterThan(b! + 40);

  // Same row, vertically centred together, at desktop, tablet and phone widths.
  for (const width of [1440, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    // All positions from one moment: the page still slides in, so boxes read one after another can differ by a few px.
    const [s, t, cardBox] = await card.evaluate((el) => {
      const box = (node: Element) => {
        const { x, y, width, height } = node.getBoundingClientRect();
        return { x, y, width, height };
      };
      const [startButton, trashButton] = el.querySelectorAll('.library-card-actions button');
      return [box(startButton!), box(trashButton!), box(el)] as const;
    });
    expect(Math.abs(s.y + s.height / 2 - (t.y + t.height / 2)), `aligned at ${width}px`).toBeLessThan(2);
    expect(t.x, `trash right of start at ${width}px`).toBeGreaterThan(s.x + s.width - 1);
    expect(t.x + t.width, `trash inside the card at ${width}px`).toBeLessThanOrEqual(cardBox.x + cardBox.width + 1);
  }
  await page.setViewportSize({ width: 1440, height: 900 });

  // Tooltip on hover.
  await trash.hover();
  await expect
    .poll(() => trash.evaluate((el) => [getComputedStyle(el, '::after').content, getComputedStyle(el, '::after').opacity].join('|')))
    .toBe('"Remove"|1');
  await shot(page, 'library-remove-icon-hover');

  // Removing still works (confirm dialog first).
  await trash.click();
  const confirm = page.getByRole('alertdialog').or(page.getByRole('dialog'));
  await expect(confirm).toContainText('Remove "Snack study" from the question bank?');
  await confirm.getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByRole('heading', { name: 'Snack study' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Drinks study' })).toBeVisible();
});
