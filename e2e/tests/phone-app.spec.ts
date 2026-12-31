/**
 * The phone app (ADR 0059), through the real UI: the survey's "Record phone calls" option, the Phone
 * button (only once published) that opens Fieldwork calls with a confirmation pop-up, and the phone
 * app survey list with status, calls and recording per survey. Twilio is the stand-in from global-setup.
 */
import { expect, test, type Page } from '@playwright/test';
import { ensureLaunchCountry } from './confirm-helper';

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
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  const project = await (await page.request.post('/api/projects', { data: { name: 'Phone study' }, headers: csrf })).json();
  const make = async (name: string) => {
    const s = await (await page.request.post(`/api/projects/${project.id}/surveys`, { data: { name }, headers: csrf })).json();
    expect((await page.request.put(`/api/surveys/${s.id}/draft`, { data: { definition }, headers: csrf })).ok()).toBe(true);
    return s.id as string;
  };
  const draftId = await make('Draft phone survey');
  const surveyId = await make('Car owners by phone');
  await ensureLaunchCountry(page, surveyId);
  expect((await page.request.post(`/api/surveys/${surveyId}/publish`, { headers: csrf })).ok()).toBe(true);

  // Before publishing there is no Share & manage tab (Kunal, 2026-12-30), so no phone card yet.
  await page.goto(`/surveys/${draftId}?tab=share`);
  await expect(page.getByTestId('tab-after-publish')).toContainText('Share & manage opens once the survey is published');
  await expect(page.getByTestId('phone-app-card')).toHaveCount(0);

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
  await expect(row.locator('td').nth(4)).toHaveText('1');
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

/**
 * Kunal 2026-12-26: the survey top bar has a phone icon instead of Voice. A phone survey opens its
 * calls in Fieldwork; any other survey first asks to launch as a phone survey. Every survey is
 * launched either online or by phone, chosen at its first publish.
 */
