/**
 * A survey's first launch needs at least one country (Kunal, 2026-12-28, ADR 0064). Tests that publish a
 * survey call this first: it adds the given countries, each with every vendor of the survey's project,
 * unless the survey already has countries (then nothing changes).
 */
import type { Agent, Test } from 'supertest';

type Http = { get(url: string): Test; put(url: string): Test };
type Auth = Record<string, string>;

export async function ensureLaunchCountry(http: Http | Agent, surveyId: string, auth: Auth, codes: string[] = ['IN']) {
  const current = (await http.get(`/api/surveys/${surveyId}/countries`).set(auth).expect(200)).body as { list: unknown[] };
  if (current.list.length) return;
  const survey = (await http.get(`/api/surveys/${surveyId}`).set(auth).expect(200)).body as { projectId: string };
  const vendors = (await http.get(`/api/projects/${survey.projectId}/vendors`).set(auth).expect(200)).body as Array<{ id: string }>;
  await http
    .put(`/api/surveys/${surveyId}/countries`)
    .set(auth)
    .send({ linkMode: 'COMMON', list: codes.map((code) => ({ code, target: null, vendorIds: vendors.map((v) => v.id) })) })
    .expect(200);
}
