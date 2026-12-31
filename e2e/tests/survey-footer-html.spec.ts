/**
 * ADR 0065: the survey footer takes plain text or HTML with links. Respondents get a real link that opens
 * in a new tab; scripts, handlers and unsafe addresses are removed. The Design tab warns about a link whose
 * address cannot be used. Set SHOTS=<folder> to also save screenshots.
 */
import { expect, test, type Page } from '@playwright/test';
import { ensureLaunchCountry } from './confirm-helper';

const run = `fh${Date.now().toString(36)}`;
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

const definition = {
  schemaVersion: 1,
  title: 'Footer check',
  pages: [{ id: 'P1', questions: [{ id: 'Q1', type: 'numeric', text: 'How old are you?', min: 0, max: 120 }] }],
};
const footer =
  '<b>Confidential.</b> Read our <a href="https://acme.test/privacy" onclick="alert(1)" style="color:red">privacy policy</a>' +
  ' or <a href="mailto:help@acme.test">email us</a>.<script>window.__footerHacked = true</script>' +
  '<img src="x" onerror="window.__footerHacked = true">';

test('survey footer shows safe HTML links to respondents', async ({ page, browser }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Footer ${run}`);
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
  const survey = await call('/surveys', { name: 'Footer wave', title: 'Acme panel', footer });
  const surveyId = survey.id ?? survey.survey?.id;

  // Design tab: the footer box says HTML and links are allowed, and warns about a link it cannot use.
  await page.goto(`/surveys/${surveyId}`);
  await page.getByRole('tab', { name: 'Design', exact: true }).click();
  const box = page.getByLabel('Footer (small print under the survey)');
  if (!(await box.isVisible())) await page.getByRole('tab', { name: 'Customize' }).click();
  await expect(box).toHaveValue(footer);
  await expect(page.locator('#design-footer-hint')).toContainText('Links allowed');
  await expect(page.getByTestId('design-footer-warning')).toHaveCount(0);
  // The live preview shows the link too.
  await expect(page.locator('.zx-footer-text a', { hasText: 'privacy policy' }).first()).toHaveAttribute(
    'href',
    'https://acme.test/privacy',
  );
  await box.fill('<a href="javascript:alert(1)">bad</a>');
  await expect(page.getByTestId('design-footer-warning')).toContainText('no usable address');
  await box.fill(footer);
  await shot(page, 'design-footer-html');

  // Respondents see a working link that opens in a new tab, and nothing runs.
  await call(`/surveys/${surveyId}/draft`, { definition }, 'put');
  await ensureLaunchCountry(page, surveyId);
  await call(`/surveys/${surveyId}/publish`, {});
  const ctx = await browser.newContext({ baseURL: 'http://localhost:5173' });
  const r = await ctx.newPage();
  await r.goto(`/s/${surveyId}`);
  const foot = r.locator('.zx-footer-text');
  await expect(foot).toHaveText('Confidential. Read our privacy policy or email us.');
  await expect(foot.locator('b')).toHaveText('Confidential.');
  const link = foot.getByRole('link', { name: 'privacy policy' });
  await expect(link).toHaveAttribute('href', 'https://acme.test/privacy');
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  expect(await link.getAttribute('onclick')).toBeNull();
  expect(await link.getAttribute('style')).toBeNull();
  await expect(foot.getByRole('link', { name: 'email us' })).toHaveAttribute('href', 'mailto:help@acme.test');
  await expect(foot.locator('script, img')).toHaveCount(0);
  expect(await r.evaluate(() => (window as unknown as { __footerHacked?: boolean }).__footerHacked)).toBeUndefined();
  if (process.env.SHOTS) await r.screenshot({ path: `${process.env.SHOTS}/respondent-footer-html.png` });
  await ctx.close();
});
