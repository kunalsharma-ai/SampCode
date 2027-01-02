/**
 * Public website (Kunal 2027-01-02): one common address. A visitor without a session sees the cinematic website at
 * `/`; a member with a session gets the dashboard. Checks the sections, zero overlapping on desktop, tablet and
 * phone, the opening film (once, skippable), the 30-second film, the sign-in page links and the SEO basics
 * (canonical, JSON-LD, robots.txt, sitemap.xml, noindex on the application).
 */
import { expect, test, type Page } from '@playwright/test';

test.use({ storageState: { cookies: [], origins: [] } });

/** Overlapping visible content boxes and horizontal overflow (decorations and closed FAQ answers excluded). */
async function layoutProblems(page: Page) {
  return page.evaluate(() => {
    const vw = window.innerWidth;
    const sel = 'h1,h2,h3,p,li,a,button,img,dt,dd,summary,pre';
    const els = [...document.querySelectorAll(`.sx main ${sel}, .sx footer ${sel}`)].filter((e) => {
      if ((e.closest('details:not([open])') && !e.closest('summary')) || e.closest('[aria-hidden="true"]') || e.closest('[hidden]'))
        return false;
      if (e.closest('.sr-only') || e.closest('.sx-ribbon')) return false;
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden';
    });
    const boxes = els.map((e) => ({ e, r: e.getBoundingClientRect() }));
    const out: string[] = [];
    for (let i = 0; i < boxes.length; i++) {
      const a = boxes[i]!;
      if (a.r.right > vw + 1 || a.r.left < -1) out.push(`outside: ${a.e.tagName} ${(a.e.textContent ?? '').trim().slice(0, 40)}`);
      for (let j = i + 1; j < boxes.length; j++) {
        const b = boxes[j]!;
        if (a.e.contains(b.e) || b.e.contains(a.e)) continue;
        const ox = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
        const oy = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
        if (ox > 2 && oy > 2) out.push(`${(a.e.textContent ?? '').trim().slice(0, 30)} X ${(b.e.textContent ?? '').trim().slice(0, 30)}`);
      }
    }
    if (document.documentElement.scrollWidth > vw) out.push(`horizontal scroll ${document.documentElement.scrollWidth} > ${vw}`);
    return out;
  });
}

