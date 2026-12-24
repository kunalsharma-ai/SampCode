/**
 * Feedback of 2026-12-19:
 *  1. Projects: the status tabs fill the card in one row without a sideways scrollbar, and the sort sits
 *     in its own row between the tabs and the table.
 *  2. Companies: the client form is covered in milestone4.spec.ts.
 *  3. Share & manage: the Description box stays inside the Details card and resizes only in height.
 *  4. Build tab (issue #128): "+ Question", "From bank" and "Block" are real buttons, at least 36px tall,
 *     inside the outline, usable with the keyboard, in light and dark mode.
 * Set SHOTS=<folder> to also save screenshots of each.
 */
import { expect, test, type Page } from '@playwright/test';

const run = `d19${Date.now().toString(36)}`;
const shots = process.env.SHOTS;
const shot = async (page: Page, name: string) => {
  if (shots) await page.screenshot({ path: `${shots}/${name}.png` });
};

/** Page colours from the top bar (Light / Dark), as a person would switch them. */
const setMode = async (page: Page, mode: 'Light' | 'Dark') => {
  const trigger = page.getByRole('button', { name: /^Page colours:/ });
  if ((await trigger.getAttribute('aria-label')) === `Page colours: ${mode}`) return;
  await trigger.click();
  await page.getByRole('radio', { name: new RegExp(`^${mode}`) }).click();
  await expect(trigger).toHaveAttribute('aria-label', `Page colours: ${mode}`);
  await page.keyboard.press('Escape');
};

const definition = {
  schemaVersion: 1,
  title: 'Feedback check',
  pages: [
    {
      id: 'P1',
      title: 'About you',
      questions: [
        {
          id: 'Q1',
          type: 'single',
          text: 'Which of these best describes you?',
          options: [
            { code: 1, label: 'Employed' },
            { code: 2, label: 'Other' },
          ],
        },
        { id: 'Q2', type: 'numeric', text: 'How old are you?', min: 0, max: 120 },
      ],
    },
  ],
};

