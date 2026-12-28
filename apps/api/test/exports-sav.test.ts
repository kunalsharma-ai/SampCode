/**
 * Data exports (Kunal, 2026-12-17): Excel has three sheets (answers as labels, answers as codes, codebook)
 * and the data can be downloaded as an SPSS .sav file with variable and value labels. Also: the page title
 * section (title, description, picture) reaches the respondent's page.
 */
import { vi } from 'vitest';

vi.hoisted(() => {
  process.env.ALLOW_SIGNUP = 'true';
  process.env.CALLBACK_WORKER = 'off';
  process.env.JOB_WORKER = 'off';
  process.env.PLATFORM_AUTOMATION = 'off';
  process.env.SIGNUP_RATE_PER_MINUTE = '100';
});

import ExcelJS from 'exceljs';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp, type ApiApp } from '../src/http/app';
import { cutUtf8, spssNames, writeSav } from '../src/exports/sav';
import { ensureLaunchCountry } from './support/launch-country';

const run = `sv${Date.now().toString(36)}`;
let app: ApiApp;
let http: ReturnType<typeof request>;
let auth: Record<string, string>;
let projectId: string;

beforeAll(async () => {
  app = createApp();
  await app.init();
  http = request(app.getHttpServer());
  const reg = await http
    .post('/api/auth/register')
    .send({ organization: `Org ${run}`, name: 'Admin', email: `a-${run}@test.zapx`, password: 'correct-horse-battery' })
    .expect(201);
  auth = { Authorization: `Bearer ${reg.body.token}` };
  projectId = (
    await http
      .post('/api/projects')
      .set(auth)
      .send({ name: `P ${run}` })
      .expect(201)
  ).body.id;
});

afterAll(async () => {
  await app?.close();
});

const definition = {
  schemaVersion: 1,
  title: 'Brand check',
  pages: [
    {
      id: 'P1',
      title: 'About {{BRAND}}',
      description: 'Two quick questions.',
      questions: [
        {
          id: 'BRAND',
          type: 'single',
          text: 'Which brand do you use most?',
          options: [
            { code: 1, label: 'Alpha' },
            { code: 2, label: 'Bêta' },
          ],
        },
        {
          id: 'USE',
          type: 'multi',
          text: 'Which do you use?',
          options: [
            { code: 1, label: 'Tea' },
            { code: 2, label: 'Coffee' },
          ],
        },
      ],
    },
    {
      id: 'P2',
      title: 'Your rating of {{BRAND}}',
      questions: [
        { id: 'RATE', type: 'scale', text: 'Rate it', min: 1, max: 5, minLabel: 'Poor', maxLabel: 'Great' },
        { id: 'WHY', type: 'open', text: 'Why?' },
      ],
    },
  ],
};

/** Reads the dictionary of a .sav: long variable names (record 7.13) and the number of cases. */
function readSavHeader(buf: Buffer) {
  expect(buf.subarray(0, 4).toString('latin1')).toBe('$FL2');
  const cases = buf.readInt32LE(80);
  const text = buf.toString('utf8');
  return { cases, text };
}

