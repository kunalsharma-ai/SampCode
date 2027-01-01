/**
 * Multi-country surveys (Kunal, 2026-12-26, ADR 0061): add countries in the Vendors & redirects tab, choose
 * one common link or a link per country, and add, edit or remove vendors per country. No special redirect
 * links are needed for a new country; a vendor can get its own end links in one country.
 * Set SHOTS=<folder> to also save screenshots.
 */
import { expect, test, type Locator } from '@playwright/test';
import { createSurvey, openVendors } from './survey-helper';
import { ensureLaunchCountry } from './confirm-helper';

const run = `mc${Date.now().toString(36)}`;
const shot = async (part: Locator, name: string) => {
  if (process.env.SHOTS) await part.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};
const definition = {
  schemaVersion: 1,
  title: 'Countries',
  pages: [{ id: 'P1', questions: [{ id: 'Q1', type: 'open', text: 'Anything to add?' }] }],
};

test('multi-country survey: countries, link per country, vendors per country', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Countries ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  const headers = { 'x-zapx-csrf': '1' };
  const company = await page.request.post('/api/companies', {
    // A complete registration: only complete vendors are offered on surveys (2026-12-30).
    data: {
      kind: 'VENDOR',
      name: 'Gamma',
      code: 'GM',
      contactName: 'Asha Rao',
      email: 'asha@gamma.example',
      country: 'India',
      phone: '9876543210',
      staticUrls: {
        complete: 'https://gamma.example/c?id=[UID]',
        terminate: 'https://gamma.example/t?id=[UID]',
        quota_full: 'https://gamma.example/q?id=[UID]',
        security_reject: 'https://gamma.example/s?id=[UID]',
      },
    },
    headers,
  });
  expect(company.ok(), await company.text()).toBe(true);
  const id = await createSurvey(page, `Global ${run}`);
  const survey = await (await page.request.get(`/api/surveys/${id}`)).json();
  for (const [name, code] of [
    ['Alpha', 'AL'],
    ['Beta', 'BE'],
  ]) {
    const r = await page.request.post(`/api/projects/${survey.projectId}/vendors`, {
      data: { name, code, staticUrls: { terminate: `https://${code.toLowerCase()}.example/t?id=[UID]` } },
      headers,
    });
    expect(r.ok(), await r.text()).toBe(true);
  }
  expect((await page.request.put(`/api/surveys/${id}/draft`, { data: { definition }, headers })).ok()).toBe(true);
  // Launched in Germany (ADR 0064: no launch without a country), with Alpha and Beta.
  await ensureLaunchCountry(page, id, ['DE']);
  expect((await page.request.post(`/api/surveys/${id}/publish`, { headers })).ok()).toBe(true);

  await page.reload();
  await openVendors(page);
  const panel = page.getByTestId('survey-countries');
  await expect(panel.getByRole('heading', { name: 'Countries' })).toBeVisible();
  await expect(panel).toContainText('1 country');
  await expect(panel.getByTestId('country-DE')).toBeVisible();

  // Add a second country: it starts with all the survey's vendors, with their common end links.
  // (typed, picked with Enter); the vendor cards below list it at once.
  await panel.getByLabel('Country to add').fill('fran');
  await expect(panel.getByRole('option', { name: /France/ })).toBeVisible();
  await shot(page.getByTestId('survey-vendors'), 'add-country');
  await panel.getByLabel('Country to add').press('Enter');
  await expect(panel.getByTestId('country-FR')).toBeVisible();
  await expect(page.getByTestId('vendor-country-AL-FR')).toBeVisible();
  // The countries stand above the vendors.
  const top = async (l: Locator) => (await l.boundingBox())!.y;
  expect(await top(panel)).toBeLessThan(await top(page.getByTestId('vendor-card-AL')));
  const de = panel.getByTestId('country-DE');
  const fr = panel.getByTestId('country-FR');
  await de.getByRole('button', { name: /^Vendors in Germany/ }).click();
  await fr.getByRole('button', { name: /^Vendors in France/ }).click();
  await expect(de.getByLabel('Alpha sends to Germany')).toBeChecked();
  await expect(de.getByLabel('Beta sends to Germany')).toBeChecked();
  await expect(fr.getByTestId('end-links-FR-AL')).toHaveText('Same end links as all countries');

  // Per country: remove a vendor, add one from the company list, set a target.
  await fr.getByLabel('Beta sends to France').click();
  await expect(fr.getByLabel('Beta sends to France')).not.toBeChecked();
  await expect(page.getByTestId('vendor-country-BE-FR')).toHaveCount(0);
  await fr.getByLabel('Another vendor for France').selectOption({ label: 'Gamma (vid=GM)' });
  await expect(fr.getByLabel('Gamma sends to France')).toBeChecked();
  // Gamma joined the survey's vendors too, and can now be added to Germany from them.
  await expect(page.getByTestId('vendor-card-GM')).toBeVisible();
  await expect(de.getByLabel('Gamma sends to Germany')).not.toBeChecked();
  await de.getByLabel('Gamma sends to Germany').click();
  await expect(de.getByLabel('Gamma sends to Germany')).toBeChecked();
  await de.getByLabel('Target completes for Germany').fill('250');
  await de.getByLabel('Target completes for Germany').press('Enter');
  await expect(de.getByTestId('country-completes-DE')).toHaveText('0 / 250 completes');

  // Own end links for Alpha in France only.
  await fr.getByTestId('country-vendor-FR-AL').getByRole('button', { name: 'End links', exact: true }).click();
  const ends = fr.getByTestId('country-end-links-FR-AL');
  await ends.getByLabel('Different end links for France').check();
  await ends.getByLabel('FR Terminate URL').fill('https://al.example/fr?id=[UID]');
  await ends.getByRole('button', { name: 'Save end links' }).click();
  await expect(fr.getByTestId('end-links-FR-AL')).toHaveText('Own end links for France');
  await expect(de.getByTestId('end-links-DE-AL')).toHaveText('Same end links as all countries');
  // Edit vendor opens the vendor editor.
  await de.getByTestId('country-vendor-DE-BE').getByRole('button', { name: 'Edit vendor' }).click();
  await expect(page.getByTestId('vendor-editor').getByLabel('Vendor ID on links (vid)')).toHaveValue('BE');
  await page.getByTestId('vendor-editor').getByRole('button', { name: 'Close' }).click();
  await fr.getByTestId('country-vendor-FR-AL').getByRole('button', { name: 'End links', exact: true }).click();
  await shot(panel, 'countries-panel');
  await fr.getByTestId('country-vendor-FR-AL').getByRole('button', { name: 'End links', exact: true }).click();

  const saved = await (await page.request.get(`/api/surveys/${id}/countries`)).json();
  expect(saved.list.map((c: { code: string; vendorIds: string[] }) => [c.code, c.vendorIds.length])).toEqual([
    ['DE', 3],
    ['FR', 2],
  ]);

  // Common link (default): vendors keep one link each.
  await page.getByRole('tab', { name: 'Share & manage' }).click();
  await page.getByRole('tab', { name: 'Vendor links' }).click();
  await expect(page.getByTestId('common-country-links')).toContainText('Germany, France');
  await expect(page.getByLabel('Live link for Alpha', { exact: true })).toHaveValue(/\?vid=AL&uid=$/);

  // A different link for each country.
  await openVendors(page);
  await panel.getByText(/^Survey links:/).click();
  await panel.getByLabel('A different link for each country').check();
  await expect(panel.getByTestId('country-link-mode-hint')).toContainText('cc=<country>');
  await page.getByRole('tab', { name: 'Share & manage' }).click();
  await page.getByRole('tab', { name: 'Vendor links' }).click();
  const deLinks = page.getByTestId('country-links-DE');
  await expect(deLinks.getByLabel('Live link for Alpha · Germany')).toHaveValue(/\?vid=AL&cc=DE&uid=$/);
  await expect(deLinks.getByLabel('Test link for Alpha · Germany')).toHaveValue(/\?vid=AL&cc=DE&test=[0-9a-f]{32}&uid=$/);
  await expect(page.getByTestId('country-links-FR').getByLabel('Live link for Beta · France')).toHaveCount(0);
  await expect(page.getByTestId('country-links-FR').getByLabel('Live link for Gamma · France')).toHaveValue(/\?vid=GM&cc=FR&uid=$/);
  await shot(page.getByTestId('country-links'), 'country-links');

  // The link icon on a vendor card opens a pop-up with the vendor's live + test link per market (no new tab).
  await openVendors(page);
  await page.getByTestId('vendor-card-AL').getByRole('button', { name: 'Survey links for Alpha' }).click();
  const dlg = page.getByTestId('vendor-links-dialog-AL');
  await expect(dlg.getByRole('heading', { name: /Survey links for Alpha/ })).toBeVisible();
  await expect(dlg.getByLabel('Live link for Alpha · Germany (DE)')).toHaveValue(/\?vid=AL&cc=DE&uid=$/);
  await expect(dlg.getByLabel('Test link for Alpha · Germany (DE)')).toHaveValue(/\?vid=AL&cc=DE&test=[0-9a-f]{32}&uid=$/);
  await expect(dlg.getByLabel('Live link for Alpha · France (FR)')).toHaveValue(/\?vid=AL&cc=FR&uid=$/);
  await expect(dlg.getByRole('button', { name: 'Copy', exact: true })).toHaveCount(4);
  await expect(dlg.getByRole('button', { name: 'Copy all links' })).toBeEnabled();
  await shot(dlg, 'vendor-links-dialog');
  await page.keyboard.press('Escape');
  await expect(dlg).toHaveCount(0);
  await page.getByTestId('vendor-card-BE').getByRole('button', { name: 'Survey links for Beta' }).click();
  const beDlg = page.getByTestId('vendor-links-dialog-BE');
  await expect(beDlg.getByTestId('vendor-links-market-DE')).toBeVisible();
  await expect(beDlg.getByTestId('vendor-links-market-FR')).toHaveCount(0);
  await expect(beDlg.getByTestId('vendor-links-not-served')).toContainText('Beta does not send to France');
  await beDlg.getByRole('button', { name: 'Done' }).click();
  await expect(beDlg).toHaveCount(0);

  // Removing a country asks first.
  await openVendors(page);
  await fr.getByRole('button', { name: 'Remove France' }).click();
  await page.getByTestId('confirm-dialog').getByRole('button', { name: 'Remove country' }).click();
  await expect(panel.getByTestId('country-FR')).toHaveCount(0);
});
