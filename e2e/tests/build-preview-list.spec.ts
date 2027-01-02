/**
 * Kunal 2027-01-02, two Build tab points:
 * 1. The question "Preview" (and "Full page") runs the whole survey so far, from the first question, with its
 *    pages and logic, plus an "End survey" button that finishes at once and shows the end page. Nothing is recorded.
 * 2. The outline has a compact List view (number, type icon, short text per question, no page cards) that
 *    keeps the question being edited highlighted and in sight, with a finder for long surveys.
 */
import { expect, test } from '@playwright/test';

// People get the List view by default; the other specs start in the Pages view (playwright.config.ts).
test.use({
  storageState: {
    cookies: [],
    origins: [{ origin: 'http://localhost:3000', localStorage: [{ name: 'sampcode.view.surveys', value: 'list' }] }],
  },
});

const run = `bp${Date.now().toString(36)}`;
const shot = async (p: import('@playwright/test').Page, name: string, el?: import('@playwright/test').Locator) => {
  if (!process.env.SHOTS) return;
  await (el ?? p).screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};
const yesNo = [
  { code: 1, label: 'Yes' },
  { code: 2, label: 'No' },
];
const many = Array.from({ length: 14 }, (_, i) => ({
  id: `Q${i + 4}`,
  type: 'open',
  text: `Open question number ${i + 4} about your shopping habits`,
  required: false,
}));
const definition = {
  schemaVersion: 1,
  title: 'Shopping study',
  pages: [
    { id: 'P1', questions: [{ id: 'Q1', type: 'single', text: 'Do you own a car?', options: yesNo }] },
    { id: 'P2', condition: 'Q1 == 1', questions: [{ id: 'Q2', type: 'numeric', text: 'How old is your car?', min: 0, max: 50 }] },
    { id: 'P3', questions: [{ id: 'Q3', type: 'scale', text: 'How happy are you with your town?', min: 0, max: 10 }, ...many] },
  ],
};

test('Build: whole-survey preview with End survey, and the compact question list', async ({ page, context }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E BP ${run}`);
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
  const project = await call('/projects', { name: 'Shopping' });
  const survey = await call(`/projects/${project.id}/surveys`, { name: 'Shopping study' });
  await call(`/surveys/${survey.id}/draft`, { definition }, 'put');

  await page.goto(`/surveys/${survey.id}?tab=build`);
  const outline = page.getByTestId('builder-outline');

  // --- 2. Compact list: one line per question, no page cards, page breaks as thin dividers ---
  await expect(outline.getByTestId('outline-view-list')).toHaveAttribute('aria-pressed', 'true');
  const rows = outline.getByTestId('outline-list-question');
  await expect(rows).toHaveCount(17);
  await expect(outline.getByTestId('outline-page')).toHaveCount(0);
  await expect(outline.getByTestId('outline-welcome-page')).toBeVisible();
  await expect(outline.getByTestId('outline-thank-you-page')).toBeVisible();
  await expect(outline.locator('.outline-list-break')).toHaveCount(2);
  await expect(rows.first()).toContainText('1.');
  await expect(rows.first()).toContainText('Do you own a car?');

  // The finder narrows the list; picking a row opens that question and keeps it highlighted in the list.
  await outline.getByTestId('outline-find').fill('15');
  await expect(rows).toHaveCount(1);
  await rows.first().click();
  await expect(page.getByLabel('Variable name')).toHaveValue('Q15');
  await outline.getByTestId('outline-find').fill('');
  await expect(rows).toHaveCount(17);
  const current = outline.locator('[aria-current="true"]');
  await expect(current).toHaveCount(1);
  await expect(current).toContainText('Open question number 15');
  await expect(current).toBeInViewport();
  await shot(page, 'build-list-01-compact-outline');

  // The Pages view is one click away and still there (page cards, page break tools).
  await outline.getByTestId('outline-view-pages').click();
  await expect(outline.getByTestId('outline-page')).toHaveCount(3);
  await expect(outline.locator('[aria-current="true"]')).toContainText('Open question number 15');
  await outline.getByTestId('outline-view-list').click();

  // --- 1. Preview runs the whole survey, in order, with logic ---
  await rows.nth(2).click(); // Q3
  await page.getByTestId('question-preview').click();
  const demo = page.getByTestId('question-demo');
  await expect(demo.getByRole('heading', { name: 'Survey preview' })).toBeVisible();
  await expect(demo.getByText('Do you own a car?')).toBeVisible();
  await expect(demo.getByText(/no response is recorded/)).toBeVisible();
  await shot(page, 'build-list-02-preview-start', demo);
  // "No" skips page 2 (shown only if Q1 == 1), so page 3 comes next.
  await demo.getByLabel('No', { exact: true }).check();
  await demo.getByRole('button', { name: 'Next' }).click();
  await expect(demo.getByText('How happy are you with your town?')).toBeVisible();
  await expect(demo.getByText('How old is your car?')).toHaveCount(0);
  await shot(page, 'build-list-03-preview-page3', demo);
  // End survey finishes at once and shows the end page.
  await demo.getByTestId('preview-end-survey').click();
  await expect(demo.getByTestId('preview-outcome')).toContainText('ended early in preview');
  await expect(demo.getByTestId('preview-end-survey')).toBeDisabled();
  await shot(page, 'build-list-04-preview-ended', demo);
  // "This question only" still tries the question on its own.
  await demo.getByRole('button', { name: 'This question only (Q3)' }).click();
  await expect(demo.getByRole('heading', { name: 'Preview: Q3' })).toBeVisible();
  await expect(demo.getByText('Do you own a car?')).toHaveCount(0);
  await expect(demo.getByTestId('preview-end-survey')).toHaveCount(0);
  await demo.getByRole('button', { name: 'Close' }).click();

  // Full page: the whole survey too, with End survey.
  const [tab] = await Promise.all([context.waitForEvent('page'), page.getByTestId('question-full-page').click()]);
  await tab.waitForLoadState();
  await expect(tab.getByRole('button', { name: 'Whole survey' })).toHaveAttribute('aria-pressed', 'true');
  await expect(tab.getByText('Do you own a car?')).toBeVisible();
  await tab.getByTestId('preview-end-survey').click();
  await expect(tab.getByTestId('preview-outcome')).toBeVisible();
  await tab.close();

  // Nothing was recorded: the preview never creates responses.
  const stats = await page.request.get(`/api/surveys/${survey.id}/responses?limit=5`);
  if (stats.ok()) {
    const body = (await stats.json()) as { items?: unknown[]; total?: number };
    expect(body.items?.length ?? body.total ?? 0).toBe(0);
  }
});
