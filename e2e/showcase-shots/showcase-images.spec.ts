/**
 * Real product screens for the public website (Kunal 2027-01-02: "real dashboard visuals, no fake data that could
 * mislead"). Every picture is the running app with the same demo organization the Support FAQ pictures use
 * (faq-shots/faq-data.ts), in the default professional look, at 1440 × 900. No markers, nothing painted over.
 *
 *   pnpm --filter @zapx/e2e showcase:images
 *
 * Output: apps/studio/public/showcase/screens/<id>.webp (ids match SHOWCASE.tour.screens in
 * apps/studio/lib/showcase/content.ts) and apps/studio/public/showcase/og-sampcode.png (1200 × 630 sharing card).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { createDemo, type Demo } from '../faq-shots/faq-data';

const OUT = join(__dirname, '../../apps/studio/public/showcase');
const W = 1440;
const H = 900;

async function toWebp(page: Page, png: Buffer): Promise<Buffer> {
  const data = await page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    c.getContext('2d')!.drawImage(img, 0, 0);
    return c.toDataURL('image/webp', 0.82).split(',')[1];
  }, png.toString('base64'));
  return Buffer.from(data!, 'base64');
}

const settle = async (page: Page) => {
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.waitForTimeout(1200);
};

const survey = async (page: Page, id: string, tab?: string) => {
  await page.goto(`/surveys/${id}`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  if (tab) await page.getByRole('tab', { name: tab, exact: true }).click();
  await settle(page);
};

const SHOTS: Record<string, (page: Page, d: Demo) => Promise<void>> = {
  dashboard: async (page) => {
    await page.goto('/');
    await expect(page.getByTestId('dashboard-surveys')).toBeVisible();
    await settle(page);
  },
  build: async (page, d) => {
    await survey(page, d.draftId, 'Build');
    await page
      .getByText('Which coffee brand do you buy most often?')
      .first()
      .click()
      .catch(() => undefined);
    await settle(page);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(300);
  },
  qa: (page, d) => survey(page, d.liveId, 'QA lab'),
  security: (page, d) => survey(page, d.liveId, 'Security checks'),
  vendors: async (page, d) => {
    await survey(page, d.liveId, 'Vendors & redirects');
    // The vendor cards, below the survey header and countries.
    await page.evaluate(() => window.scrollBy(0, 560));
    await page.waitForTimeout(400);
  },
  analysis: async (page, d) => {
    await survey(page, d.liveId, 'Analysis');
    await page
      .getByRole('button', { name: 'Run', exact: true })
      .click()
      .catch(() => undefined);
    await settle(page);
    await page.evaluate(() => window.scrollBy(0, 380));
    await page.waitForTimeout(400);
  },
  reports: async (page) => {
    await page.goto('/reports');
    await settle(page);
  },
};

test('website screens', async ({ page, browser }) => {
  mkdirSync(join(OUT, 'screens'), { recursive: true });
  await page.setViewportSize({ width: W, height: H });
  const demo = await createDemo(page, `site${Date.now().toString(36)}`);
  // No greeting cards over the screens (automated browsers get none anyway); the left menu stays open.
  for (const [id, shot] of Object.entries(SHOTS)) {
    await shot(page, demo);
    await page.mouse.move(W - 5, H - 5);
    const png = await page.screenshot({ animations: 'disabled', caret: 'hide' });
    const webp = await toWebp(page, png);
    writeFileSync(join(OUT, 'screens', `${id}.webp`), webp);
    console.log(`[showcase] ${id} ${Math.round(webp.length / 1024)} KB`);
  }

  // Sharing card: brand, promise and the real dashboard screen.
  const card = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  const shot = readFileSync(join(OUT, 'screens', 'dashboard.webp')).toString('base64');
  const icon = readFileSync(join(__dirname, '../../apps/studio/public/brand/sampcode-icon.svg')).toString('base64');
  await card.setContent(`<!doctype html><html><head><style>
    @font-face{font-family:Plex;src:url('data:font/woff2;base64,${readFileSync(join(__dirname, '../../apps/studio/public/fonts/ibm-plex-sans-latin-700-normal.woff2')).toString('base64')}') format('woff2');font-weight:700}
    @font-face{font-family:Plex;src:url('data:font/woff2;base64,${readFileSync(join(__dirname, '../../apps/studio/public/fonts/ibm-plex-sans-latin-400-normal.woff2')).toString('base64')}') format('woff2');font-weight:400}
    *{box-sizing:border-box;margin:0}body{width:1200px;height:630px;overflow:hidden;font-family:Plex,sans-serif;color:#fff;
    background:radial-gradient(70% 90% at 10% 0%,#1d2a63 0%,#080d1c 65%);position:relative}
    .o{position:absolute;border-radius:50%;filter:blur(80px);opacity:.55}.a{width:480px;height:480px;right:-120px;top:-140px;background:#8b5cf6}
    .b{width:380px;height:380px;left:-120px;bottom:-200px;background:#14b8a6;opacity:.35}
    .l{position:absolute;left:64px;top:70px;width:520px}.brand{display:flex;align-items:center;gap:14px;font-size:30px;font-weight:700}
    .brand b{background:linear-gradient(90deg,#8ea2ff,#c4b5fd);-webkit-background-clip:text;color:transparent}
    h1{margin-top:44px;font-size:50px;line-height:1.08;letter-spacing:-.02em}h1 span{display:block;background:linear-gradient(90deg,#8ea2ff,#c4b5fd 50%,#5eead4);-webkit-background-clip:text;color:transparent}
    p{margin-top:22px;font-size:21px;color:#b9c2d8;line-height:1.4}.tag{margin-top:36px;font-size:16px;letter-spacing:.18em;text-transform:uppercase;color:#8e99b8}
    .s{position:absolute;left:640px;top:96px;width:720px;border-radius:14px;overflow:hidden;box-shadow:0 30px 80px -10px rgba(0,0,0,.7),0 0 0 1px rgba(255,255,255,.12)}
    .s img{display:block;width:100%}</style></head><body><span class="o a"></span><span class="o b"></span>
    <div class="l"><div class="brand"><img src="data:image/svg+xml;base64,${icon}" width="52" height="52">Samp<b>Code</b></div>
    <h1>Survey software for<span>market research teams</span></h1><p>Program, test, protect, field and deliver surveys in one secure workspace.</p>
    <div class="tag">Write. Run. Ship. · by Sampledge</div></div>
    <div class="s"><img src="data:image/webp;base64,${shot}"></div></body></html>`);
  await card.waitForTimeout(300);
  writeFileSync(join(OUT, 'og-sampcode.png'), await card.screenshot());
  await card.close();
});
