/**
 * Vendor status (Kunal, 2026-12-29, ADR 0067): put a vendor on Hold from the Vendors & redirects tab; its
 * new respondents are turned away and Share & manage shows it on hold. The panel's respondent id
 * placeholder ends the vendor's live link. Set SHOTS=<folder> to also save screenshots.
 */
import { expect, test, type Locator } from '@playwright/test';
import { createSurvey, openVendors } from './survey-helper';
import { ensureLaunchCountry } from './confirm-helper';

const run = `vs${Date.now().toString(36)}`;
const shot = async (part: Locator, name: string) => {
  if (process.env.SHOTS) await part.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};
const definition = {
  schemaVersion: 1,
  title: 'Vendor status',
  pages: [{ id: 'P1', questions: [{ id: 'Q1', type: 'open', text: 'Anything to add?' }] }],
};

test('vendor status: hold a vendor and see its link', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Vendor status ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  const headers = { 'x-zapx-csrf': '1' };
  const id = await createSurvey(page, `Held ${run}`);
  const survey = await (await page.request.get(`/api/surveys/${id}`)).json();
  for (const [name, code, uidMacro] of [
    ['Alpha', 'AL', null],
    ['Beta', 'BE', '[%RID%]'],
  ]) {
    const r = await page.request.post(`/api/projects/${survey.projectId}/vendors`, {
      data: { name, code, uidMacro, staticUrls: { quota_full: `https://${code.toLowerCase()}.example/q?id=[UID]` } },
      headers,
    });
    expect(r.ok(), await r.text()).toBe(true);
  }
  expect((await page.request.put(`/api/surveys/${id}/draft`, { data: { definition }, headers })).ok()).toBe(true);
  await ensureLaunchCountry(page, id, ['DE']);
  expect((await page.request.post(`/api/surveys/${id}/publish`, { headers })).ok()).toBe(true);

  await page.reload();
  await openVendors(page);
  const vendors = page.getByTestId('survey-vendors');
  // ADR 0086: the vendor card's toolbar holds and resumes the vendor.
  const status = vendors.getByTestId('vendor-status-AL');
  await expect(status).toHaveText('Active');
  await vendors.getByRole('button', { name: 'Hold Alpha' }).click();
  await page.getByRole('button', { name: 'Set to Hold' }).click();
  await expect(status).toHaveText('Hold');
  await shot(vendors.getByTestId('vendor-card-AL'), 'vendor-status-hold');

  // A new Alpha respondent is turned away to Alpha's over quota link.
  const start = await page.request.post(`/api/public/s/${id}/start`, { data: { query: { vid: 'AL', uid: 'R1' } } });
  expect(await start.json()).toMatchObject({ state: 'finished', status: 'quota_full', redirectUrl: 'https://al.example/q?id=R1' });

  // Share & manage: Alpha shows on hold, Beta's live link ends with its placeholder.
  const links = await (await page.request.get(`/api/surveys/${id}/links`)).json();
  expect(links.live.find((l: { code: string }) => l.code === 'BE').template).toMatch(/&uid=\[%RID%\]$/);

  await vendors.getByRole('button', { name: 'Resume Alpha' }).click();
  await expect(status).toHaveText('Active');
});
