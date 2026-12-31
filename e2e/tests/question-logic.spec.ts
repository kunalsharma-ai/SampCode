/**
 * Kunal 2026-12-26: where validation lives, carry forward of answer options, and skip logic. Every
 * question card has one "Logic & validation" panel (reached from the header button) with the display
 * condition, skip logic, carry forward and validation. Skip logic writes display conditions on the
 * questions and pages it jumps over, so the survey runs it like any other condition.
 */
import { expect, test } from '@playwright/test';

const run = `ql${Date.now().toString(36)}`;
const shot = async (p: import('@playwright/test').Page, name: string, el?: import('@playwright/test').Locator) => {
  if (!process.env.SHOTS) return;
  await (el ?? p).screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};
const brands = [
  { code: 1, label: 'Toyota' },
  { code: 2, label: 'Ford' },
  { code: 3, label: 'Tesla' },
];
const definition = {
  schemaVersion: 1,
  title: 'Car owners',
  pages: [
    {
      id: 'P1',
      questions: [
        {
          id: 'CAR',
          type: 'single',
          text: 'Do you own a car?',
          options: [
            { code: 1, label: 'Yes' },
            { code: 2, label: 'No' },
            { code: 3, label: 'Not sure' },
          ],
        },
        { id: 'AGE', type: 'numeric', text: 'How old are you?', min: 0, max: 120 },
      ],
    },
    { id: 'P2', title: 'Your car', questions: [{ id: 'AWARE', type: 'multi', text: 'Which brands do you know?', options: brands }] },
    { id: 'P3', questions: [{ id: 'USE', type: 'single', text: 'Which brand do you use most?', options: brands }] },
    { id: 'P4', questions: [{ id: 'NPS', type: 'scale', text: 'How likely are you to recommend us?', min: 0, max: 10 }] },
  ],
};

