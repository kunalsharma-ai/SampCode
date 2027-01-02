/**
 * Kunal, 2026-12-26 (points 4 to 7):
 * - "Multiple Answer Matrix" is one grid of rows and columns where each row takes several answers (checkboxes).
 * - The question view pop-up has no Desktop / Tablet / Phone switch.
 * - Later the same day: the question pop-ups and the picker's live demos have no Restart button either.
 * - The "New question" picker has a "Preview on hover" switch, and a small (i) on each type for its demo.
 * - Visual and interactive types demo with sample pictures, a video and an audio clip.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { createSurvey } from './survey-helper';

const run = `qp${Date.now().toString(36)}`;

const shot = async (p: Page, name: string, el?: Locator) => {
  if (!process.env.SHOTS) return;
  await (el ?? p).screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

/** Every picture inside has loaded. */
async function imagesLoaded(el: Locator) {
  await expect
    .poll(() => el.locator('img').evaluateAll((imgs) => imgs.length > 0 && imgs.every((i) => (i as HTMLImageElement).naturalWidth > 0)))
    .toBe(true);
}

test('multiple answer grid, hover switch, (i) per type and visual demos', async ({ page }) => {
  test.setTimeout(150_000);
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Picker ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();
  await createSurvey(page, 'Picker survey');
  await page.getByRole('tab', { name: 'Build' }).click();
  const outline = page.getByRole('navigation', { name: 'Survey outline' });

  // --- 6. "Preview on hover" off: resting on a card shows nothing; the (i) still shows the demo ---
  await outline.getByTestId('new-question').click();
  const picker = page.getByRole('dialog', { name: 'New question' });
  const hoverSwitch = picker.getByTestId('picker-hover-preview');
  await expect(hoverSwitch).toBeChecked();
  await hoverSwitch.uncheck();
  await page.mouse.move(2, 2);
  await picker.getByRole('button', { name: 'Add Best-Worst Scaling (MaxDiff)' }).hover();
  await page.waitForTimeout(900);
  await expect(page.getByTestId('type-demo-peek')).toHaveCount(0);

  const imageCard = picker.getByTestId('question-type-card').filter({ hasText: 'Image Selection' });
  await page.mouse.move(2, 2);
  await imageCard.getByRole('button', { name: 'Help' }).hover();
  const imagePeek = page.getByRole('dialog', { name: '58. Image Selection' }).getByTestId('type-demo-peek');
  // --- 7. Visual types demo with real sample pictures ---
  await expect(imagePeek.locator('.zx-option-img')).toHaveCount(3);
  await imagesLoaded(imagePeek);
  await expect(imagePeek).toContainText('Berry Burst');
  await expect(imagePeek.getByRole('button', { name: 'Restart' })).toHaveCount(0);
  await shot(page, 'picker-01-info-icon-image-selection');
  await page.mouse.move(2, 2);
  await expect(imagePeek).toBeHidden();

  const hotspotCard = picker.getByTestId('question-type-card').filter({ hasText: 'Click a specific area of an image' });
  await hotspotCard.getByRole('button', { name: 'Help' }).hover();
  const hotspotPeek = page.getByTestId('type-demo-peek');
  await expect(hotspotPeek.locator('.zx-hotspot-img')).toBeVisible();
  await imagesLoaded(hotspotPeek);
  await hotspotPeek.getByRole('button', { name: 'Shop now button' }).click();
  await expect(hotspotPeek.getByRole('button', { name: 'Shop now button' })).toHaveAttribute('aria-pressed', 'true');
  await shot(page, 'picker-02-hotspot-demo');
  await page.keyboard.press('Escape');

  const videoCard = picker.getByTestId('question-type-card').filter({ hasText: 'Watch and evaluate a video' });
  await page.mouse.move(2, 2);
  await videoCard.getByRole('button', { name: 'Help' }).click();
  const videoPeek = page.getByTestId('type-demo-peek');
  await expect(videoPeek.locator('video')).toHaveAttribute('src', '/demo/qtypes/bloom-ad.mp4');
  await expect.poll(() => videoPeek.locator('video').evaluate((v) => (v as HTMLVideoElement).readyState)).toBeGreaterThan(0);
  await shot(page, 'picker-03-video-demo');
  await page.keyboard.press('Escape');

  // The switch is remembered in this browser.
  await picker.getByRole('button', { name: 'Close' }).click();
  await outline.getByTestId('new-question').click();
  await expect(picker.getByTestId('picker-hover-preview')).not.toBeChecked();
  await shot(page, 'picker-04-hover-off');
  await picker.getByTestId('picker-hover-preview').check();
  await page.mouse.move(2, 2);
  await picker.getByRole('button', { name: 'Add Best-Worst Scaling (MaxDiff)' }).hover();
  await expect(page.getByTestId('type-demo-peek')).toBeVisible();
  await page.mouse.move(2, 2);

  // --- 4. Multiple Answer Matrix: one grid question with checkboxes ---
  const before = await outline.locator('button.item.q').count();
  await picker.getByRole('button', { name: 'Add Multiple Answer Matrix' }).click();
  await expect(picker).toBeHidden();
  await expect(outline.locator('button.item.q')).toHaveCount(before + 1);
  await outline.locator('button.item.q').last().click();
  await expect(page.getByLabel('Several answers per row (multiple answer grid, checkboxes)')).toBeChecked();

  // --- 5. The question preview pop-up has no device switch ---
  await page.getByTestId('question-preview').click();
  const demo = page.getByTestId('question-demo');
  // Preview runs the whole survey (2027-01-02); this checks the new question on its own.
  await demo.getByRole('button', { name: /^This question only/ }).click();
  await expect(demo.getByText('Select all that apply in each row.')).toBeVisible();
  await expect(demo.getByRole('button', { name: /^(Desktop|Tablet|Phone)/ })).toHaveCount(0);
  await expect(demo.getByRole('button', { name: 'Restart' })).toHaveCount(0);
  await demo.getByLabel('Brand A: Quality').check();
  await demo.getByLabel('Brand A: Modern').check();
  await expect(demo.getByLabel('Brand A: Quality')).toBeChecked();
  // "None of these" clears the other ticks of its row.
  await demo.getByLabel('Brand B: Modern').check();
  await demo.getByLabel('Brand B: None of these').check();
  await expect(demo.getByLabel('Brand B: Modern')).not.toBeChecked();
  await demo.getByLabel('Brand C: Trustworthy').check();
  await shot(page, 'picker-05-multi-matrix-preview', demo);
  await demo.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByTestId('preview-outcome')).toContainText('complete');
  await demo.getByRole('button', { name: 'Close' }).click();
});
