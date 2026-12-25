import { expect, type Page } from '@playwright/test';

/**
 * Issue #141: the studio has no New project form any more (a survey's project is made with the survey).
 * Specs that need a project of their own, e.g. to set up vendors on its page, make one through the API.
 */
export async function createProject(page: Page, name: string, client?: string): Promise<{ id: string; name: string }> {
  const headers = { 'x-zapx-csrf': '1' };
  let clientId: string | undefined;
  if (client) {
    const list = (await (await page.request.get('/api/companies?kind=CLIENT')).json()) as Array<{ id: string; name: string }>;
    clientId = list.find((c) => c.name === client)?.id;
    expect(clientId, `client ${client}`).toBeTruthy();
  }
  const res = await page.request.post('/api/projects', { data: { name, ...(clientId ? { clientId } : {}) }, headers });
  expect(res.ok(), await res.text()).toBe(true);
  return res.json();
}

/** Make a project through the API and open its setup page. */
export async function openNewProject(page: Page, name: string, client?: string) {
  const p = await createProject(page, name, client);
  await page.goto(`/projects/${p.id}`);
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  return p;
}
