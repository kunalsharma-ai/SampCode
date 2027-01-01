/**
 * Page layouts (Kunal 2027-01-01, "build all three"): All surveys opens as a board with Live / Drafts / Closed
 * columns and keeps the list as a second view; Companies shows a roster with a big profile and keeps the table;
 * the survey page puts its tabs in a side rail. The same controls stay on every layout.
 * Set SHOTS=<folder> to also save screenshots.
 */
import { expect, test, type Page } from '@playwright/test';

const run = `lay${Date.now().toString(36)}`;
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

// The other specs start on the list view; this one starts with nothing chosen, like a new member.
test.use({ storageState: { cookies: [], origins: [] } });

test('page layouts: survey board, company profiles, survey tabs rail', async ({ page }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Layouts ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  const headers = { 'x-zapx-csrf': '1' };
  const call = async (path: string, data: unknown) => {
    const res = await page.request.post(`/api${path}`, { data, headers });
    expect(res.ok(), `${path}: ${await res.text()}`).toBe(true);
    return res.json();
  };
  const acme = await call('/companies', { kind: 'CLIENT', name: 'Acme Layout', contactName: 'Asha Rao', email: 'asha@acme.test' });
  await call('/companies', { kind: 'CLIENT', name: 'Beta Layout', contactName: 'Ben Roy' });
  const survey = await call('/surveys', { name: `Board study ${run}`, clientId: acme.id });

  // --- All surveys: the board is the default; the draft sits in the Drafts column with the usual actions.
  await page.goto('/surveys');
  const board = page.getByTestId('survey-board');
  await expect(board).toBeVisible();
  await expect(page.getByTestId('survey-table')).toHaveCount(0);
  const drafts = page.getByTestId('survey-lane-draft');
  const card = drafts.getByTestId('survey-card').filter({ hasText: `Board study ${run}` });
  await expect(card).toBeVisible();
  await expect(card.getByTestId('survey-client')).toHaveText('Acme Layout');
  await expect(card.getByRole('link', { name: 'Edit' })).toBeVisible();
  await expect(card.getByRole('button', { name: `Copy the link of Board study ${run}` })).toBeVisible();
  await expect(card.getByRole('button', { name: `Archive Board study ${run}` })).toBeEnabled();
  await expect(page.getByTestId('survey-lane-live')).toContainText('No live surveys on this page.');
  await shot(page, 'layouts-survey-board');
  // Customize columns still works on the board: ticked columns show on each card.
  await page.getByTestId('customize-columns').click();
  await page.getByRole('checkbox', { name: 'Terminations' }).check();
  await page.keyboard.press('Escape');
  await expect(card).toContainText('Terminations: 0');
  // The list view is one press away and is remembered.
  await page.getByRole('radio', { name: 'List' }).click();
  await expect(page.getByTestId('survey-table')).toContainText(`Board study ${run}`);
  await page.reload();
  await expect(page.getByTestId('survey-table')).toBeVisible();
  await page.getByRole('radio', { name: 'Board' }).click();
  await expect(board).toBeVisible();

  // --- Companies: roster + profile; picking a company shows its details, Edit opens the form on the right.
  await page.goto('/companies');
  const list = page.getByTestId('companies-list');
  await expect(list.getByTestId('company-profile')).toBeVisible();
  await page
    .getByTestId('company-Beta Layout')
    .getByRole('button', { name: /Beta Layout/ })
    .click();
  await expect(list.getByTestId('company-profile')).toContainText('Ben Roy');
  await page
    .getByTestId('company-Acme Layout')
    .getByRole('button', { name: /Acme Layout/ })
    .click();
  const profile = list.getByTestId('company-profile');
  await expect(profile).toContainText('asha@acme.test');
  await expect(profile.getByTestId('company-profile-numbers')).toContainText('1');
  await expect(profile.getByRole('link', { name: `Board study ${run}` })).toBeVisible();
  await shot(page, 'layouts-companies');
  await page.getByPlaceholder('Find a company').fill('beta');
  await expect(page.getByTestId('company-Acme Layout')).toHaveCount(0);
  await page.getByPlaceholder('Find a company').fill('');
  await page.getByRole('button', { name: 'Edit Acme Layout' }).click();
  await expect(page.getByTestId('company-editor')).toBeVisible();
  await page.getByTestId('company-editor').getByRole('button', { name: 'Cancel' }).click();
  // The table stays as a view with every column.
  await page.getByRole('radio', { name: 'Table' }).click();
  await expect(list.getByRole('columnheader', { name: 'Redirect end links' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Remove Beta Layout' })).toBeVisible();
  await page.getByRole('radio', { name: 'Profiles' }).click();

  // --- Survey page: the tabs sit in a side rail beside the work area.
  await page.goto(`/surveys/${survey.id}`);
  const rail = page.getByRole('navigation', { name: 'Survey sections menu' });
  await expect(rail.getByRole('tablist', { name: 'Survey sections' })).toBeVisible();
  await rail.getByRole('tab', { name: 'QA lab' }).click();
  await expect(rail.getByRole('tab', { name: 'QA lab' })).toHaveAttribute('aria-selected', 'true');
  const railBox = await rail.boundingBox();
  const mainBox = await page.locator('.sc-cockpit-main').boundingBox();
  expect(railBox && mainBox && railBox.x + railBox.width <= mainBox.x).toBe(true);
  await shot(page, 'layouts-survey-rail');
});
