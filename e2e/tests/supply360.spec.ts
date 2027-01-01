/**
 * Kunal (2027-01-01, ADR 0096): every survey that goes live shows up in Supply360's Projects section. An admin
 * connects it once in Settings > Supply360; the survey's first publish puts the Supply360 vendor on it and the
 * log lists it. Set SHOTS=<folder> to also save screenshots.
 */
import { expect, test } from '@playwright/test';

const run = `sp${Date.now().toString(36)}`;
const S360 = 'https://samp360.example/api/v1/r/sampledge/sampcode';

test('Supply360 is connected once and every survey that goes live is sent to it', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Supply360 ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  const headers = { 'x-zapx-csrf': '1' };
  const call = async (method: 'post' | 'put', path: string, data: unknown) => {
    const res = await page.request[method](`/api${path}`, { data, headers });
    expect(res.ok(), `${path}: ${await res.text()}`).toBe(true);
    return res.json();
  };
  await call('post', '/companies', {
    kind: 'VENDOR',
    name: 'Supply360',
    code: 'S360',
    contactName: 'Supply team',
    email: 'team@supply.test',
    country: 'India',
    phone: '9876543210',
    staticUrls: {
      complete: `${S360}/complete?uid=[UID]`,
      terminate: `${S360}/terminate?uid=[UID]`,
      quota_full: `${S360}/quota-full?uid=[UID]`,
      security_reject: `${S360}/security?uid=[UID]`,
    },
  });

  await page.goto('/settings/supply360');
  await expect(page.getByTestId('settings-nav').getByRole('link', { name: 'Supply360' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByTestId('supply360-state')).toHaveText('Off');
  await page.getByTestId('supply360-company').selectOption({ label: 'Supply360 (S360)' });
  await page.getByTestId('supply360-webhook').fill('https://samp360.example/api/v1/webhooks/sampcode/sampledge/6f1c2b9e');
  await page.getByTestId('supply360-cpi').fill('1.5');
  await page.getByTestId('supply360-enabled').check();
  await page.getByTestId('supply360-save').click();
  await expect(page.getByTestId('supply360-state')).toHaveText('On');
  const secret = page.getByTestId('supply360-secret');
  await expect(secret.getByRole('heading', { name: 'Webhook signing secret' })).toBeVisible();
  await expect(secret.getByRole('textbox')).toHaveValue(/^whsec_/);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/supply360-settings.png` });
  await secret.getByRole('button', { name: 'Done' }).click();

  await page.getByTestId('supply360-new-key').click();
  await expect(page.getByTestId('supply360-secret').getByRole('textbox')).toHaveValue(/^zapx_/);
  await page.getByTestId('supply360-secret').getByRole('button', { name: 'Done' }).click();
  await expect(page.getByTestId('supply360-paste')).toContainText('not used yet');

  // An ordinary survey, nobody adds Supply360 by hand.
  const project = await call('post', '/projects', { name: `Car owners ${run}` });
  const survey = await call('post', `/projects/${project.id}/surveys`, { name: `Car owners ${run}` });
  await call('put', `/surveys/${survey.id}/draft`, {
    definition: { schemaVersion: 1, title: 'Cars', pages: [{ id: 'P1', questions: [{ type: 'open', id: 'Q1', text: 'Which car?' }] }] },
  });
  await call('put', `/surveys/${survey.id}/countries`, { linkMode: 'COMMON', list: [{ code: 'IN', target: 300, vendorIds: [] }] });
  const pub = await call('post', `/surveys/${survey.id}/publish`, {});
  expect(pub.supply360.outcome).toBe('SENT');

  await page.reload();
  const row = page.getByTestId('supply360-row').filter({ hasText: `Car owners ${run}` });
  await expect(row).toContainText('Sent');
  await expect(row).toContainText('Went live');
  await expect(row).toContainText('IN');
  if (process.env.SHOTS) {
    await page.getByTestId('supply360-log').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${process.env.SHOTS}/supply360-log.png` });
  }

  await row.getByRole('button', { name: `Send Car owners ${run} again` }).click();
  await expect(page.getByTestId('supply360-note')).toContainText('Supply360 was told at once');
  await expect(row).toContainText('2 times');

  // The survey's vendors now include Supply360, with its offer.
  const vendors = await (await page.request.get(`/api/projects/${project.id}/vendors`)).json();
  expect(vendors.map((v: { code: string }) => v.code)).toEqual(['S360']);
  expect(vendors[0].offers[0]).toMatchObject({ country: 'IN', cpi: 1.5, completes: 300 });
});
