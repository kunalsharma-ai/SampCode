/**
 * Studio feedback V2 through the UI: the colour mode switch in the top bar, the compact builder
 * outline (Page 1, Page 2…, extras on hover), optional fields hidden until used, the condition builder
 * that only offers earlier questions and writes "=", the question type demo and question preview
 * pop-ups, page IDs made safe as they are typed (and fixed on save), and the test and live links
 * kept under the project status, with live links ending in uid=.
 */
import { expect, test } from '@playwright/test';
import { autoLaunchOnline } from './confirm-helper';

const run = `fb2${Date.now().toString(36)}`;
const shot = async (p: import('@playwright/test').Page, name: string, el?: import('@playwright/test').Locator) => {
  if (!process.env.SHOTS) return;
  await (el ?? p).screenshot({ path: `${process.env.SHOTS}/${name}.png`, ...(el ? {} : { fullPage: false }) });
};

const definition = {
  schemaVersion: 1,
  title: 'Screener check',
  pages: [
    {
      id: 'P1',
      title: 'Welcome to the demo survey, please read the instructions carefully before you go on',
      questions: [
        {
          id: 'Q1',
          type: 'single',
          text: 'Which of these best describes where you live at the moment?',
          options: [
            { code: 1, label: 'City' },
            { code: 2, label: 'Town' },
            { code: 3, label: 'Village' },
          ],
        },
      ],
    },
    {
      id: 'P2',
      questions: [
        { id: 'Q2', type: 'numeric', text: 'How old are you?', min: 0, max: 120 },
        { id: 'Q3', type: 'open', text: 'Why?' },
      ],
    },
    { id: 'P3', questions: [{ id: 'Q4', type: 'scale', text: 'How likely are you to recommend us?', min: 0, max: 10 }] },
  ],
};

