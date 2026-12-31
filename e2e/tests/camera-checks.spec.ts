/**
 * Eye tracking and face coding in the security checks (Kunal, 2026-12-31, ADR 0088). The studio lists them
 * with the other checks; respondents see the consent card first. Declining, or a camera with nobody in front
 * of it (the browser's fake camera with the real face model), ends politely. With a person in front of the
 * camera (a stand-in for the face model) the survey goes on with "Camera on" and the numbers are exported.
 * Set SHOTS=<folder> to also save screenshots.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { createSurvey } from './survey-helper';
import { ensureLaunchCountry } from './confirm-helper';

const run = `cam${Date.now().toString(36)}`;
const shot = async (part: Locator | Page, name: string) => {
  if (process.env.SHOTS) await part.screenshot({ path: `${process.env.SHOTS}/${name}.png`, animations: 'disabled' });
};
const definition = {
  schemaVersion: 1,
  title: 'Camera checks',
  pages: [
    { id: 'P1', questions: [{ id: 'Q1', type: 'open', text: 'What do you like about this brand?' }] },
    { id: 'P2', questions: [{ id: 'Q2', type: 'open', text: 'Anything else?' }] },
  ],
};

/**
 * A stand-in for MediaPipe's face landmarker (the vision bundle): one face that looks at the screen, blinks
 * now and then, moves a little and smiles. The real model needs a real face, which the test camera has not.
 */
const FACE_STAND_IN = `
let n = 0;
const face = () => {
  const p = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  p[234] = { x: 0.35, y: 0.5, z: 0 };
  p[454] = { x: 0.65, y: 0.5, z: 0 };
  p[1] = { x: 0.5 + (n % 20) * 0.003, y: 0.5, z: 0 };
  return p;
};
export const FilesetResolver = { forVisionTasks: async () => ({}) };
export const FaceLandmarker = {
  createFromOptions: async () => ({
    detectForVideo() {
      n++;
      const blink = n % 9 === 0 ? 0.95 : 0.05;
      const s = (categoryName, score) => ({ categoryName, score });
      return {
        faceLandmarks: [face()],
        faceBlendshapes: [{ categories: [s('eyeBlinkLeft', blink), s('eyeBlinkRight', blink), s('mouthSmileLeft', 0.6), s('mouthSmileRight', 0.5)] }],
      };
    },
    close() {},
  }),
};`;

test('camera checks: listed in Security checks, consent first, polite end, numbers kept', async ({ page, browser }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Camera ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  // Settings > Security checks: both camera checks are in the list, tagged, with the consent note.
  await page.goto('/settings/security');
  const org = page.getByTestId('org-security-checks');
  for (const key of ['eyeTracking', 'faceCoding']) {
    const row = org.getByTestId(`security-${key}`);
    await expect(row).toBeVisible();
    await expect(row.getByTestId(`security-${key}-camera`)).toHaveText('Camera · experimental');
    await expect(row.getByTestId(`security-${key}-consent-note`)).toContainText('Respondents are asked first');
    await expect(row.getByRole('radio', { name: 'On', exact: true })).toBeEnabled();
  }
  await org.getByTestId('security-faceCoding').scrollIntoViewIfNeeded();
  await shot(org.getByTestId('security-eyeTracking'), 'camera-settings-eye-tracking');
  await shot(org.getByTestId('security-faceCoding'), 'camera-settings-face-coding');

  // A published survey with both checks on for the whole survey (in its Security checks tab).
  const headers = { 'x-zapx-csrf': '1' };
  const id = await createSurvey(page, `Camera ${run}`);
  expect((await page.request.put(`/api/surveys/${id}/draft`, { data: { definition }, headers })).ok()).toBe(true);
  await ensureLaunchCountry(page, id, ['DE']);
  expect((await page.request.post(`/api/surveys/${id}/publish`, { headers })).ok()).toBe(true);
  await page.reload();
  await page.getByRole('tab', { name: 'Security checks' }).click();
  const survey = page.getByTestId('survey-security-checks');
  await survey.getByTestId('security-eyeTracking').getByRole('radio', { name: 'On', exact: true }).click();
  await survey.getByTestId('security-faceCoding').getByRole('radio', { name: 'On', exact: true }).click();
  await survey.getByTestId('survey-security-checks-save').click();
  await expect(survey.getByRole('status')).toHaveText('Saved');
  await shot(survey, 'camera-survey-tab');

  // Respondent 1 says no: a kind end page, nothing kept.
  const ctx = await browser.newContext({ baseURL: 'http://localhost:5173', viewport: { width: 1280, height: 860 } });
  const r = await ctx.newPage();
  await r.goto(`/s/${id}?uid=CAM-NO`);
  const card = r.getByTestId('camera-check');
  await expect(card.getByRole('heading', { name: 'Camera check' })).toBeVisible();
  await expect(card).toContainText('Eye tracking: checks that you are looking at the screen');
  await expect(card).toContainText('Face coding: checks that one person is in front of the screen');
  await expect(card.getByTestId('camera-privacy')).toContainText('never recorded, stored or sent');
  await shot(r, 'camera-consent');
  await card.getByRole('button', { name: 'No thanks, leave the survey' }).click();
  await expect(r.getByText(/needs the camera check, so it cannot continue/)).toBeVisible();
  await shot(r, 'camera-declined');

  // Respondent 2 agrees, but nobody is in front of the camera (the real face model on the test camera).
  await r.goto(`/s/${id}?uid=CAM-EMPTY`);
  await r.getByRole('button', { name: 'I agree, turn on the camera' }).click();
  await expect(r.getByText(/camera check could not be completed/)).toBeVisible({ timeout: 60_000 });

  // Respondent 3: a person looks at the screen. The survey goes on with the camera on, then completes.
  await r.route('**/assets/vision_bundle-*.js', (route) => route.fulfill({ contentType: 'text/javascript', body: FACE_STAND_IN }));
  await r.goto(`/s/${id}?uid=CAM-YES`);
  await r.getByRole('button', { name: 'I agree, turn on the camera' }).click();
  await expect(r.getByText('Look at the screen for a few seconds')).toBeVisible();
  await expect(r.getByTestId('camera-on')).toHaveText(/Camera on. The picture stays on your device./, { timeout: 20_000 });
  await expect(r.getByText('What do you like about this brand?')).toBeVisible();
  await shot(r, 'camera-on-question');
  await r.waitForTimeout(1500);
  await r.getByRole('textbox').fill('The design');
  await r.getByRole('button', { name: 'Next' }).click();
  await expect(r.getByText('Anything else?')).toBeVisible();
  await r.waitForTimeout(1200);
  await r.getByRole('textbox').fill('No');
  await r.getByRole('button', { name: /Next|Finish|Submit/ }).click();
  await expect(r.getByTestId('camera-on')).toHaveCount(0);
  await ctx.close();

  // Only the numbers are kept, and they are in the export.
  const csv = await (await page.request.get(`/api/surveys/${id}/export?format=csv`)).text();
  const [head, ...lines] = csv.trim().split(/\r?\n/);
  const cols = head!.split(',');
  const yes = lines.find((l) => l.includes('CAM-YES'))!.split(',');
  expect(yes[cols.indexOf('camera_consent')]).toBe('1');
  expect(Number(yes[cols.indexOf('eye_attention_pct')])).toBeGreaterThan(50);
  expect(Number(yes[cols.indexOf('face_one_person_pct')])).toBe(100);
  expect(Number(yes[cols.indexOf('face_smile')])).toBeGreaterThan(0.3);
  expect(lines.some((l) => l.includes('CAM-NO'))).toBe(false);
});
