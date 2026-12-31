/**
 * Demo data for the Support FAQ pictures (2026-12-31): one organization with a client, a complete sample vendor,
 * a live survey with real respondents, a draft survey and a closed one. Everything goes through the same API
 * the studio uses, so the pictures show real screens.
 */
import { expect, type Page } from '@playwright/test';
import { ensureLaunchCountry } from '../tests/confirm-helper';

export const headers = { 'x-zapx-csrf': '1' };
export const PASSWORD = 'faq-demo-password-123';

export const DEFINITION = {
  schemaVersion: 1,
  title: 'Coffee habits 2027',
  terminations: [{ id: 'T_YOUNG', condition: 'AGE < 18', label: 'Under 18' }],
  pages: [
    {
      id: 'P1',
      questions: [
        { id: 'AGE', type: 'numeric', text: 'How old are you?', min: 0, max: 120 },
        {
          id: 'GENDER',
          type: 'single',
          text: 'How do you describe yourself?',
          options: [
            { code: 1, label: 'Woman' },
            { code: 2, label: 'Man' },
            { code: 3, label: 'Another way' },
          ],
        },
      ],
    },
    {
      id: 'P2',
      questions: [
        {
          id: 'BRAND',
          type: 'single',
          text: 'Which coffee brand do you buy most often?',
          options: [
            { code: 1, label: 'Blue Hill Roasters' },
            { code: 2, label: 'Morning Crown' },
            { code: 3, label: 'Riverside Beans' },
            { code: 4, label: 'Another brand' },
          ],
        },
        { id: 'NPS', type: 'scale', text: 'How likely are you to recommend your coffee brand to a friend?', nps: true },
      ],
    },
    { id: 'P3', questions: [{ id: 'COMMENT', type: 'open', text: 'Anything else you would like to tell us?', required: false }] },
  ],
};

export interface Demo {
  email: string;
  liveId: string;
  liveProjectId: string;
  draftId: string;
  closedId: string;
}

async function ok(res: Awaited<ReturnType<Page['request']['post']>>) {
  expect(res.ok(), `${res.url()} ${res.status()} ${await res.text()}`).toBe(true);
  return res.json();
}

async function newSurvey(page: Page, name: string, clientId?: string) {
  const project = await ok(await page.request.post('/api/projects', { data: { name, ...(clientId ? { clientId } : {}) }, headers }));
  const survey = await ok(await page.request.post(`/api/projects/${project.id}/surveys`, { data: { name }, headers }));
  await ok(await page.request.put(`/api/surveys/${survey.id}/draft`, { data: { definition: { ...DEFINITION, title: name } }, headers }));
  return { id: survey.id as string, projectId: project.id as string };
}

export async function createDemo(page: Page, run: string): Promise<Demo> {
  const email = `admin-${run}@northwind.example`;
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill('Northwind Research');
  await page.getByLabel('Your name').fill('Priya Sharma');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByLabel('Type it again').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  const client = await ok(
    await page.request.post('/api/companies', {
      data: { kind: 'CLIENT', name: 'Acme Foods', contactName: 'Riya Sen', email: 'riya@acmefoods.example', country: 'India' },
      headers,
    }),
  );
  await ok(
    await page.request.post('/api/companies', {
      data: {
        kind: 'VENDOR',
        name: 'PanelPro',
        code: 'PP',
        contactName: 'Asha Rao',
        email: 'asha@panelpro.example',
        country: 'India',
        phone: '9876543210',
        staticUrls: {
          complete: 'https://panelpro.example/c?id=[UID]',
          terminate: 'https://panelpro.example/t?id=[UID]',
          quota_full: 'https://panelpro.example/q?id=[UID]',
          security_reject: 'https://panelpro.example/s?id=[UID]',
        },
      },
      headers,
    }),
  );

  // The live survey: two vendors, launched in India, with completes and screen-outs.
  const live = await newSurvey(page, 'Coffee habits 2027', client.id);
  for (const [name, code] of [
    ['PanelPro', 'PP'],
    ['Quick Panel', 'QP'],
  ])
    await ok(await page.request.post(`/api/projects/${live.projectId}/vendors`, { data: { name, code }, headers }));
  await ensureLaunchCountry(page, live.id);
  await ok(await page.request.post(`/api/surveys/${live.id}/publish`, { headers }));
  const people: Array<[string, number, number, number, number]> = [
    ['PP', 34, 1, 1, 9],
    ['PP', 41, 2, 2, 7],
    ['PP', 16, 1, 1, 0],
    ['PP', 28, 1, 3, 10],
    ['PP', 52, 2, 1, 6],
    ['QP', 25, 1, 2, 8],
    ['QP', 12, 2, 1, 0],
    ['QP', 37, 3, 4, 9],
    ['QP', 45, 2, 1, 10],
  ];
  let n = 0;
  for (const [vid, age, gender, brand, nps] of people) {
    n += 1;
    const start = await ok(await page.request.post(`/api/public/s/${live.id}/start`, { data: { query: { vid, uid: `${run}-${n}` } } }));
    const r = `/api/public/r/${start.token}/answers`;
    await ok(await page.request.post(r, { data: { pageId: 'P1', answers: { AGE: age, GENDER: gender } } }));
    if (age < 18) continue;
    await ok(await page.request.post(r, { data: { pageId: 'P2', answers: { BRAND: brand, NPS: nps } } }));
    await ok(await page.request.post(r, { data: { pageId: 'P3', answers: { COMMENT: n % 2 ? 'Great taste, fair price.' : '' } } }));
  }

  // A draft and a closed survey, so the lists and status colours have something to show.
  const draft = await newSurvey(page, 'Snack brand tracker', client.id);
  const closed = await newSurvey(page, 'Tea concept test', client.id);
  await ensureLaunchCountry(page, closed.id);
  await ok(await page.request.post(`/api/surveys/${closed.id}/publish`, { headers }));
  await ok(await page.request.post(`/api/surveys/${closed.id}/status`, { data: { status: 'CLOSED' }, headers }));

  return { email, liveId: live.id, liveProjectId: live.projectId, draftId: draft.id, closedId: closed.id };
}