test('top bar phone icon and the online or phone launch choice', async ({ page }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Launch mode ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`launch-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  const project = await (await page.request.post('/api/projects', { data: { name: 'Launch study' }, headers: csrf })).json();
  const make = async (name: string) => {
    const s = await (await page.request.post(`/api/projects/${project.id}/surveys`, { data: { name }, headers: csrf })).json();
    expect((await page.request.put(`/api/surveys/${s.id}/draft`, { data: { definition }, headers: csrf })).ok()).toBe(true);
    return s.id as string;
  };
  const byIcon = await make('Launched from the phone icon');
  const byPhone = await make('Launched as phone survey');
  const online = await make('Launched online');

  // No Voice button any more; the phone icon asks first, publishes and opens the survey's calls.
  await page.goto(`/surveys/${byIcon}`);
  await expect(page.getByRole('button', { name: 'Voice' })).toHaveCount(0);
  await shot(page, 'header-phone-icon');
  await page.getByTestId('header-phone').click();
  const confirm = page.getByTestId('launch-mode-dialog');
  await expect(confirm).toContainText('as a phone survey?');
  await expect(confirm.getByTestId('launch-online')).toHaveCount(0);
  // Kunal 2026-12-26: the launch pop-up lists the interviewers to assign; an admin adds a new one right there.
  const people = confirm.getByTestId('phone-interviewers');
  await expect(people).toContainText('No interviewers yet.');
  await people.getByTestId('phone-interviewer-add').click();
  await people.getByLabel('Interviewer name').fill('Neha Rao');
  await people.getByLabel('Interviewer email').fill(`neha-${run}@test.zapx`);
  await people.getByLabel('Interviewer password').fill('neha-phone-pass-1');
  await people.getByTestId('phone-interviewer-save').click();
  await expect(people.getByLabel('Assign Neha Rao')).toBeChecked();
  await expect(people.getByTestId('phone-interviewers-count')).toHaveText('1 assigned');
  // Kunal 2026-12-28 (ADR 0064): no survey launches without a market; the pop-up asks for the first country.
  const market = confirm.getByTestId('launch-country');
  await expect(market).toBeVisible();
  await expect(confirm.getByTestId('launch-country-hint')).toHaveText('Choose a country to launch this survey.');
  await expect(confirm.getByRole('button', { name: 'Publish and launch by phone' })).toBeDisabled();
  await market.getByTestId('launch-country-select').selectOption('IN');
  await market.getByLabel('Completes wanted in this country').fill('200');
  await expect(confirm.getByTestId('launch-country-hint')).toHaveCount(0);
  await shot(page, 'header-phone-confirm');
  await confirm.getByRole('button', { name: 'Publish and launch by phone' }).click();
  await expect(page).toHaveURL(new RegExp(`/calls\\?survey=${byIcon}`));
  const row = page.getByTestId(`phone-survey-${byIcon}`);
  await expect(row).toContainText('Launched from the phone icon');
  await expect(row.getByTestId('phone-survey-interviewers')).toHaveText('Neha Rao');
  // The open row lets the interviewers be changed too.
  await expect(page.getByTestId('phone-interviewers').getByLabel('Assign Neha Rao')).toBeChecked();
  await expect(row.getByRole('button', { name: 'Hide calls' })).toBeVisible();
  await expect(page.getByText('No calls yet.')).toBeVisible();
  await shot(page, 'header-phone-calls');

  // Kunal 2026-12-31: once published, the phone icon is off (online or phone is fixed at the first publish),
  // and so is Publish until the draft differs from the live version.
  await page.goto(`/surveys/${byIcon}`);
  await expect(page.getByTestId('launch-mode')).toHaveText('phone survey');
  await expect(page.getByTestId('header-phone')).toBeDisabled();
  await expect(page.getByTestId('header-phone')).toHaveAttribute('data-tip', /Launched as a phone survey/);
  await expect(page.getByTestId('header-publish')).toBeDisabled();
  await expect(page.getByTestId('header-publish')).toHaveAttribute('data-tip', /Already published/);

  // The first Publish asks online or phone. Phone adds it to the phone app and opens its calls.
  await page.goto(`/surveys/${byPhone}`);
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  const launch = page.getByTestId('launch-mode-dialog');
  await expect(launch).toContainText('How will you launch');
  // Online lists no interviewers; Phone survey does, with the team's interviewers to tick.
  await expect(launch.getByTestId('phone-interviewers')).toHaveCount(0);
  await launch.getByTestId('launch-phone').check();
  await launch.getByLabel('Assign Neha Rao').check();
  await launch.getByTestId('launch-country-select').selectOption('GB');
  await shot(page, 'launch-mode-dialog');
  await launch.getByTestId('launch-confirm').click();
  await expect(page).toHaveURL(new RegExp(`/calls\\?survey=${byPhone}`));
  await expect(page.getByTestId(`phone-survey-${byPhone}`)).toBeVisible();
  await expect(page.getByTestId(`phone-survey-${byPhone}`).getByTestId('phone-survey-interviewers')).toHaveText('Neha Rao');
  // The published panel and Share & manage of a phone survey show its interviewers.
  await page.goto(`/surveys/${byPhone}?tab=share`);
  await expect(page.getByTestId('phone-app-card').getByLabel('Assign Neha Rao')).toBeChecked();
  // The country chosen at launch is the survey's first country, with its completes target.
  const countries = await (await page.request.get(`/api/surveys/${byIcon}/countries`)).json();
  expect(countries.list).toEqual([expect.objectContaining({ code: 'IN', name: 'India', target: 200 })]);

  // Online: published as before, not in the phone app.
  await page.goto(`/surveys/${online}`);
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  // Kunal 2026-12-31: a multi-country survey picks all its countries in the launch pop-up.
  const onlineLaunch = page.getByTestId('launch-mode-dialog');
  await onlineLaunch.getByTestId('launch-country-select').selectOption('US');
  await onlineLaunch.getByTestId('launch-country-add').click();
  await expect(onlineLaunch.getByTestId('launch-country-add')).toBeDisabled();
  // A country already picked is not offered again.
  await expect(onlineLaunch.getByTestId('launch-country-select-2').locator('option[value="US"]')).toHaveCount(0);
  await onlineLaunch.getByTestId('launch-country-select-2').selectOption('GB');
  await onlineLaunch.getByLabel('Completes wanted in country 2').fill('150');
  await onlineLaunch.getByTestId('launch-country-add').click();
  await onlineLaunch.getByTestId('launch-country-select-3').selectOption('DE');
  await onlineLaunch.getByLabel('Remove country 3').click();
  await expect(onlineLaunch.getByTestId('launch-country-row')).toHaveCount(2);
  await shot(page, 'launch-multi-country');
  await onlineLaunch.getByTestId('launch-confirm').click();
  await expect(page.getByTestId('published-dialog')).toBeVisible();
  await expect(page.getByTestId('launch-mode')).toHaveText('online survey');
  const onlineCountries = await (await page.request.get(`/api/surveys/${online}/countries`)).json();
  expect(onlineCountries.list).toEqual([
    expect.objectContaining({ code: 'US', target: null }),
    expect.objectContaining({ code: 'GB', target: 150 }),
  ]);
  // After publishing, every launch country shows in Vendors & redirects › Countries, which can still add more.
  await page.goto(`/surveys/${online}?tab=vendors`);
  const countriesPanel = page.getByTestId('survey-countries');
  await expect(countriesPanel).toContainText('2 countries');
  await expect(countriesPanel.getByTestId('country-US')).toBeVisible();
  await expect(countriesPanel.getByTestId('country-GB')).toBeVisible();
  await expect(countriesPanel.getByTestId('add-country')).toBeVisible();
  if (process.env.SHOTS) await countriesPanel.screenshot({ path: `${process.env.SHOTS}/published-countries.png` });
  await page.goto(`/surveys/${online}`);
  const state = await (await page.request.get(`/api/surveys/${online}/phone`)).json();
  expect(state.inPhoneApp).toBe(false);
  // Published and unchanged: phone and Publish are off.
  await expect(page.getByTestId('header-phone')).toBeDisabled();
  await expect(page.getByTestId('header-phone')).toHaveAttribute('data-tip', /Launched as an online survey/);
  await expect(page.getByTestId('header-publish')).toBeDisabled();
  // A change to the design makes a new version to publish; it keeps the launch choice and does not ask again.
  const draft = (await (await page.request.get(`/api/surveys/${online}/draft`)).json()).version;
  const presentation = { ...draft.presentation, theme: { ...draft.presentation.theme, headerText: 'Launched online, v2' } };
  expect((await page.request.put(`/api/surveys/${online}/draft/presentation`, { data: { presentation }, headers: csrf })).ok()).toBe(true);
  await page.reload();
  await expect(page.getByTestId('header-publish')).toBeEnabled();
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(page.getByText(/Published version 2/)).toBeVisible();
  await expect(page.getByTestId('launch-mode-dialog')).toHaveCount(0);
});