test.describe('public website', () => {
  test('visitors see the website at / with every section, no overlapping at any size', async ({ browser }) => {
    for (const [w, h] of [
      [1440, 900],
      [820, 1180],
      [390, 844],
    ] as const) {
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, reducedMotion: 'reduce' });
      const page = await ctx.newPage();
      await page.goto('/');
      await expect(page).toHaveURL(/\/$/);
      await expect(page.getByRole('heading', { level: 1 })).toContainText('Program smarter.');
      for (const id of ['about', 'features', 'why', 'security', 'how', 'pricing', 'faq'])
        await expect(page.locator(`section#${id} h2`)).toBeVisible();
      await expect(page.getByTestId('sx-tour').getByRole('tab')).toHaveCount(7);
      expect(await layoutProblems(page), `${w}x${h}`).toEqual([]);
      await ctx.close();
    }
  });

  test('phone menu, feature tabs and the login link work', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await page.goto('/');
    await page.getByRole('button', { name: 'Open menu' }).click();
    const sheet = page.locator('#sx-nav-sheet');
    await expect(sheet).toBeVisible();
    await sheet.getByRole('link', { name: 'Security' }).click();
    await expect(sheet).toBeHidden();
    const tour = page.getByTestId('sx-tour');
    await tour.getByRole('tab', { name: 'Reports' }).click();
    await expect(tour.getByRole('tab', { name: 'Reports' })).toHaveAttribute('aria-selected', 'true');
    await expect(tour.getByRole('tabpanel')).toContainText('Reports for operations and finance');
    await page.getByTestId('sx-nav').getByRole('link', { name: 'Login' }).click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
    await ctx.close();
  });

  test('the opening film plays once and can be skipped; the 30-second film opens and closes', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('sampcode.film.allowAutomated', '1'));
    await page.goto('/');
    await expect(page.getByTestId('film-intro')).toBeVisible();
    await page.getByTestId('film-skip').click();
    await expect(page.getByTestId('film-intro')).toHaveCount(0);
    await page.goto('/login');
    await page.waitForTimeout(800);
    await expect(page.getByTestId('film-intro')).toHaveCount(0);
    await page.getByRole('button', { name: /Watch the 30-second film/ }).click();
    await expect(page.getByTestId('film')).toBeVisible();
    await expect(page.getByTestId('film').getByText('SampCode', { exact: true })).toBeVisible();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByTestId('film').getByText('Write.', { exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('film')).toHaveCount(0);
  });

  test('members with a session get the dashboard at /', async ({ page }) => {
    const run = `web${Date.now().toString(36)}`;
    await page.goto('/login');
    await page.getByRole('button', { name: 'New here? Create an organization' }).click();
    await page.getByLabel('Organization').fill(`Web ${run}`);
    await page.getByLabel('Your name').fill('Web Admin');
    await page.getByLabel('Email').fill(`${run}@test.zapx`);
    await page.getByLabel('Password').fill('correct-horse-battery');
    await page.getByLabel('Type it again').fill('correct-horse-battery');
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByTestId('dashboard-surveys')).toBeVisible();
    await page.goto('/');
    await expect(page.getByTestId('dashboard-surveys')).toBeVisible();
    await expect(page.getByTestId('showcase')).toHaveCount(0);
    // The website stays reachable for members at /why-sampcode.
    await page.goto('/why-sampcode');
    await expect(page.getByTestId('showcase')).toBeVisible();
  });

  test('SEO basics: canonical, structured data, robots.txt, sitemap and noindex on the app', async ({ page, request }) => {
    await page.goto('/');
    const canonical = await page.locator('link[rel="canonical"]').getAttribute('href');
    expect(canonical).toMatch(/^https:\/\/[^/]+\/?$/);
    expect(await page.locator('meta[name="robots"]').getAttribute('content')).toContain('index');
    expect(await page.locator('meta[property="og:image"]').getAttribute('content')).toContain('/showcase/og-sampcode.png');
    expect(await page.locator('h1').count()).toBe(1);
    const ld = JSON.parse((await page.locator('script[type="application/ld+json"]').textContent()) ?? '{}');
    const types = (ld['@graph'] as Array<{ '@type': string }>).map((n) => n['@type']);
    expect(types).toEqual(
      expect.arrayContaining(['Organization', 'WebSite', 'WebPage', 'SoftwareApplication', 'BreadcrumbList', 'FAQPage']),
    );
    const faq = (ld['@graph'] as Array<{ '@type': string; mainEntity?: unknown[] }>).find((n) => n['@type'] === 'FAQPage');
    expect(faq?.mainEntity?.length).toBe(await page.locator('.sx-faq-item').count());
    for (const img of await page.locator('.sx main img').all()) expect(await img.getAttribute('alt')).toBeTruthy();

    const robots = await (await request.get('/robots.txt')).text();
    expect(robots).toContain('Disallow: /api/');
    expect(robots).toContain('Disallow: /surveys');
    expect(robots).toContain('Sitemap: ');
    const sitemap = await (await request.get('/sitemap.xml')).text();
    expect(sitemap).toContain('<loc>');
    expect(sitemap).toContain('/showcase/screens/dashboard.webp');

    await page.goto('/login');
    expect(await page.locator('link[rel="canonical"]').getAttribute('href')).toMatch(/\/login$/);
    // As a search engine gets it: in a browser the page sends a signed-out visitor on to /login, which may be indexed.
    const surveys = await (await request.get('/surveys')).text();
    expect(surveys).toMatch(/<meta name="robots" content="noindex/);
    const missing = await request.get('/no-such-page-here');
    expect(missing.status()).toBe(404);
  });
});