test('Dec 19 feedback: projects tabs, description box and build buttons', async ({ page }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Dec19 ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Projects' })).toBeVisible();

  const headers = { 'x-zapx-csrf': '1' };
  const call = async (path: string, data: unknown, method: 'post' | 'put' = 'post') => {
    const res = await page.request[method](`/api${path}`, { data, headers });
    expect(res.ok(), `${path}: ${await res.text()}`).toBe(true);
    return res.json();
  };
  const project = await call('/projects', { name: 'Customer Satisfaction' });
  await call('/projects', { name: 'Brand tracker W1' });
  const survey = await call(`/projects/${project.id}/surveys`, { name: 'Feedback check' });
  await call(`/surveys/${survey.id}/draft`, { definition }, 'put');

  // --- 1. Projects: tabs in one row across the card, sort below them, table below that. Since issue #133
  // the project list lives on the dashboard (All surveys is the one list of surveys and projects).
  await page.goto('/');
  await setMode(page, 'Light');
  const tabs = page.getByRole('tablist', { name: 'Project status' });
  await expect(tabs.getByRole('tab')).toHaveCount(7);
  const box = await tabs.evaluate((el) => {
    const card = el.closest('.panel')!.getBoundingClientRect();
    const list = el.getBoundingClientRect();
    const buttons = [...el.querySelectorAll('button')].map((b) => b.getBoundingClientRect());
    return {
      scrolls: el.scrollWidth > el.clientWidth + 1,
      rows: new Set(buttons.map((b) => Math.round(b.top))).size,
      inside: buttons.every((b) => b.left >= list.left - 1 && b.right <= list.right + 1),
      // The tab row is as wide as the table under it (the card's inner width).
      table: document.querySelector('.nx-projects table')!.getBoundingClientRect().width,
      width: list.width,
      cardRight: card.right,
      listRight: list.right,
    };
  });
  expect(box.scrolls).toBe(false);
  expect(box.rows).toBe(1);
  expect(box.inside).toBe(true);
  expect(Math.abs(box.width - box.table)).toBeLessThan(2);
  const tabsBottom = (await tabs.boundingBox())!.y + (await tabs.boundingBox())!.height;
  const sort = (await page.getByLabel('Sort projects').boundingBox())!;
  const tableTop = (await page.locator('.nx-projects table').boundingBox())!.y;
  expect(sort.y).toBeGreaterThanOrEqual(tabsBottom);
  expect(sort.y + sort.height).toBeLessThanOrEqual(tableTop);
  // Filtering and sorting still work.
  await tabs.getByRole('tab', { name: /Draft/ }).click();
  await expect(page.locator('.nx-projects tbody tr')).toHaveCount(2);
  await page.getByLabel('Sort projects').selectOption('name');
  await expect(page.locator('.nx-projects tbody tr').first()).toContainText('Brand tracker W1');
  await shot(page, 'projects-tabs-after');

  // --- 2. Companies: the junk from the report is stopped with a message under each field.
  await page.goto('/companies?kind=CLIENT&new=1');
  const form = page.getByTestId('company-editor');
  await form.getByLabel('Company name').fill('q');
  await form.getByLabel('Contact person').fill('asdpoi');
  await form.getByLabel('Email').fill('qwerty@xyz');
  await form.getByLabel('Country').selectOption({ label: 'India (+91)' });
  await form.getByLabel('Phone').fill('9878989898989898989');
  await form.getByRole('button', { name: 'Save company' }).click();
  await expect(form.getByRole('alert')).toHaveCount(4);
  await expect(form.getByLabel('Company name')).toBeFocused();
  await expect(page.getByTestId('companies-list')).not.toContainText('asdpoi');
  await shot(page, 'companies-validation-after');

  // --- 3. Share & manage: the Description box stays in its card even when dragged wider.
  await page.goto(`/surveys/${survey.id}`);
  await page.getByRole('tab', { name: 'Share & manage' }).click();
  const description = page.getByTestId('survey-description');
  await description.fill('Quarterly customer satisfaction study for the retail panel.');
  // Try to make it 3000px wide, as dragging the corner did.
  const fit = await page.evaluate(() => {
    const el = document.querySelector<HTMLElement>('[data-testid="survey-description"]')!;
    el.style.width = '3000px';
    const card = el.closest('.panel')!.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const out = {
      right: r.right,
      cardRight: card.right,
      resize: getComputedStyle(el).resize,
      pageScrolls: document.documentElement.scrollWidth > innerWidth + 1,
    };
    el.style.removeProperty('width');
    return out;
  });
  expect(fit.right).toBeLessThanOrEqual(fit.cardRight);
  expect(fit.resize).toBe('vertical');
  expect(fit.pageScrolls).toBe(false);
  await description.scrollIntoViewIfNeeded();
  await shot(page, 'share-description-after');

  // --- 4. Build tab: buttons instead of text links, in dark and light mode.
  for (const scheme of ['Dark', 'Light'] as const) {
    await page.goto(`/surveys/${survey.id}?tab=build`);
    await setMode(page, scheme);
    const expand = page.getByRole('button', { name: 'Expand Page 1' });
    if (await expand.isVisible()) await expand.click();
    const outline = page.locator('.outline-page').first();
    const add = outline.getByRole('button', { name: 'Add question', exact: true });
    const fromBank = outline.getByRole('button', { name: 'Add question from bank' });
    const block = outline.getByRole('button', { name: 'Add block from bank' });
    for (const b of [add, fromBank, block]) {
      await expect(b).toBeVisible();
      const r = (await b.boundingBox())!;
      expect(r.height).toBeGreaterThanOrEqual(36);
      // One line, nothing cut off.
      expect(await b.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    }
    // "+ Question" is full width; the other two share the row under it.
    const [a, f, k] = [(await add.boundingBox())!, (await fromBank.boundingBox())!, (await block.boundingBox())!];
    expect(f.y).toBeGreaterThan(a.y);
    expect(Math.abs(f.y - k.y)).toBeLessThan(2);
    expect(Math.abs(a.width - (k.x + k.width - f.x))).toBeLessThan(2);
    await outline.scrollIntoViewIfNeeded();
    await shot(page, `build-buttons-${scheme.toLowerCase()}`);
  }
  // Keyboard: Tab to "+ Question" and press Enter opens the same type picker as before.
  const add = page.locator('.outline-page').first().getByRole('button', { name: 'Add question', exact: true });
  await add.focus();
  await expect(add).toBeFocused();
  expect(await add.evaluate((el) => getComputedStyle(el).outlineStyle)).not.toBe('none');
  await page.keyboard.press('Enter');
  await expect(page.locator('.q-pick-grid').first()).toBeVisible();
  await page.reload();
  if (await page.getByRole('button', { name: 'Expand Page 1' }).isVisible())
    await page.getByRole('button', { name: 'Expand Page 1' }).click();
  // "From bank" opens the question bank list, as the link did.
  await page.locator('.outline-page').first().getByRole('button', { name: 'Add question from bank' }).press('Space');
  await expect(page.getByText('Insert from question bank')).toBeVisible();
});
