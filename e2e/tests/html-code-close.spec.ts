/**
 * Show HTML code (Kunal, 2026-12-30): the open HTML view has a close (X) button at its top right, so a long
 * question does not need scrolling down to Cancel. Escape closes it too. Closing never applies the draft.
 */
import { expect, test } from '@playwright/test';

const run = `htm${Date.now().toString(36)}`;

const definition = {
  schemaVersion: 1,
  title: 'HTML close check',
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
            { code: 2, label: 'Self-employed' },
          ],
        },
      ],
    },
  ],
};

test('the HTML code view closes from its top-right X and with Escape', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E HTML ${run}`);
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
  const project = await call('/projects', { name: 'HTML close check' });
  const survey = await call(`/projects/${project.id}/surveys`, { name: 'HTML close check' });
  await call(`/surveys/${survey.id}/draft`, { definition }, 'put');

  await page.goto(`/surveys/${survey.id}`);
  await page.getByRole('tab', { name: 'Build' }).click();
  const expand = page.getByRole('button', { name: 'Expand Page 1' });
  if (await expand.isVisible()) await expand.click();
  await page.getByRole('button', { name: /^Q1 / }).click();

  const show = page.getByRole('button', { name: /Show HTML code/ });
  const editor = page.getByTestId('html-editor');
  const close = editor.getByRole('button', { name: 'Close HTML code' });

  // The X sits at the top right of the HTML panel, above the code box.
  await show.click();
  await expect(editor).toBeVisible();
  const box = (await editor.boundingBox())!;
  const x = (await close.boundingBox())!;
  const code = (await editor.getByLabel('Question HTML').boundingBox())!;
  expect(x.y + x.height).toBeLessThanOrEqual(code.y + 1);
  expect(box.x + box.width - (x.x + x.width)).toBeLessThan(40);

  // Closing with the X keeps the question unchanged (no custom HTML).
  await editor.getByLabel('Question HTML').fill('<p><b>Changed</b></p>');
  await close.click();
  await expect(editor).toHaveCount(0);
  await expect(show).toBeVisible();
  await expect(page.getByText('custom HTML')).toHaveCount(0);

  // Escape closes it too.
  await show.click();
  await editor.getByLabel('Question HTML').press('Escape');
  await expect(editor).toHaveCount(0);

  // The old buttons at the bottom still work.
  await show.click();
  await editor.getByRole('button', { name: 'Cancel' }).click();
  await expect(editor).toHaveCount(0);
});
