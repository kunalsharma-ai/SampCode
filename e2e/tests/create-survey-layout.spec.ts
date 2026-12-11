/**
 * Create-survey dialog layout (client feedback 2026-12-11): with "+ New project…" (which adds the New project
 * title field) and "Use a template", every template card grows to fit its category line, name, description and
 * tags. No two cards overlap, nothing spills out of a card, and the dialog never scrolls sideways, at every
 * common screen width and at short and tall window heights.
 */
import { expect, test, type Locator } from '@playwright/test';

const run = `csl${Date.now().toString(36)}`;

/** Cards that overlap each other, and card contents that stick out of their card. */
function cardProblems(list: Locator) {
  return list.evaluate((root) => {
    const problems: string[] = [];
    const name = (e: Element) => `"${(e.querySelector('strong')?.textContent || e.textContent || '').trim().slice(0, 30)}"`;
    const cards = [...root.querySelectorAll('[role="radio"]')];
    const boxes = cards.map((c) => c.getBoundingClientRect());
    cards.forEach((card, i) => {
      const box = boxes[i]!;
      for (let j = i + 1; j < cards.length; j++) {
        const o = boxes[j]!;
        if (box.left < o.right - 1 && o.left < box.right - 1 && box.top < o.bottom - 1 && o.top < box.bottom - 1)
          problems.push(`${name(card)} overlaps ${name(cards[j]!)}`);
      }
      for (const el of card.querySelectorAll('span, strong')) {
        const r = el.getBoundingClientRect();
        if (!r.width) continue;
        if (r.bottom > box.bottom + 1 || r.top < box.top - 1 || r.right > box.right + 1 || r.left < box.left - 1)
          problems.push(`${el.textContent?.trim().slice(0, 30)} sticks out of ${name(card)}`);
      }
    });
    const dialog = root.closest('[role="dialog"]')!;
    if (dialog.scrollWidth > dialog.clientWidth + 1) problems.push(`the dialog scrolls sideways (${dialog.scrollWidth}px)`);
    if (document.documentElement.scrollWidth > window.innerWidth + 1) problems.push('the page scrolls sideways');
    return problems;
  });
}

test('template cards in the create-survey dialog fit their content at every size', async ({ page }) => {
  test.setTimeout(150_000);
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Create layout ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Projects' })).toBeVisible();
  // One existing project, so the project list has a choice and "+ New project…" must be picked on purpose.
  const res = await page.request.post('/api/projects', { data: { name: 'Existing project' }, headers: { 'x-zapx-csrf': '1' } });
  expect(res.ok()).toBe(true);

  for (const [width, height] of [
    [1920, 1080],
    [1440, 900],
    [1366, 768],
    [1280, 720],
    [1024, 768],
    [900, 600],
    [768, 1024],
    [390, 844],
    [360, 640],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    await page.getByTestId('hero-create-survey').click();
    const dialog = page.getByRole('dialog', { name: 'Create a survey' });
    await dialog.getByLabel('Project').selectOption({ label: '+ New project…' });
    await dialog.getByLabel('New project title').fill('Health Group');
    await dialog.getByLabel('Survey title').fill('Healthcare Pro');
    await dialog.getByRole('radio', { name: /Use a template/ }).click();
    const list = dialog.getByRole('radiogroup', { name: 'Template' });
    await expect(list.getByRole('radio').first()).toBeVisible();
    await list.getByRole('radio', { name: /Healthcare professional screener/ }).click();

    expect(await cardProblems(list), `template cards at ${width}×${height}`).toEqual([]);
    // Every card can still be reached: scrolled to the end, the last card is fully visible.
    await list.getByRole('radio').last().scrollIntoViewIfNeeded();
    await expect(list.getByRole('radio').last()).toBeInViewport({ ratio: 0.95 });
    await dialog.getByRole('button', { name: 'Cancel' }).click();
  }
});

test('a template chosen in the question bank is final in the create-survey dialog', async ({ page }) => {
  const id = `${run}b`;
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Bank template ${id}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${id}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Projects' })).toBeVisible();

  await page.goto('/library');
  await page.getByRole('tab', { name: 'Built-in templates' }).click();
  await page
    .locator('article', { has: page.getByRole('heading', { name: 'Customer satisfaction & NPS' }) })
    .getByRole('button', { name: 'Use this template' })
    .click();
  const dialog = page.getByRole('dialog', { name: 'Create a survey' });
  // Only the chosen template, as a summary: no other ways to start and no template list to change it.
  await expect(dialog.getByTestId('chosen-template')).toContainText('Customer satisfaction & NPS');
  await expect(dialog.getByRole('radiogroup', { name: 'How to start' })).toHaveCount(0);
  await expect(dialog.getByRole('radiogroup', { name: 'Template' })).toHaveCount(0);
  await expect(dialog.getByLabel('Search templates')).toHaveCount(0);

  await dialog.getByLabel('New project title').fill('Bank project');
  await dialog.getByLabel('Survey title').fill('From the bank');
  await dialog.getByRole('button', { name: 'Create survey' }).click();
  await expect(page.getByRole('heading', { name: 'From the bank' })).toBeVisible();

  // Opened from the dashboard, the dialog still offers every way to start and the full template list.
  await page.goto('/');
  await page.getByTestId('hero-create-survey').click();
  await expect(dialog.getByRole('radiogroup', { name: 'How to start' })).toBeVisible();
  await expect(dialog.getByTestId('chosen-template')).toHaveCount(0);
});
