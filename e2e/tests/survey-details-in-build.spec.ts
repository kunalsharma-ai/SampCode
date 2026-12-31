/**
 * Survey name and description (Kunal, 2026-12-28): asked in Create a survey, edited at the top of Build
 * ("Survey details"), no longer a Details card in Share & manage. A live survey whose questions are locked
 * shows the same card above its question list in Share & manage, so it is renamed without unlocking.
 * Set SHOTS=<folder> to also save screenshots.
 */
import { expect, test, type Page } from '@playwright/test';

const run = `sd${Date.now().toString(36)}`;
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};
const definition = {
  schemaVersion: 1,
  title: 'Brand study',
  pages: [{ id: 'P1', title: 'Screener', questions: [{ id: 'AGE', type: 'numeric', text: 'How old are you?', min: 0, max: 120 }] }],
};

test('survey title and description are asked at creation and edited in Build, not Share & manage', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Details ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  // 1. Create a survey asks for the title and the description.
  await page.getByTestId('dashboard-new-survey').click();
  const dialog = page.getByRole('dialog', { name: 'Create a survey' });
  await expect(dialog.getByTestId('create-survey-client')).toBeEnabled();
  await dialog.getByTestId('create-survey-client').selectOption({ label: 'No client' });
  await dialog.getByLabel('Survey title').fill(`Brand ${run}`);
  await dialog.getByLabel('Description (optional)').fill('Quarterly brand tracker for the retail panel.');
  await shot(page, 'create-survey-description');
  await dialog.getByRole('button', { name: 'Create survey' }).click();
  await expect(page.getByRole('heading', { level: 1, name: `Brand ${run}` })).toBeVisible();
  const id = new URL(page.url()).pathname.split('/').pop()!;
  const detail = await (await page.request.get(`/api/surveys/${id}`)).json();
  expect(detail.description).toBe('Quarterly brand tracker for the retail panel.');

  // 2. Build: Survey details at the top, filled in, and saving renames the survey.
  await page.goto(`/surveys/${id}?tab=build`);
  const card = page.getByTestId('survey-details');
  await expect(card.getByLabel('Survey title')).toHaveValue(`Brand ${run}`);
  await expect(card.getByLabel('Description')).toHaveValue('Quarterly brand tracker for the retail panel.');
  await expect(card.getByRole('button', { name: 'Save details' })).toBeDisabled();
  await card.getByLabel('Survey title').fill(`Brand tracker ${run}`);
  await card.getByRole('button', { name: 'Save details' }).click();
  await expect(card).toContainText('Saved.');
  await expect(page.getByRole('heading', { level: 1, name: `Brand tracker ${run}` })).toBeVisible();
  await shot(page, 'build-survey-details');

  // 4. Live survey (questions locked, Build hidden): the card shows above the locked question list.
  const headers = { 'x-zapx-csrf': '1' };
  expect((await page.request.put(`/api/surveys/${id}/draft`, { data: { definition }, headers })).ok()).toBe(true);
  const countries = await page.request.put(`/api/surveys/${id}/countries`, {
    data: { linkMode: 'COMMON', list: [{ code: 'IN', target: null, vendorIds: [] }] },
    headers,
  });
  expect(countries.ok(), await countries.text()).toBe(true);
  const published = await page.request.post(`/api/surveys/${id}/publish`, { headers });
  expect(published.ok(), await published.text()).toBe(true);
  await page.goto(`/surveys/${id}?tab=share`);
  await expect(page.getByRole('tab', { name: 'Build' })).toHaveCount(0);
  // 3. Share & manage (shown once published, Kunal 2026-12-30) has no Details card any more.
  await expect(page.getByTestId('manage-side')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Details', exact: true })).toHaveCount(0);
  await expect(page.getByTestId('survey-details')).toHaveCount(0);
  await shot(page, 'share-manage-no-details');

  await page.getByTestId('view-live-questions').click();
  const liveCard = page.getByTestId('survey-details');
  await liveCard.getByLabel('Description').fill('Wave 2 of the brand tracker.');
  await liveCard.getByRole('button', { name: 'Save details' }).click();
  await expect(liveCard).toContainText('Saved.');
  await shot(page, 'live-survey-details');
  expect((await (await page.request.get(`/api/surveys/${id}`)).json()).description).toBe('Wave 2 of the brand tracker.');
});