describe('data exports', () => {
  let surveyId: string;

  it('collects one interview, with the page title section on the page', async () => {
    surveyId = (await http.post(`/api/projects/${projectId}/surveys`).set(auth).send({ name: 'Export check' }).expect(201)).body.id;
    await http.put(`/api/surveys/${surveyId}/draft`).set(auth).send({ definition }).expect(200);
    await ensureLaunchCountry(http, surveyId, auth);
    await http.post(`/api/surveys/${surveyId}/publish`).set(auth).expect(201);
    const links = (await http.get(`/api/surveys/${surveyId}/links`).set(auth).expect(200)).body;
    const u = new URL(`${links.publicUrl}?uid=R-1`);
    let view = (
      await http
        .post(`/api/public/s/${u.pathname.split('/').pop()}/start`)
        .send({ query: Object.fromEntries(u.searchParams) })
        .expect(200)
    ).body;
    expect(view.page).toMatchObject({ id: 'P1', title: 'About ', description: 'Two quick questions.' });
    const token = view.token as string;
    view = (
      await http
        .post(`/api/public/r/${token}/answers`)
        .send({ pageId: 'P1', answers: { BRAND: 2, USE: [1, 2] } })
        .expect(200)
    ).body;
    // The page title pipes earlier answers.
    expect(view.page).toMatchObject({ id: 'P2', title: 'Your rating of Bêta' });
    view = (
      await http
        .post(`/api/public/r/${token}/answers`)
        .send({ pageId: 'P2', answers: { RATE: 5, WHY: 'Tastes good' } })
        .expect(200)
    ).body;
    expect(view.state).not.toBe('in_progress');
  });

  it('Excel has a labels sheet, a codes sheet and the codebook', async () => {
    const res = await http.get(`/api/surveys/${surveyId}/export?format=xlsx`).set(auth).buffer(true).parse(binary).expect(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.body as unknown as ArrayBuffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual(['Data (labels)', 'Data (codes)', 'Codebook']);
    const row = (name: string) => {
      const ws = wb.getWorksheet(name)!;
      const head = (ws.getRow(1).values as unknown[]).slice(1).map(String);
      const vals = (ws.getRow(2).values as unknown[]).slice(1);
      return Object.fromEntries(head.map((h, i) => [h, vals[i]]));
    };
    expect(row('Data (labels)')).toMatchObject({
      BRAND: 'Bêta',
      USE_1: 'Selected',
      USE_2: 'Selected',
      RATE: '5 Great',
      WHY: 'Tastes good',
    });
    expect(row('Data (codes)')).toMatchObject({ BRAND: 2, USE_1: 1, RATE: 5, WHY: 'Tastes good' });
    const book = wb.getWorksheet('Codebook')!;
    const lines = book.getSheetValues().flatMap((r) =>
      Array.isArray(r)
        ? [
            r
              .slice(1)
              .map((x) => (x === undefined ? '' : String(x)))
              .join('|'),
          ]
        : [],
    );
    expect(lines).toEqual(
      expect.arrayContaining([
        'Variable|Description|Code|Label',
        'BRAND|Which brand do you use most?',
        'BRAND||1|Alpha',
        'BRAND||2|Bêta',
        'USE_1||1|Selected',
        'RATE||3|3',
        'RATE||5|5 Great',
      ]),
    );
  });

  it('SPSS .sav download with variable names, labels and the cases', async () => {
    const res = await http.get(`/api/surveys/${surveyId}/export?format=sav`).set(auth).buffer(true).parse(binary).expect(200);
    expect(res.headers['content-type']).toContain('application/x-spss-sav');
    expect(res.headers['content-disposition']).toContain('Export_check.sav');
    const { cases, text } = readSavHeader(res.body as Buffer);
    expect(cases).toBe(1);
    expect(text).toContain('Which brand do you use most?');
    expect(text).toContain('Bêta');
    expect(text).toContain('UTF-8');
    expect(text).toMatch(/=response_id\t/);
    expect(text).toContain('Tastes good');
  });

  it('background export jobs accept sav', async () => {
    const job = (await http.post(`/api/surveys/${surveyId}/jobs/export`).set(auth).send({ format: 'sav' }).expect(202)).body;
    expect(job.id).toBeTruthy();
    await http.post(`/api/surveys/${surveyId}/jobs/export`).set(auth).send({ format: 'pdf' }).expect(400);
  });
});

describe('sav writer', () => {
  it('makes SPSS-safe unique names and cuts text without splitting characters', () => {
    expect(spssNames(['Q1', 'q1', '1x', 'a b', 'BY', 'x_'])).toEqual(['Q1', 'q1_2', 'V1x', 'a_b', 'BY_', 'x']);
    expect(cutUtf8('ééé', 5).toString('utf8')).toBe('éé');
  });

  it('numeric columns hold 8-byte doubles and empty cells are system missing', () => {
    const buf = writeSav([{ name: 'N', label: 'n' }], [[1.5], [null]], { now: new Date(Date.UTC(2026, 11, 17, 9, 5, 7)) });
    expect(buf.subarray(84 + 8, 84 + 8 + 9).toString('latin1')).toBe('17 Dec 26');
    const end = buf.length;
    expect(buf.readDoubleLE(end - 16)).toBe(1.5);
    expect(buf.readDoubleLE(end - 8)).toBe(-Number.MAX_VALUE);
  });
});

function binary(res: request.Response, cb: (err: Error | null, body: Buffer) => void) {
  const stream = res as unknown as NodeJS.ReadableStream;
  const chunks: Buffer[] = [];
  stream.on('data', (c: Buffer) => chunks.push(c));
  stream.on('end', () => cb(null, Buffer.concat(chunks)));
}
