/**
 * A read-only API key (role VIEWER) of the given administrator or programmer: the read-only actor of the tests.
 *
 * ADR 0080 (Kunal 2026-12-30): viewer MEMBERS are outside people who only see the survey status dashboard, so tests
 * that need "someone who can read but not change" use a read-only key instead, which keeps its creator's scope.
 */
import type request from 'supertest';

type Http = ReturnType<typeof request>;

export async function readOnlyKey(http: Http, creator: Record<string, string>, name = 'Read only'): Promise<Record<string, string>> {
  const key = (await http.post('/api/api-keys').set(creator).send({ name, role: 'VIEWER' }).expect(201)).body.key as string;
  return { Authorization: `Bearer ${key}` };
}
