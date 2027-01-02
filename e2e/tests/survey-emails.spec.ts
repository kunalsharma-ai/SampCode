/**
 * Branded survey emails (ADR 0104): Settings > Email > Survey emails edits one template per panel brand and
 * kind with a live desktop / phone preview, checks variables, saves and sends a test; a survey with a panel
 * schedules branded waves from its Distribution tab.
 */
import { expect, test, type Page } from '@playwright/test';
import { ensureLaunchCountry } from './confirm-helper';

const run = `se${Date.now().toString(36)}`;
const csrf = { 'x-zapx-csrf': '1' };

const shot = async (p: Page, name: string, fullPage = false) => {
  if (!process.env.SHOTS) return;
  await p.waitForTimeout(500);
  await p.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage });
};

async function signUp(page: Page) {
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Survey emails ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();
}

test('survey email templates per panel, with preview, checks, save, test and branded waves', async ({ page, browser }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1500, height: 1000 });
  await signUp(page);

  await page.goto('/settings/email#survey-emails');
  const editor = page.getByTestId('survey-emails');
  await expect(editor).toBeVisible({ timeout: 20_000 });
  await editor.scrollIntoViewIfNeeded();
  const frame = page.frameLocator('[data-testid="survey-email-preview"]');
  await expect(frame.getByRole('img', { name: 'Turn2Opinion' })).toBeVisible();
  await expect(frame.getByRole('link', { name: 'Start the survey' })).toBeVisible();
  await expect(frame.locator('body')).toContainText('support@turn2opinion.com');
  await page.locator('#survey-emails').evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await shot(page, 'p3-settings-t2o-invitation-desktop');

  // Edit, check variables, save.
  await editor.getByTestId('survey-email-subject').fill('{{first_name}}, your opinion on {{survey_title}}');
  await expect(editor.locator('.sc-mail-inbox')).toContainText('Alex, your opinion on Electric vehicles and you');
  await editor.getByTestId('survey-email-heading').fill('Hello {{name}}');
  await expect(editor.getByTestId('survey-email-problems')).toContainText('Unknown variable {{name}} in heading.');
  await expect(editor.getByTestId('survey-email-save')).toBeDisabled();
  await editor.getByTestId('survey-email-heading').fill('A new survey for you, {{first_name}}');
  await editor.getByTestId('survey-email-save').click();
  await expect(editor.getByTestId('survey-email-note')).toHaveText('Template saved.');
  await expect(editor.locator('[data-kind="invitation"]')).toContainText('Edited');

  // MyHealthOpinions, healthcare professionals, reminder 1, phone preview.
  await editor.locator('[data-brand="mho"]').click();
  await editor.getByTestId('survey-email-audience').selectOption('hcp');
  await editor.locator('[data-kind="reminder_1"]').click();
  await editor.getByTestId('survey-email-phone').click();
  await expect(frame.getByRole('img', { name: 'MyHealthOpinions' })).toBeVisible();
  await expect(frame.locator('body')).toContainText('support@myhealthopinions.com');
  await shot(page, 'p3-settings-mho-reminder-phone');
  await editor.getByTestId('survey-email-test').click();
  await expect(editor.getByTestId('survey-email-note')).toBeVisible({ timeout: 30_000 });

  // MyFrequentRewards reward email: no button, no link.
  await editor.locator('[data-brand="mfr"]').click();
  await editor.locator('[data-kind="reward"]').click();
  await editor.getByTestId('survey-email-desktop').click();
  await expect(frame.locator('body')).toContainText('Reward: 50 points.');
  await expect(frame.getByRole('link', { name: /survey/i })).toHaveCount(0);
  await shot(page, 'p3-settings-mfr-reward-desktop');

  // The email itself at desktop, tablet and phone widths.
  const html = await page.getByTestId('survey-email-preview').getAttribute('srcdoc');
  await editor.locator('[data-brand="t2o"]').click();
  await editor.locator('[data-kind="invitation"]').click();
  const t2o = await page.getByTestId('survey-email-preview').getAttribute('srcdoc');
  for (const [device, width, height] of [
    ['desktop', 1280, 900],
    ['tablet', 820, 1100],
    ['phone', 390, 844],
  ] as const) {
    const ctx = await browser.newContext({ viewport: { width, height } });
    const p = await ctx.newPage();
    await p.setContent(t2o!);
    const overflow = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    await shot(p, `p3-email-t2o-invitation-${device}`, true);
    await p.setContent(html!);
    await shot(p, `p3-email-mfr-reward-${device}`, true);
    await ctx.close();
  }

  // A survey with a panel: branded waves by default in Distribution.
  const created = await page.request.post('/api/surveys', {
    data: { name: 'Rewards study', experience: { panel: 'mfr', audience: 'rewards', topic: 'retail' } },
    headers: csrf,
  });
  const id = (await created.json()).id as string;
  await page.request.put(`/api/surveys/${id}/draft`, {
    data: {
      definition: {
        schemaVersion: 1,
        title: 'Rewards and you',
        pages: [{ id: 'P1', questions: [{ id: 'Q1', type: 'open', text: 'Anything?' }] }],
      },
    },
    headers: csrf,
  });
  await ensureLaunchCountry(page, id);
  expect((await page.request.post(`/api/surveys/${id}/publish`, { headers: csrf })).ok()).toBe(true);
  await page.goto(`/surveys/${id}`);
  await page.getByRole('tab', { name: 'Distribution' }).click();
  const mail = page.getByTestId('email-invitations');
  await expect(mail.getByTestId('wave-design')).toHaveValue('branded');
  await expect(mail.getByTestId('wave-branded')).toContainText('MyFrequentRewards templates');
  await mail.getByLabel(/Paste contacts as CSV/).fill('email,name\nasha@example.com,Asha Rao\nchen@example.com,Chen Li');
  await mail.getByRole('button', { name: 'Import contacts' }).click();
  await expect(mail).toContainText('2 contacts');
  await mail.getByLabel('Reward text (optional)').fill('50 points');
  await mail.getByRole('button', { name: 'Schedule wave' }).click();
  await expect(mail.getByTestId('waves')).toContainText('Branded MyFrequentRewards emails');
  await mail.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await shot(page, 'p3-distribution-branded-wave');
});
