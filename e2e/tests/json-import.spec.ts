/**
 * Kunal 2026-12-31: JSON import. The JSON tab is a code editor with line numbers; Save JSON checks the text
 * (problems listed with their line numbers, nothing saved), saves the draft, reloads the survey and opens Build
 * with a note and the new questions listed. Leaving the tab with unsaved JSON edits asks first, and a
 * downloaded SampCode survey file can be pasted as is.
 */
import { expect, test } from '@playwright/test';

const run = `ji${Date.now().toString(36)}`;
const shot = async (p: import('@playwright/test').Page, name: string) => {
  if (!process.env.SHOTS) return;
  await p.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};
const definition = {
  schemaVersion: 1,
  title: 'Brands',
  pages: [{ id: 'P1', questions: [{ id: 'Q1', type: 'open', text: 'First question?' }] }],
};

test('JSON tab: line numbers, problems by line, save opens Build with the new questions', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E JSON ${run}`);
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
  const project = await call('/projects', { name: 'Import' });
  const survey = await call(`/projects/${project.id}/surveys`, { name: 'Brands' });
  const getDraft = async () => (await (await page.request.get(`/api/surveys/${survey.id}/draft`)).json()).version;
  await call(`/surveys/${survey.id}/draft`, { definition, expectedUpdatedAt: (await getDraft()).updatedAt }, 'put');

  await page.goto(`/surveys/${survey.id}?tab=json`);
  const editor = page.getByTestId('json-editor');
  const box = page.getByLabel('Survey definition JSON');
  await expect(box).toContainText('First question?');
  // Line numbers in the gutter, like a code editor.
  await expect(editor.locator('.cm-lineNumbers .cm-gutterElement', { hasText: /^12$/ })).toBeVisible();
  await expect(page.getByTestId('json-state')).toHaveText('Same as the survey');

  // Broken JSON (a trailing comma on line 4): nothing is saved, the problem names its line.
  await box.fill('{\n  "schemaVersion": 1,\n  "title": "Brands",\n  "pages": [],\n}');
  await expect(page.getByTestId('json-state')).toHaveText('Edits not saved yet');
  await page.getByRole('button', { name: 'Save JSON' }).click();
  await expect(page.getByTestId('json-problems')).toContainText('Line 5:');
  await expect(page.getByTestId('json-problems')).toContainText('trailing comma');
  await shot(page, 'json-syntax-error');

  // Valid JSON, but a question without a type: the schema problem points at that question's line.
  const bad = {
    ...definition,
    pages: [
      {
        id: 'P1',
        questions: [
          { id: 'Q1', type: 'open', text: 'First question?' },
          { id: 'Q2', text: 'No type' },
        ],
      },
    ],
  };
  await box.fill(JSON.stringify(bad, null, 2));
  await page.getByRole('button', { name: 'Save JSON' }).click();
  const q2Line =
    JSON.stringify(bad, null, 2)
      .split('\n')
      .findIndex((l) => l.includes('"Q2"')) + 1;
  await expect(page.getByTestId('json-problems')).toContainText(`Line ${q2Line - 1}:`);
  await expect(page.getByTestId('json-problems')).toContainText('Page 1 › question 2');
  expect((await getDraft()).definition.pages[0].questions).toHaveLength(1);

  // Leaving the tab with unsaved edits asks first; "Stay on JSON" keeps the edits.
  await page.getByRole('tab', { name: 'Build' }).click();
  const dialog = page.getByTestId('confirm-dialog');
  await expect(dialog.getByRole('heading', { name: 'Leave without saving the JSON?' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Stay on JSON' }).click();
  await expect(page.getByRole('tab', { name: 'JSON' })).toHaveAttribute('aria-selected', 'true');
  await expect(box).toContainText('No type');

  // A good edit: one more question on page 1 and a new page 2. Save JSON saves, reloads and opens Build.
  const good = {
    ...definition,
    pages: [
      {
        id: 'P1',
        questions: [
          { id: 'Q1', type: 'open', text: 'First question?' },
          { id: 'Q2', type: 'open', text: 'Second added question?' },
        ],
      },
      {
        id: 'P2',
        questions: [
          {
            id: 'Q3',
            type: 'single',
            text: 'Third on a new page?',
            options: [
              { code: 1, label: 'Yes' },
              { code: 2, label: 'No' },
            ],
          },
        ],
      },
    ],
  };
  await box.fill(JSON.stringify(good, null, 2));
  await page.getByRole('button', { name: 'Save JSON' }).click();
  await expect(page.getByRole('tab', { name: 'Build' })).toHaveAttribute('aria-selected', 'true');
  const note = page.getByTestId('import-done');
  await expect(note).toContainText('JSON import complete, saved as draft v');
  await expect(note).toContainText('2 pages, 3 questions, 2 new');
  await expect(page.getByTestId('import-new-questions')).toHaveText('New: Q2 (page 1), Q3 (page 2).');
  const outline = page.getByRole('navigation', { name: 'Survey outline' });
  await expect(outline.getByRole('button', { name: /^Q2\b/ })).toBeVisible();
  await expect(outline.getByRole('button', { name: /^Q3\b/ })).toBeVisible();
  await shot(page, 'json-import-done');
  const saved = await getDraft();
  expect(saved.definition.pages.map((p: { questions: { id: string }[] }) => p.questions.map((q) => q.id))).toEqual([['Q1', 'Q2'], ['Q3']]);

  // Still there after a reload of the page.
  await page.reload();
  await page.getByRole('tab', { name: 'Build' }).click();
  await expect(page.getByRole('navigation', { name: 'Survey outline' }).getByRole('button', { name: /^Q3\b/ })).toBeVisible();

  // A downloaded SampCode survey file (definition wrapped with its design) can be pasted as is.
  await page.getByRole('tab', { name: 'JSON' }).click();
  const file = {
    format: 'sampcode-survey',
    version: 1,
    name: 'Brands',
    definition: { ...good, pages: [...good.pages, { id: 'P3', questions: [{ id: 'Q4', type: 'open', text: 'Fourth from a file?' }] }] },
  };
  await box.fill(JSON.stringify(file, null, 2));
  // The page's Save button saves the JSON while it has unsaved edits.
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByTestId('import-new-questions')).toHaveText('New: Q4 (page 3).');
  expect((await getDraft()).definition.pages).toHaveLength(3);

  // Programmer XML works the same way: Apply XML saves, reloads and opens Build with the note.
  await page.getByRole('tab', { name: 'Programmer' }).click();
  const xml = page.getByLabel('Survey XML');
  await expect(xml).toContainText('Fourth from a file?');
  const source = await xml.evaluate((el) => (el as HTMLElement).innerText);
  await xml.fill(source.replace('Fourth from a file?', 'Fourth edited in XML?'));
  await page.getByRole('button', { name: 'Apply XML' }).click();
  await expect(page.getByRole('tab', { name: 'Build' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('import-done')).toContainText('Programmer import complete');
  await expect.poll(async () => (await getDraft()).definition.pages[2].questions[0].text).toBe('Fourth edited in XML?');

  // Kunal 2026-12-31: the survey can also be pasted as a JSON string ("{\"schemaVersion\":1,…}"), as APIs and
  // databases hand it over. It is read as the JSON inside it.
  await page.getByRole('tab', { name: 'JSON' }).click();
  const asString = {
    ...good,
    pages: [...good.pages, { id: 'P3', questions: [{ id: 'Q5', type: 'open', text: 'Fifth from a JSON string?' }] }],
  };
  await box.fill(JSON.stringify(JSON.stringify(asString)));
  await page.getByRole('button', { name: 'Save JSON' }).click();
  await expect(page.getByRole('tab', { name: 'Build' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('import-new-questions')).toHaveText('New: Q5 (page 3).');
  // The API takes a JSON string for the definition too.
  const last = (await getDraft()).updatedAt;
  await call(`/surveys/${survey.id}/draft`, { definition: JSON.stringify(definition), expectedUpdatedAt: last }, 'put');
  expect((await getDraft()).definition.pages).toHaveLength(definition.pages.length);
});
