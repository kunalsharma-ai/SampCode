/**
 * Kunal 2026-12-31: change a question's type after it was created (Single choice -> Multiple choice and
 * back). The type badge in the question header is a menu of the types the question can safely become;
 * a confirm lists what changes; the outline, badge and JSON follow; undo puts it back; a question in the
 * published version with collected answers keeps its type.
 */
import { expect, test } from '@playwright/test';
import { ensureLaunchCountry, unlockLiveQuestions } from './confirm-helper';

const run = `qt${Date.now().toString(36)}`;
const shot = async (p: import('@playwright/test').Page, name: string, el?: import('@playwright/test').Locator) => {
  if (!process.env.SHOTS) return;
  await (el ?? p).screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};
const definition = {
  schemaVersion: 1,
  title: 'Brands',
  pages: [
    {
      id: 'P1',
      questions: [
        {
          id: 'BRAND',
          type: 'single',
          text: 'Which brand do you use?',
          help: 'Think of the last month',
          required: false,
          display: 'search',
          options: [
            { code: 1, label: 'Toyota' },
            { code: 5, label: 'Ford' },
            { code: 9, label: 'Tesla' },
          ],
        },
        { id: 'WHY', type: 'open', text: 'Why that brand?', condition: 'BRAND == 5' },
      ],
    },
  ],
};

test('Change type: Single choice to Multiple choice and back, with confirm and undo', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E QT ${run}`);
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
  const project = await call('/projects', { name: 'Types' });
  const survey = await call(`/projects/${project.id}/surveys`, { name: 'Brands' });
  await call(`/surveys/${survey.id}/draft`, { definition }, 'put');
  const draft = async () => (await (await page.request.get(`/api/surveys/${survey.id}/draft`)).json()).version.definition;

  await page.goto(`/surveys/${survey.id}`);
  const outline = page.getByRole('navigation', { name: 'Survey outline' });
  await outline.getByRole('button', { name: /^BRAND\b/ }).click();
  const typeMenu = page.getByRole('combobox', { name: 'Change question type' });
  await expect(typeMenu).toBeVisible();
  // Only safe conversions are listed.
  await expect(typeMenu.locator('option')).toHaveText([
    'Single choice',
    'Change to Multiple choice',
    'Change to Ranking',
    'Change to Constant sum',
  ]);

  // Cancel changes nothing.
  await typeMenu.selectOption({ label: 'Change to Multiple choice' });
  const dialog = page.getByTestId('confirm-dialog');
  await expect(dialog.getByRole('heading', { name: 'Change BRAND to Multiple choice?' })).toBeVisible();
  await expect(dialog.getByTestId('type-change-summary')).toContainText('Searchable dropdown becomes a multi-select dropdown');
  await shot(page, 'change-type-confirm');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(typeMenu.locator('option').first()).toHaveText('Single choice');

  await typeMenu.selectOption({ label: 'Change to Multiple choice' });
  await dialog.getByRole('button', { name: 'Change to Multiple choice' }).click();
  await expect(typeMenu.locator('option').first()).toHaveText('Multiple choice');
  await expect(outline.getByRole('button', { name: /^BRAND\b/ }).locator('.outline-type')).toHaveText('multi');
  await expect(page.getByLabel('Question text (use {{VAR}} to pipe an earlier answer)')).toHaveValue('Which brand do you use?');
  await shot(page, 'change-type-after');

  await expect
    .poll(async () => {
      await page.getByRole('button', { name: 'Save draft' }).click();
      const q = (await draft()).pages[0].questions[0];
      return [q.type, q.text, q.help, q.required, q.display, q.options.map((o: { code: number }) => o.code).join(',')];
    })
    .toEqual(['multi', 'Which brand do you use?', 'Think of the last month', false, 'dropdown', '1,5,9']);

  // JSON tab shows the new type.
  await page.getByRole('tab', { name: 'JSON' }).click();
  await expect(page.locator('textarea, .cm-content').first()).toContainText('"multi"');
  await page.getByRole('tab', { name: 'Build' }).click();

  // Undo puts Single choice back, Redo the change again.
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Change question type' }).locator('option').first()).toHaveText('Single choice');
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Change question type' }).locator('option').first()).toHaveText('Multiple choice');

  // And back to Single choice.
  await page.getByRole('combobox', { name: 'Change question type' }).selectOption({ label: 'Change to Single choice' });
  await dialog.getByRole('button', { name: 'Change to Single choice' }).click();
  await expect
    .poll(async () => {
      await page.getByRole('button', { name: 'Save draft' }).click();
      return (await draft()).pages[0].questions[0].type;
    })
    .toBe('single');
});

test('Change type: a published question with collected answers keeps its type', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E QT2 ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin2-${run}@test.zapx`);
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
  const project = await call('/projects', { name: 'Types live' });
  const survey = await call(`/projects/${project.id}/surveys`, { name: 'Brands live' });
  await call(`/surveys/${survey.id}/draft`, { definition }, 'put');
  await ensureLaunchCountry(page, survey.id);
  await call(`/surveys/${survey.id}/publish`, {});
  // Three real responses collected (the count comes from the survey detail).
  await page.route(`**/api/surveys/${survey.id}`, async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    await route.fulfill({ response: res, json: { ...body, responseCounts: { COMPLETE: 3 } } });
  });
  await page.goto(`/surveys/${survey.id}?tab=qa`);
  await unlockLiveQuestions(page);
  await page
    .getByRole('navigation', { name: 'Survey outline' })
    .getByRole('button', { name: /^BRAND\b/ })
    .click();
  await page.getByRole('combobox', { name: 'Change question type' }).selectOption({ label: 'Change to Multiple choice' });
  await expect(page.getByTestId('type-change-blocked')).toContainText('3 responses have been collected, so its type stays Single choice');
  await expect(page.getByTestId('confirm-dialog')).toHaveCount(0);
  await expect(page.getByRole('combobox', { name: 'Change question type' }).locator('option').first()).toHaveText('Single choice');
  await shot(page, 'change-type-blocked');
});
