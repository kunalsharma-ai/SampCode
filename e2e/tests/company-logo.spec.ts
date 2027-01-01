/**
 * Kunal (2026-12-31): upload a client logo on the Companies form; it shows on the form and next to the name in
 * the list. Only PNG, JPEG or WebP up to 200 KB. Set SHOTS=<folder> to also save screenshots.
 */
import { expect, test } from '@playwright/test';

const run = `lg${Date.now().toString(36)}`;
// A 1x1 PNG.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

test('a client logo is uploaded, shown in the list, and can be removed', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Logo ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  await page.goto('/companies');
  await page.getByRole('button', { name: '+ Add company' }).click();
  const company = page.getByTestId('company-editor');
  const logo = company.getByTestId('company-logo');
  // Not a picture: refused with a message, nothing kept.
  await logo.getByLabel('Company logo').setInputFiles({ name: 'logo.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg/>') });
  await expect(logo.getByRole('alert')).toHaveText('Use a PNG, JPEG or WebP picture.');
  await logo.getByLabel('Company logo').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: PNG });
  await expect(logo.getByRole('img', { name: 'Company logo' })).toBeVisible();
  await expect(logo.getByRole('alert')).toHaveCount(0);

  await company.getByLabel('Company name').fill('Acme Logo');
  await company.getByLabel('Contact person').fill('Asha Rao');
  await company.getByLabel('Email').fill('asha@acme.test');
  await company.getByLabel('Country').selectOption({ label: 'India (+91)' });
  await company.getByLabel('Phone').fill('98765 43210');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/company-logo-form.png` });
  await company.getByRole('button', { name: 'Save company' }).click();
  const row = page.getByTestId('company-Acme Logo');
  await expect(row.locator('img.au-company-logo-sm')).toHaveAttribute('src', /^data:image\/png;base64,/);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/company-logo-list.png` });

  // Edit: remove the logo and save.
  // Kunal 2027-01-01: the company list shows the picked company's profile, where Edit is.
  await page.getByRole('button', { name: 'Edit Acme Logo' }).click();
  await page.getByTestId('company-logo').getByRole('button', { name: 'Remove logo' }).click();
  await page.getByTestId('company-editor').getByRole('button', { name: 'Save company' }).click();
  await expect(page.getByTestId('company-Acme Logo').locator('img.au-company-logo-sm')).toHaveCount(0);
});
