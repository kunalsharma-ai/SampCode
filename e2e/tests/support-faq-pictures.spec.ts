/**
 * Support FAQ pictures (Kunal 2026-12-31): every picture listed in apps/studio/lib/supportFaq.ts exists in the
 * light and dark page colours (made by e2e/faq-shots/faq-images.spec.ts), and an answer shows its pictures,
 * which open full size and close again.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { FAQS } from '../../apps/studio/lib/supportFaq';

const dir = join(__dirname, '../../apps/studio/public/support/faq');
const run = `fp${Date.now().toString(36)}`;

test('every listed FAQ picture exists in both page colours, with its size', () => {
  const sizes = JSON.parse(readFileSync(join(dir, 'sizes.json'), 'utf8')) as Record<string, { w: number; h: number }>;
  const missing: string[] = [];
  for (const f of FAQS)
    for (const img of f.images ?? []) {
      for (const name of [`${img.file}.webp`, `${img.file}-dark.webp`]) if (!existsSync(join(dir, name))) missing.push(name);
      if (!sizes[img.file]) missing.push(`sizes.json: ${img.file}`);
      expect(img.alt.length, `${img.file} alt text`).toBeGreaterThan(10);
    }
  expect(missing).toEqual([]);
});

test('an FAQ answer shows its pictures, which open full size', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E FAQ pictures ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  await page.goto('/support');
  await page.getByLabel('Search the FAQ').fill('copy a survey');
  await page.getByRole('button', { name: 'How do I copy a survey?' }).click();
  const item = page.getByTestId('faq-item').filter({ hasText: 'How do I copy a survey?' });
  const pictures = item.getByTestId('faq-picture');
  await expect(pictures).toHaveCount(2);
  const img = pictures.first().locator('img');
  await expect(img).toHaveAttribute('alt', /Copy button/);
  // The app opens in light page colours (2027-01-01, SampCode Professional), so the light picture is shown; it has loaded.
  await expect(img).toHaveAttribute('src', '/support/faq/copy-survey.webp');
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth)).toBeGreaterThan(0);

  await pictures.first().click();
  const box = page.getByTestId('faq-lightbox');
  await expect(box).toBeVisible();
  await expect(box).toContainText('1 of 2');
  await page.keyboard.press('ArrowRight');
  await expect(box).toContainText('2 of 2');
  await expect(box.locator('img')).toHaveAttribute('src', '/support/faq/copy-survey-2.webp');
  await page.keyboard.press('Escape');
  await expect(box).toHaveCount(0);
  await expect(pictures.first()).toBeFocused();
});
