/**
 * ADR 0084 (Kunal 2026-12-31): team members (administrators, programmers) and viewers or interviewers are added in
 * separate forms. An interviewer is added with the surveys they work on, kept as interviewer assignments.
 */
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp, type ApiApp } from '../src/http/app';
import { PrismaService } from '../src/common/prisma.service';

const run = `tg${Date.now().toString(36)}`;

let app: ApiApp;
let http: ReturnType<typeof request>;
let prisma: PrismaService;
let admin: Record<string, string>;
let first: string;
let second: string;

beforeAll(async () => {
  app = await createApp();
  await app.init();
  http = request(app.getHttpServer());
  prisma = app.get(PrismaService);
  const reg = await http
    .post('/api/auth/register')
    .send({ organization: `Split ${run}`, name: 'Admin', email: `admin-${run}@test.zapx`, password: 'correct-horse-battery' })
    .expect(201);
  admin = { Authorization: `Bearer ${reg.body.token}` };
  first = (await http.post('/api/surveys').set(admin).send({ name: 'Field wave 1' }).expect(201)).body.id;
  second = (await http.post('/api/surveys').set(admin).send({ name: 'Field wave 2' }).expect(201)).body.id;
});

afterAll(async () => {
  await app?.close();
});

const active = async (interviewerId: string) =>
  (await prisma.capiAssignment.findMany({ where: { interviewerId, active: true }, select: { surveyId: true } }))
    .map((a) => a.surveyId)
    .sort();

describe('interviewer surveys (ADR 0082)', () => {
  it('assigns an interviewer to the surveys picked when they are added, with an access period', async () => {
    const until = new Date(Date.now() + 7 * 86_400_000).toISOString();
    const made = (
      await http
        .post('/api/users')
        .set(admin)
        .send({
          name: 'Ana Field',
          email: `ana-${run}@test.zapx`,
          password: 'field-password-1',
          role: 'INTERVIEWER',
          surveyIds: [first],
          accessExpiresAt: until,
        })
        .expect(201)
    ).body;
    expect(made.surveyIds).toEqual([first]);
    expect(made.access).toBeNull();
    expect(new Date(made.accessExpiresAt).toISOString()).toBe(until);
    expect(await active(made.id)).toEqual([first]);
    const listed = ((await http.get('/api/users').set(admin).expect(200)).body as Array<{ id: string; surveyIds?: string[] }>).find(
      (m) => m.id === made.id,
    );
    expect(listed?.surveyIds).toEqual([first]);
  });

  it('replaces the list later, ending old assignments and keeping an earlier target', async () => {
    const made = (
      await http
        .post('/api/users')
        .set(admin)
        .send({ name: 'Ben Field', email: `ben-${run}@test.zapx`, password: 'field-password-1', role: 'INTERVIEWER' })
        .expect(201)
    ).body;
    expect(await active(made.id)).toEqual([]);
    // An assignment made earlier on the survey (e.g. at phone launch) with a target of 25 interviews.
    const { tenantId } = await prisma.user.findUniqueOrThrow({ where: { id: made.id } });
    await prisma.capiAssignment.create({ data: { tenantId, surveyId: second, interviewerId: made.id, target: 25 } });
    await http
      .patch(`/api/users/${made.id}`)
      .set(admin)
      .send({ surveyIds: [first] })
      .expect(200);
    expect(await active(made.id)).toEqual([first]);
    await http
      .patch(`/api/users/${made.id}`)
      .set(admin)
      .send({ surveyIds: [first, second] })
      .expect(200);
    expect(await active(made.id)).toEqual([first, second].sort());
    const kept = await prisma.capiAssignment.findUniqueOrThrow({
      where: { surveyId_interviewerId: { surveyId: second, interviewerId: made.id } },
    });
    expect(kept.target).toBe(25);
  });

  it('still refuses a survey list for administrators and programmers', async () => {
    const p = (
      await http
        .post('/api/users')
        .set(admin)
        .send({ name: 'Pat', email: `pat-${run}@test.zapx`, password: 'member-password-1', role: 'PROGRAMMER' })
        .expect(201)
    ).body;
    await http
      .patch(`/api/users/${p.id}`)
      .set(admin)
      .send({ surveyIds: [first] })
      .expect(400);
  });
});
