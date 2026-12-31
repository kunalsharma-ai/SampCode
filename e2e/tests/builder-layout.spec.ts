/**
 * Builder layout at every common screen width (client feedback 2026-12): every field and button of the
 * question card stays inside its box, the question card runs to the right edge (the logic check moved to QA lab, 2026-12-26),
 * the page never scrolls sideways, and the question type in the outline stays on one line.
 */
import { expect, test, type Page } from '@playwright/test';

const run = `lay${Date.now().toString(36)}`;

const definition = {
  schemaVersion: 1,
  title: 'Layout check',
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
            { code: 1, label: 'Full-time employee working in a large multinational organization' },
            { code: 2, label: 'Self-employed' },
            { code: 98, label: 'Other (please specify)' },
          ],
        },
        { id: 'Q2', type: 'numeric', text: 'How old are you?', min: 0, max: 120 },
      ],
    },
  ],
};

/** Controls that stick out of their box (unless a scrolling wrapper inside the box holds them), and boxes that overlap. */
function layoutProblems(page: Page) {
  return page.evaluate(() => {
    const problems: string[] = [];
    const name = (e: Element) =>
      `${e.tagName.toLowerCase()} "${(e.textContent || (e as HTMLInputElement).value || '').trim().slice(0, 30)}"`;
    const panels = [...document.querySelectorAll('main .panel')].filter((p) => p.getBoundingClientRect().width > 0);
    for (const panel of panels) {
      const box = panel.getBoundingClientRect();
      for (const el of panel.querySelectorAll('input, textarea, select, button, table, h2, label')) {
        const r = el.getBoundingClientRect();
        if (!r.width || (r.right <= box.right + 1 && r.left >= box.left - 1)) continue;
        let scrolls = false;
        for (let a = el.parentElement; a && a !== panel; a = a.parentElement) {
          if (/auto|scroll|hidden|clip/.test(getComputedStyle(a).overflowX)) scrolls = true;
        }
        if (!scrolls)
          problems.push(`${name(el)} sticks out of ${name(panel)} by ${Math.round(Math.max(r.right - box.right, box.left - r.left))}px`);
      }
    }
    const logic = document.querySelector('[data-testid="logic-report"]');
    if (logic) {
      const a = logic.getBoundingClientRect();
      for (const p of panels) {
        if (p === logic || p.contains(logic) || logic.contains(p)) continue;
        const b = p.getBoundingClientRect();
        if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) {
          problems.push(`the logic check covers ${name(p)}`);
        }
      }
    }
    if (document.documentElement.scrollWidth > window.innerWidth + 1)
      problems.push(`the page scrolls sideways (${document.documentElement.scrollWidth}px)`);
    return problems;
  });
}

test('the builder fits its boxes at every width', async ({ page }) => {
  test.setTimeout(150_000);
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Layout ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  const headers = { 'x-zapx-csrf': '1' };
  const call = async (path: string, data: unknown, method: 'post' | 'put' = 'post') => {
    const res = await page.request[method](`/api${path}`, { data, headers });
    expect(res.ok(), `${path}: ${await res.text()}`).toBe(true);
    return res.json();
  };
  const project = await call('/projects', { name: 'Layout check' });
  const survey = await call(`/projects/${project.id}/surveys`, { name: 'Layout check' });
  await call(`/surveys/${survey.id}/draft`, { definition }, 'put');

  for (const width of [1920, 1600, 1440, 1366, 1280, 1024, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/surveys/${survey.id}`);
    await page.getByRole('tab', { name: 'Build' }).click();
    const expand = page.getByRole('button', { name: 'Expand Page 1' });
    if (await expand.isVisible()) await expand.click();
    await page.getByRole('button', { name: /^Q1 / }).click();
    await expect(page.getByLabel('Variable name')).toHaveValue('Q1');
    await expect(page.getByTestId('logic-report')).toHaveCount(0);
    // No side pane: the question card ends where the page header ends.
    const card = await page
      .locator('.q-head')
      .first()
      .evaluate((e) => e.closest('.panel')!.getBoundingClientRect().right);
    const head = await page
      .locator('.nx-head')
      .first()
      .evaluate((e) => e.getBoundingClientRect().right);
    expect(Math.abs(card - head), `question card right edge at ${width}px`).toBeLessThan(4);
    expect(await layoutProblems(page), `question card at ${width}px`).toEqual([]);

    // With Page 1 open, the question type in the outline is one line ("single", never "sing" over "le").
    const type = page.locator('.outline .item.selected .outline-type');
    await expect(type).toBeVisible();
    await expect(type).toHaveText('single');
    await expect
      .poll(() => type.evaluate((e) => e.getBoundingClientRect().height), { message: `outline type at ${width}px` })
      .toBeLessThan(20);

    await page.getByRole('button', { name: 'Survey settings' }).click();
    expect(await layoutProblems(page), `survey settings at ${width}px`).toEqual([]);
  }
});