test('Logic & validation panel: skip logic, carry forward and validation in one place', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E QL ${run}`);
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
  const project = await call('/projects', { name: 'Logic' });
  const survey = await call(`/projects/${project.id}/surveys`, { name: 'Car owners' });
  await call(`/surveys/${survey.id}/draft`, { definition }, 'put');
  const draft = async () => (await (await page.request.get(`/api/surveys/${survey.id}/draft`)).json()).version.definition;
  type Q = { id: string; condition?: string; optionsFrom?: unknown; validations: unknown[] };
  type P = { id: string; condition?: string; questions: Q[] };

  await page.goto(`/surveys/${survey.id}`);
  const outline = page.getByRole('navigation', { name: 'Survey outline' });
  await outline.getByRole('button', { name: 'Expand all' }).click();
  await outline.getByRole('button', { name: /^CAR\b/ }).click();

  // The header button jumps to the panel.
  await page.getByRole('button', { name: 'Logic & validation' }).click();
  const logic = page.getByTestId('question-logic');
  await expect(logic).toBeInViewport();
  await expect(logic.getByRole('heading', { name: 'Display condition' })).toBeVisible();
  await expect(logic.getByRole('heading', { name: 'Skip logic' })).toBeVisible();
  await expect(logic.getByRole('heading', { name: 'Carry forward answer options' })).toBeVisible();
  await expect(logic.getByRole('heading', { name: /^Validation( Help)?$/ })).toBeVisible();
  // The explanations live in (i) help cards next to each heading, not as text in the panel.
  await expect(logic.getByText(/Jump ahead when an answer is chosen/)).toHaveCount(0);
  await expect(logic.getByRole('button', { name: 'Help', exact: true })).toHaveCount(5);
  await logic
    .getByRole('heading', { name: /^Skip logic/ })
    .getByRole('button', { name: 'Help' })
    .click();
  await expect(page.getByText(/Jump ahead when an answer is chosen/)).toBeVisible();
  await page.keyboard.press('Escape');

  // Skip logic: "No" skips AGE and page 2, landing on page 3.
  await logic.getByRole('button', { name: '+ Add skip logic' }).click();
  const form = logic.getByTestId('skip-form');
  await form.getByRole('checkbox', { name: 'No', exact: true }).check();
  await form.getByRole('combobox', { name: 'Skip to' }).selectOption({ label: 'Start of page 3' });
  await expect(form.getByTestId('skip-preview')).toHaveText('Will hide: AGE, Page 2 · Your car (whole page)');
  await shot(page, 'skip-logic-form', logic);
  await form.getByRole('button', { name: 'Add skip' }).click();
  await expect(logic.getByTestId('skip-rule')).toHaveText(/If the answer is No, skip AGE, Page 2 · Your car \(whole page\)/);
  await shot(page, 'skip-logic-rule', logic);
  await expect
    .poll(async () => {
      await page.getByRole('button', { name: 'Save draft' }).click();
      const d = (await draft()) as { pages: P[] };
      return [d.pages[0]!.questions[1]!.condition, d.pages[1]!.condition, d.pages[2]!.condition];
    })
    .toEqual(['not selected(CAR, 2)', 'not selected(CAR, 2)', undefined]);

  // Terminate from the same panel: "Not sure" screens the respondent out.
  await logic.getByTestId('add-terminate').click();
  const tform = logic.getByTestId('skip-form');
  await expect(tform.getByRole('combobox', { name: 'Skip to' })).toHaveValue('terminate');
  await tform.getByRole('checkbox', { name: 'Not sure' }).check();
  await expect(tform.getByTestId('terminate-preview')).toContainText('terminate');
  await shot(page, 'terminate-form', logic);
  await tform.getByRole('button', { name: 'Add terminate' }).click();
  await expect(logic.getByTestId('terminate-rule')).toHaveText(/If the answer is Not sure, terminate \(TERM_CAR\)/);
  await shot(page, 'terminate-rule', logic);
  await expect
    .poll(async () => {
      await page.getByRole('button', { name: 'Save draft' }).click();
      return ((await draft()) as { terminations: unknown[] }).terminations;
    })
    .toEqual([{ id: 'TERM_CAR', condition: 'selected(CAR, 3)', status: 'terminate', label: 'Terminated at CAR' }]);

  // The skipped question shows the rule as its display condition.
  await outline.getByRole('button', { name: /^AGE\b/ }).click();
  await expect(page.getByTestId('question-logic').getByTestId('condition-builder')).toBeVisible();

  // Carry forward: USE offers only the brands chosen at AWARE.
  await outline.getByRole('button', { name: /^USE\b/ }).click();
  await page.getByRole('button', { name: 'Logic & validation' }).click();
  // Unused sections are folded to their heading and a + button.
  await expect(page.getByTestId('question-logic').getByLabel('Dynamic list')).toHaveCount(0);
  await page.getByTestId('question-logic').getByRole('button', { name: '+ Add carry forward' }).click();
  await page.getByTestId('question-logic').getByLabel('Dynamic list').selectOption({ label: 'chosen at AWARE' });
  // Validation from the same panel.
  await page.getByTestId('question-logic').getByRole('button', { name: '+ Add validation' }).click();
  await expect(page.getByTestId('validations')).toBeVisible();
  // A new rule opens its editor; Done folds it to a one-line summary.
  await page.getByTestId('validations').getByRole('button', { name: 'Done' }).click();
  await expect(page.getByTestId('validation-summary')).toContainText('Rule 1: answered(USE)');
  await shot(page, 'carry-forward-validation', page.getByTestId('question-logic'));
  await expect
    .poll(async () => {
      await page.getByRole('button', { name: 'Save draft' }).click();
      const use = ((await draft()) as { pages: P[] }).pages[2]!.questions[0]!;
      return [use.optionsFrom, use.validations.length];
    })
    .toEqual([{ question: 'AWARE', include: 'selected' }, 1]);

  // Removing the skip gives the conditions back.
  await outline.getByRole('button', { name: /^CAR\b/ }).click();
  await page.getByTestId('question-logic').getByRole('button', { name: 'Remove skip' }).click();
  await expect(page.getByTestId('skip-rule')).toHaveCount(0);
  await expect
    .poll(async () => {
      await page.getByRole('button', { name: 'Save draft' }).click();
      const d = (await draft()) as { pages: P[] };
      return [d.pages[0]!.questions[1]!.condition, d.pages[1]!.condition];
    })
    .toEqual([undefined, undefined]);
});
