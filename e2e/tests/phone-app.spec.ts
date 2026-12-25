/**
 * The phone app (ADR 0056), through the real UI: the survey's "Record phone calls" option, the Phone
 * button (only once published) that opens Fieldwork calls with a confirmation pop-up, and the phone
 * app survey list with status, calls and recording per survey. Twilio is the stand-in from global-setup.
 */
import { expect, test, type Page } from '@playwright/test';

const run = `pha${Date.now().toString(36)}`;
const csrf = { 'x-zapx-csrf': '1' };
const shot = async (p: Page, name: string) => {
  if (!process.env.SHOTS) return;
  await p.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};
const definition = {
  schemaVersion: 1,
  title: 'Phone panel study',
  pages: [
    {
      id: 'P1',
      questions: [
        {
          type: 'single',
          id: 'Q1',
          text: 'Do you own a car?',
          options: [
            { code: 1, label: 'Yes' },
            { code: 2, label: 'No' },
          ],
        },
      ],
    },
  ],
};

test('record calls, Phone button with confirmation, and phone app surveys with their calls', async ({ page }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Phone app ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Projects' })).toBeVisible();

  const project = await (await page.request.post('/api/projects', { data: { name: 'Phone study' }, headers: csrf })).json();
  const make = async (name: string) => {
    const s = await (await page.request.post(`/api/projects/${project.id}/surveys`, { data: { name }, headers: csrf })).json();
    expect((await page.request.put(`/api/surveys/${s.id}/draft`, { data: { definition }, headers: csrf })).ok()).toBe(true);
    return s.id as string;
  };
  const draftId = await make('Draft phone survey');
  const surveyId = await make('Car owners by phone');
  expect((await page.request.post(`/api/surveys/${surveyId}/publish`, { headers: csrf })).ok()).toBe(true);

  // Before publishing: the recording option is there, the Phone button is not usable yet.
  await page.goto(`/surveys/${draftId}?tab=share`);
  const draftCard = page.getByTestId('phone-app-card');
  await expect(draftCard).toBeVisible();
  await expect(draftCard.getByTestId('phone-button')).toBeDisabled();
  await expect(draftCard).toContainText('Publish the survey first');

  // Published: switch call recording on, edit the notice, then press Phone.
  await page.goto(`/surveys/${surveyId}?tab=share`);
  const card = page.getByTestId('phone-app-card');
  await card.getByLabel('Record phone calls').check();
  await expect(card.getByLabel(/Recording notice/)).toBeVisible();
  await card.getByLabel(/Recording notice/).fill('This call is recorded for quality.');
  await card.getByRole('button', { name: 'Save notice' }).click();
  await expect(card.getByRole('button', { name: 'Save notice' })).toHaveCount(0);
  await card.scrollIntoViewIfNeeded();
  await shot(page, 'phone-app-card');
  await card.getByTestId('phone-button').click();

  // Fieldwork calls with the confirmation pop-up.
  await expect(page).toHaveURL(new RegExp(`/calls\\?add=${surveyId}`));
  const dialog = page.getByTestId('phone-add-dialog');
  await expect(dialog).toContainText('Add survey to the phone app?');
  await expect(dialog).toContainText('Car owners by phone');
  await expect(dialog.getByTestId('phone-add-record')).toBeChecked();
  await shot(page, 'phone-app-confirm');
  await dialog.getByTestId('phone-add-confirm').click();
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/\/calls$/);
  const row = page.getByTestId(`phone-survey-${surveyId}`);
  await expect(row).toContainText('Car owners by phone');
  await expect(row).toContainText('Live');
  await expect(row.locator('td').nth(2)).toHaveText('On');

  // A call started in the app (same API the Android app uses) appears under the survey with its status.
  const call = await page.request.post(`/api/phone/surveys/${surveyId}/calls`, {
    data: { name: 'Riya Sen', phone: '+44 20 7946 0999', note: 'Evenings only' },
    headers: csrf,
  });
  expect(call.ok()).toBe(true);
  await page.reload();
  await expect(row.locator('td').nth(3)).toHaveText('1');
  await row.getByRole('button', { name: 'View calls' }).click();
  const calls = page.getByTestId('phone-calls');
  await expect(calls).toContainText('Riya Sen');
  await expect(calls).toContainText('…999');
  await expect(calls).toContainText('On a call');
  await expect(calls).toContainText('Evenings only');
  await shot(page, 'phone-app-surveys');

  // "+ Add survey to phone app" lists published surveys only; the draft is not offered.
  await page.getByTestId('phone-add-open').click();
  const pick = page.getByTestId('phone-add-dialog');
  const select = pick.getByTestId('phone-add-survey');
  // The list loads after the pop-up opens.
  await expect(select.locator('option', { hasText: 'Car owners by phone' })).toHaveCount(1);
  await expect(select.locator('option', { hasText: 'Draft phone survey' })).toHaveCount(0);
  await pick.getByRole('button', { name: 'Cancel' }).click();

  // Taking it out of the phone app.
  await row.getByRole('button', { name: 'Take Car owners by phone out of the phone app' }).click();
  await expect(page.getByTestId(`phone-survey-${surveyId}`)).toHaveCount(0);
});