test('Studio feedback V2: theme switch, builder, conditions, demos, page IDs and links', async ({ page }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E FB2 ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  // --- 1. Colour mode in the top bar ---
  // A "Page colours" button opens Light / Dark / As per system; the Appearance page shows the same choice.
  const modes = page.getByTestId('mode-toggle');
  const pick = async (name: string) => {
    if ((await modes.getByRole('dialog').count()) === 0) await modes.getByRole('button', { name: /^Page colours/ }).click();
    await modes.getByRole('radio', { name, exact: true }).click();
  };
  await pick('Light');
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'light');
  await pick('Dark');
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark');
  await expect(modes.getByRole('radio', { name: 'Dark', exact: true })).toHaveAttribute('aria-checked', 'true');
  await shot(page, 'fb2-01-mode-toggle', page.locator('.nx-topbar'));
  await modes.getByTestId('mode-appearance-link').click();
  await expect(page.getByRole('heading', { name: 'Application view settings', level: 1 })).toBeVisible();
  await expect(modes.getByRole('button', { name: 'Page colours: Dark' })).toBeVisible();
  await pick('Light');
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'light');
  await page.keyboard.press('Escape');
  await expect(modes.getByRole('dialog')).toHaveCount(0);
  await page.goto('/');

  const headers = { 'x-zapx-csrf': '1' };
  const call = async (path: string, data: unknown, method: 'post' | 'put' = 'post') => {
    const res = await page.request[method](`/api${path}`, { data, headers });
    expect(res.ok(), `${path}: ${await res.text()}`).toBe(true);
    return res.json();
  };
  const project = await call('/projects', { name: 'Feedback V2' });
  const survey = await call(`/projects/${project.id}/surveys`, { name: 'Screener check' });
  await call(`/surveys/${survey.id}/draft`, { definition }, 'put');

  // --- 3 and 8. Compact outline: Page 1, Page 2…, one line each, extras on hover ---
  await page.goto(`/surveys/${survey.id}`);
  const outline = page.getByRole('navigation', { name: 'Survey outline' });
  await expect(outline.getByRole('button', { name: /^Page 1/ })).toBeVisible();
  await expect(outline.getByRole('button', { name: 'Page 3', exact: true })).toBeVisible();
  await expect(outline.getByRole('button', { name: 'P1', exact: true })).toHaveCount(0);
  // The editor opens on the first question, so its page starts open; other pages are collapsed.
  await expect(outline.getByTestId('outline-page').nth(0).getByRole('button', { name: 'Add question', exact: true })).toBeVisible();
  await outline.getByRole('button', { name: 'Collapse Page 1' }).click();
  // Pages are collapsed: question labels only; "+" opens a page to show IDs, types and its links.
  await shot(page, 'fb2-02-outline-collapsed', outline);
  await expect(outline.getByRole('button', { name: 'Add question', exact: true }).first()).toBeHidden();
  await outline.getByTestId('outline-page').nth(1).hover();
  await expect(outline.getByRole('button', { name: 'Add question', exact: true }).first()).toBeHidden();
  await expect(outline.locator('.outline-id').first()).toBeHidden();
  await outline.getByRole('button', { name: 'Expand Page 2' }).click();
  await expect(outline.getByTestId('outline-page').nth(1).getByRole('button', { name: 'Add question', exact: true })).toBeVisible();
  await expect(outline.getByTestId('outline-page').nth(1).locator('.outline-id').first()).toBeVisible();
  await expect(outline.getByTestId('outline-page').nth(0).getByRole('button', { name: 'Add question', exact: true })).toBeHidden();
  await shot(page, 'fb2-02-outline-open', outline);
  await outline.getByRole('button', { name: 'Collapse Page 2' }).click();
  await expect(outline.getByRole('button', { name: 'Add question', exact: true }).first()).toBeHidden();
  await outline.getByRole('button', { name: 'Expand all' }).click();
  await expect(outline.getByRole('button', { name: 'Add question', exact: true })).toHaveCount(3);
  for (const b of await outline.getByRole('button', { name: 'Add question', exact: true }).all()) await expect(b).toBeVisible();
  await outline.getByRole('button', { name: 'Collapse all' }).click();
  await expect(outline.getByRole('button', { name: 'Add question', exact: true }).first()).toBeHidden();
  const label = outline.getByRole('button', { name: /^Page 1/ }).locator('.outline-label');
  expect(await label.evaluate((el) => getComputedStyle(el).textOverflow)).toBe('ellipsis');

  // --- 4. Optional page fields stay hidden until used; 9. Page IDs are made safe as typed ---
  await outline.getByRole('button', { name: 'Page 2', exact: true }).click();
  // The page title section (title, description, image) is always shown (Kunal, 2026-12-17).
  await expect(page.getByTestId('page-title-section')).toBeVisible();
  await expect(page.getByRole('button', { name: '+ Add display condition' })).toBeVisible();
  await expect(page.getByLabel('Show this page only if')).toHaveCount(0);
  await page.getByLabel('Page ID').fill('Page 2 intro');
  await expect(page.getByLabel('Page ID')).toHaveValue('Page_2_intro');
  await shot(page, 'fb2-03-page-form', page.locator('section.panel').filter({ has: page.getByLabel('Page ID') }));

  // --- 5 and 6. Condition builder: earlier questions only, plain operators, writes = logic ---
  await page.getByRole('button', { name: '+ Add display condition' }).click();
  const builder = page.getByTestId('condition-builder');
  await builder.getByRole('button', { name: '+ Rule' }).click();
  const questionPick = builder.getByLabel('Question');
  const offered = await questionPick.locator('option').allTextContents();
  expect(offered.some((o) => o.startsWith('Q1'))).toBe(true);
  expect(offered.some((o) => o.startsWith('Q2') || o.startsWith('Q4'))).toBe(false);
  await builder.getByLabel('Answer').selectOption('2');
  await expect(builder.locator('.cond-preview')).toHaveText('Q1 == 2');
  await shot(page, 'fb2-04-condition-builder', page.locator('section.panel').filter({ has: page.getByLabel('Page ID') }));
  await builder.getByRole('button', { name: 'Edit as text' }).click();
  const text = page.getByTestId('condition-text').getByRole('textbox');
  await text.fill('Q1 = 1');
  await text.blur();
  await expect(text).toHaveValue('Q1 == 1');
  await page.getByRole('button', { name: 'Use the builder' }).click();
  await expect(page.getByTestId('condition-builder').getByLabel('Answer')).toHaveValue('1');

  // Question: hidden extras, a validation with the builder, the question's own variable offered
  await outline.getByRole('button', { name: /^Q3/ }).click();
  await expect(page.getByRole('button', { name: '+ Add help text' })).toBeVisible();
  await expect(page.getByRole('button', { name: '+ Add validation' })).toBeVisible();
  await page.getByRole('button', { name: '+ Add display condition' }).click();
  const qOptions = await page
    .getByTestId('condition-builder')
    .getByRole('button', { name: '+ Rule' })
    .click()
    .then(() => page.getByTestId('condition-builder').getByLabel('Question').locator('option').allTextContents());
  // Q2 is earlier on the same page, Q3 itself and Q4 (a later page) are not offered.
  expect(qOptions.map((o) => o.split(' ')[0])).toEqual(['Q1', 'Q2']);

  // --- 9. Save works although the page ID started with a space in it; a bad ID from JSON is fixed ---
  await page.getByRole('button', { name: /^Save/ }).first().click();
  await expect(page.getByText(/Saved draft v/)).toBeVisible();

  // --- 2. Demo of a question type, and 7. the question preview pop-up ---
  // The demo shows when the mouse rests on a type in the "New question" picker (2026-12-16).
  await outline.getByTestId('new-question').click();
  const picker = page.getByRole('dialog', { name: 'New question' });
  await page.mouse.move(2, 2);
  await picker.getByTestId('question-type-card').first().getByRole('button', { name: /^Add / }).hover();
  const peek = page.getByTestId('type-demo-peek');
  await expect(peek.locator('.zx-card')).toBeVisible();
  await shot(page, 'fb2-05-type-demo');
  await page.mouse.move(2, 2);
  await expect(peek).toBeHidden();
  await picker.getByRole('button', { name: 'Close' }).click();
  await expect(picker).toBeHidden();
  await outline.getByRole('button', { name: /^Q1/ }).click();
  await page.getByTestId('question-preview').click();
  await expect(page.getByTestId('question-demo').getByText('Which of these best describes')).toBeVisible();
  await page.getByTestId('question-demo').getByLabel('Town').check();
  await page.getByTestId('question-demo').getByRole('button', { name: 'Next' }).click();
  await expect(page.getByTestId('preview-outcome')).toContainText('complete');
  await page.getByTestId('question-demo').getByRole('button', { name: 'Close' }).click();

  // --- 10, 11 and 12. Publish: test and live links shown ---
  await call(`/projects/${project.id}/vendors`, { name: 'Panel', code: 'PN' });
  await autoLaunchOnline(page);
  await page
    .getByRole('button', { name: /^Publish/ })
    .first()
    .click();
  const dialog = page.getByTestId('published-dialog');
  // 2026-12 revamp: the permanent public link and test link, then each vendor's live link.
  await expect(dialog.getByLabel('Public survey link')).toHaveValue(new RegExp(`/s/${survey.id}$`));
  await expect(dialog.getByLabel('Test link', { exact: true })).toHaveValue(/\?test=[0-9a-f]{32}&uid=$/);
  await dialog.getByRole('tab', { name: 'Vendor links' }).click();
  // 2026-12-11: each vendor's live and test link share one address; the test link adds &test=… before uid=.
  const live = await dialog.getByLabel('Live link for Panel').inputValue();
  expect(live).toMatch(/\?vid=PN&uid=$/);
  await expect(dialog.getByLabel('Test link for Panel')).toHaveValue(
    new RegExp(`^${live.replace(/[?.]/g, '\\$&').replace(/&uid=$/, '')}&test=[0-9a-f]{32}&uid=$`),
  );
  // Kunal 2026-12-24: after publishing, the number of completes needed is asked.
  const target = dialog.getByTestId('survey-target');
  await target.getByRole('button', { name: 'Save target' }).click();
  await expect(target.getByRole('spinbutton')).toHaveAttribute('aria-invalid', 'true');
  await target.getByLabel(/Completes needed/).fill('100');
  await target.getByRole('button', { name: 'Save target' }).click();
  await expect(target.getByRole('button', { name: 'Saved' })).toBeVisible();
  expect((await (await page.request.get(`/api/surveys/${survey.id}`)).json()).targetCompletes).toBe(100);
  // Issue #144: no project page any more; its old address opens the survey's own Vendors & redirects tab.
  await page.goto(`/projects/${project.id}`);
  await expect(page).toHaveURL(new RegExp(`/surveys/${survey.id}\\?tab=vendors`));
  // The vendor also shows under the survey's launch country, so take the vendor table's row.
  await expect(
    page
      .getByTestId('survey-vendors')
      .getByRole('cell', { name: /Panel vid=PN/ })
      .first(),
  ).toBeVisible();
});
