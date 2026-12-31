/**
 * ADR 0068: a background picture behind the survey (upload or "use my logo", fit and wash) and a font chosen
 * from a list (standard fonts and web fonts served by SampCode itself). Both show in the Design preview, are
 * kept when a library design is applied, and reach respondents. Set SHOTS=<folder> to also save screenshots
 * (SHOT_BG=<png> uploads that picture instead of the small test image).
 */
import { readFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { expect, test, type Page } from '@playwright/test';
import { ensureLaunchCountry } from './confirm-helper';

const run = `bf${Date.now().toString(36)}`;
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};
/** A small valid PNG (a 64x64 diagonal gradient), made here so the test needs no fixture file. */
function gradientPng(size = 64): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf: Buffer) => {
    let c = 0xffffffff;
    for (const b of buf) c = crcTable[(c ^ b) & 0xff]! ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  const raw = Buffer.alloc(size * (size * 3 + 1));
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++)
      raw.set([30 + Math.round((x / size) * 200), 90 + Math.round((y / size) * 120), 210], y * (size * 3 + 1) + 1 + x * 3);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
const picture = process.env.SHOT_BG ? readFileSync(process.env.SHOT_BG) : gradientPng(256);

const definition = {
  schemaVersion: 1,
  title: 'Background check',
  pages: [
    {
      id: 'P1',
      questions: [
        {
          id: 'Q1',
          type: 'single',
          text: 'Which of these best describes you?',
          options: [
            { code: 1, label: 'Option A' },
            { code: 2, label: 'Option B' },
          ],
        },
      ],
    },
  ],
};

test('survey background picture and font from a list', async ({ page, browser }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Background ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  const headers = { 'x-zapx-csrf': '1' };
  const call = async (path: string, data: unknown, method: 'post' | 'put' = 'post') => {
    const res = await page.request[method](`/api${path}`, { data, headers });
    expect(res.ok(), `${path}: ${await res.text()}`).toBe(true);
    return res.json();
  };
  const survey = await call('/surveys', { name: 'Background wave', title: 'Acme panel' });
  const surveyId = survey.id ?? survey.survey?.id;
  await call(`/surveys/${surveyId}/draft`, { definition }, 'put');

  // The library has shortcuts to the background picture and font settings.
  await page.goto(`/surveys/${surveyId}`);
  await page.getByRole('tab', { name: 'Design', exact: true }).click();
  await expect(page.getByTestId('design-library')).toBeVisible();
  // Kunal 2026-12-31: no "Answers so far" pane beside the Design preview.
  await expect(page.getByText('Answers so far')).toHaveCount(0);
  if (process.env.SHOTS) await page.waitForTimeout(1000); // let the preview's page-in animation finish
  await shot(page, 'design-library-shortcuts');
  await page.getByRole('button', { name: 'Background picture', exact: true }).click();
  const bg = page.getByTestId('background-picture');
  await expect(bg).toBeVisible();

  // "Use my logo as background": the uploaded logo goes behind the survey once, centred, well washed out.
  await page.getByLabel('Upload logo').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: gradientPng(32) });
  await bg.getByRole('button', { name: 'Use my logo as background' }).click();
  await expect(page.getByLabel('Picture fit')).toHaveValue('center');
  await expect(page.getByText('Wash over picture: 80%')).toBeVisible();

  // Upload a picture: the page behind the preview shows it, with fit and wash options.
  await bg.getByLabel('Background picture').setInputFiles({ name: 'brand.png', mimeType: 'image/png', buffer: picture });
  await expect(bg.getByRole('img', { name: 'Current background picture' })).toBeVisible();
  const root = page.getByTestId('preview-frame').locator('.zx-root').first();
  await expect(root).toHaveCSS('background-image', /url\("data:image\/png;base64/);
  await page.getByLabel('Picture fit').selectOption('contain');
  await expect(root).toHaveCSS('background-size', /contain/);
  const wash = page.getByLabel('Wash over picture');
  await wash.fill('20');
  await expect(page.getByText('Wash over picture: 20%')).toBeVisible();
  await wash.fill('0');
  await expect(page.getByText(/background picture is barely washed out/)).toBeVisible();
  await wash.fill('50');
  await bg.scrollIntoViewIfNeeded();
  await shot(page, 'design-background-picture');

  // Pick a font from the list: the sample and the preview switch to it.
  const list = page.getByTestId('font-list');
  await list.getByRole('radio', { name: /Inter$/ }).click();
  await expect(list.getByRole('radio', { name: /Inter$/ })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('font-sample')).toHaveCSS('font-family', /SC Inter/);
  await expect(page.getByTestId('preview-frame').locator('.zx-root').first()).toHaveCSS('font-family', /SC Inter/);
  await list.getByRole('radio', { name: /Georgia$/ }).click();
  await expect(page.getByTestId('preview-frame').locator('.zx-root').first()).toHaveCSS('font-family', /Georgia/);
  await list.getByRole('radio', { name: /Poppins$/ }).click();
  await list.scrollIntoViewIfNeeded();
  await shot(page, 'design-font-list');

  // Applying a library design keeps the picture and the chosen font.
  await page.getByRole('tab', { name: 'Library' }).click();
  await page.getByTestId('design-library').locator('[data-design="forest"]').click();
  await page.getByRole('button', { name: 'Apply design' }).click();
  await page.getByRole('tab', { name: 'Customize' }).click();
  await expect(page.getByTestId('font-list').getByRole('radio', { name: /Poppins$/ })).toHaveAttribute('aria-checked', 'true');
  await expect(root).toHaveCSS('background-image', /url\("data:image\/png;base64/);
  await expect(page.getByLabel('Picture fit')).toHaveValue('contain');
  await shot(page, 'design-after-library-switch');

  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByText(/Saved draft v\d+/)).toBeVisible();

  // Respondents get the picture and the font, served from the survey site itself.
  await ensureLaunchCountry(page, surveyId);
  await call(`/surveys/${surveyId}/publish`, {});
  const ctx = await browser.newContext({ baseURL: 'http://localhost:5173', viewport: { width: 1280, height: 800 } });
  const r = await ctx.newPage();
  const fontRequests: string[] = [];
  r.on('request', (req) => {
    if (req.resourceType() === 'font') fontRequests.push(req.url());
  });
  await r.goto(`/s/${surveyId}`);
  await expect(r.getByText('Which of these best describes you?')).toBeVisible();
  const rroot = r.locator('.zx-root').first();
  await expect(rroot).toHaveCSS('background-image', /url\("data:image\/png;base64/);
  await expect(rroot).toHaveCSS('font-family', /SC Poppins/);
  await expect.poll(() => r.evaluate(() => document.fonts.check('16px "SC Poppins"'))).toBe(true);
  expect(fontRequests.length).toBeGreaterThan(0);
  for (const url of fontRequests) expect(url).toMatch(/^http:\/\/localhost:5173\/survey-fonts\/poppins-latin/);
  await r.waitForTimeout(1500); // let the page-in animation finish before the screenshot
  await shot(r, 'respondent-background-font');
  await ctx.close();
});
