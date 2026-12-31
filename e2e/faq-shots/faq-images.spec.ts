/**
 * Support FAQ pictures (Kunal 2026-12-31). Every written FAQ answer in apps/studio/lib/supportFaq.ts lists its
 * pictures (`images`); this script makes each of them from the running app with demo data, in the light and
 * the dark page colours, with numbered amber markers that match the answer's numbered steps.
 *
 *   pnpm --filter @zapx/e2e faq:images          (servers must be running; see faq-shots.config.ts)
 *   FAQ_ONLY=smtp,links FAQ_MODES=light pnpm --filter @zapx/e2e faq:images   (only some answers / page colours)
 *
 * Output: apps/studio/public/support/faq/<file>.webp (light) and <file>-dark.webp, plus sizes.json with each
 * picture's width and height (the FAQ reserves the space, so the answer does not jump while it loads).
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { FAQS } from '../../apps/studio/lib/supportFaq';
import { createDemo, headers, PASSWORD, type Demo } from './faq-data';

const OUT = join(__dirname, '../../apps/studio/public/support/faq');
const operatorCli = join(__dirname, '../../apps/api/dist/cli/set-operator.js');
const WIDTH = 1440;
const HEIGHT = 940;
const SIDEBAR = 248;

type Mode = 'light' | 'dark';

/** A highlighted spot: a box around the element, with a numbered badge (n) or no badge. */
interface Mark {
  at: Locator;
  n?: number | string;
}
interface Frame {
  marks: Mark[];
  /** Extra elements the picture must show, without a marker. */
  include?: Locator[];
  /** Show the left menu too. */
  sidebar?: boolean;
  /** Show the whole visible window instead of cropping to the marked area. */
  window?: boolean;
  /** Crop left and right to the marked area too (pop-ups). */
  tight?: boolean;
  /** Runs after the picture is taken. */
  after?: () => void;
}
type Shot = (page: Page, d: Demo) => Promise<Frame>;

const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true });
const survey = async (page: Page, id: string, tabName?: string) => {
  await page.goto(`/surveys/${id}`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  if (tabName) {
    await tab(page, tabName).click();
    await page.waitForTimeout(400);
  }
};
const go = async (page: Page, path: string) => {
  await page.goto(path);
  await page.waitForLoadState('networkidle').catch(() => undefined);
};
const menuLink = (page: Page, name: string) => page.getByRole('complementary', { name: 'Main' }).getByRole('link', { name, exact: true });
/**
 * Integrations are managed by the organization that runs the installation, so the demo organization is made that
 * one just for the Integrations picture (set-operator.js), and the previous operator is put back right after.
 */
let previousOperator: string | null = null;
const cli = (who: string) => execFileSync('node', [operatorCli, who], { stdio: ['ignore', 'pipe', 'pipe'] }).toString();
function operator(email: string) {
  const out = cli(email);
  if (previousOperator === null) previousOperator = /previous=(.*)/.exec(out)?.[1]?.trim() ?? '';
}
function restoreOperator() {
  if (previousOperator === null) return;
  for (const id of previousOperator.split(',').filter(Boolean)) cli(id);
  previousOperator = null;
}
const settingsTab = (page: Page, name: string) => page.locator('nav').getByRole('link', { name, exact: true }).first();

/**
 * Each picture: open the screen, do what the steps say, and return what to mark. File names are the ones
 * listed in supportFaq.ts; the spec fails when a listed picture has no recipe here.
 */
const SHOTS: Record<string, Shot> = {
  // ---------------------------------------------------------------- getting started
  'first-survey': async (page) => {
    await go(page, '/surveys');
    await page
      .getByRole('button', { name: /New survey/ })
      .last()
      .click();
    const dialog = page.getByRole('dialog', { name: 'Create a survey' });
    await expect(dialog.getByTestId('create-survey-client')).toBeEnabled();
    await dialog.getByTestId('create-survey-client').selectOption({ label: 'Acme Foods' });
    await dialog.getByLabel('Survey title').fill('Coffee habits 2027');
    return {
      marks: [
        { at: dialog.getByTestId('create-survey-client'), n: 2 },
        { at: dialog.getByLabel('Survey title'), n: 2 },
        { at: dialog.getByRole('radiogroup').first(), n: 2 },
        { at: dialog.getByRole('button', { name: 'Create survey' }), n: 3 },
      ],
      include: [dialog],
      tight: true,
    };
  },
  'setup-order': async (page) => {
    await go(page, '/settings');
    return {
      sidebar: true,
      marks: [
        { at: menuLink(page, 'Users & permissions'), n: 1 },
        { at: menuLink(page, 'Companies'), n: 2 },
        { at: settingsTab(page, 'Email (SMTP)'), n: 3 },
        { at: settingsTab(page, 'Security checks'), n: 4 },
        { at: settingsTab(page, 'Application view settings'), n: 5 },
      ],
      include: [page.getByRole('heading', { level: 1 }), menuLink(page, 'Dashboard')],
    };
  },
  roles: async (page) => {
    await go(page, '/settings/users');
    const team = page.getByTestId('team');
    const role = team.getByRole('combobox', { name: 'Role', exact: true });
    await role.selectOption('INTERVIEWER').catch(() => role.selectOption({ label: 'interviewer' }));
    return {
      marks: [
        { at: team.getByRole('columnheader', { name: 'Role' }), n: '1–4' },
        { at: role, n: '1–4' },
      ],
      include: [team.getByRole('table').first(), team.getByTestId('access-period')],
    };
  },
  // ---------------------------------------------------------------- build
  'add-question': async (page, d) => {
    await survey(page, d.draftId, 'Build');
    return {
      marks: [
        { at: tab(page, 'Build'), n: 1 },
        { at: page.getByRole('button', { name: 'New question', exact: true }).first(), n: 2 },
        { at: page.getByLabel(/^Question text/).first(), n: 3 },
        { at: page.getByRole('button', { name: /New page/ }).first(), n: 4 },
      ],
    };
  },
  'add-question-2': async (page, d) => {
    await survey(page, d.draftId, 'Build');
    await page.getByRole('button', { name: 'New question', exact: true }).first().click();
    const picker = page.locator('.q-picker');
    await expect(picker).toBeVisible();
    const card = picker.getByTestId('question-type-card').first();
    await page.mouse.move(5, 5);
    await card.getByRole('button', { name: /^Add / }).hover();
    await page.waitForTimeout(900);
    return { marks: [{ at: card, n: 2 }], include: [picker], tight: true };
  },
  'question-bank': async (page, d) => {
    await survey(page, d.draftId, 'Build');
    return {
      marks: [
        { at: page.getByTestId('bank-star').first(), n: '1–2' },
        { at: page.getByRole('button', { name: 'Add question from bank' }).first(), n: 3 },
      ],
    };
  },
  'copy-survey': async (page) => {
    await go(page, '/surveys');
    const row = page.getByRole('row', { name: /Coffee habits 2027/ });
    return {
      marks: [
        { at: row.getByRole('cell').first(), n: 1 },
        { at: row.getByTestId('copy-survey'), n: 2 },
      ],
      include: [page.getByRole('table')],
    };
  },
  'copy-survey-2': async (page) => {
    await go(page, '/surveys');
    await page
      .getByRole('row', { name: /Coffee habits 2027/ })
      .getByTestId('copy-survey')
      .click();
    const dialog = page.getByTestId('copy-survey-dialog');
    await expect(dialog).toBeVisible();
    return { marks: [{ at: dialog.getByRole('textbox').first(), n: 3 }], include: [dialog], tight: true };
  },
  design: async (page, d) => {
    await survey(page, d.draftId, 'Design');
    return {
      marks: [
        { at: tab(page, 'Design'), n: 1 },
        { at: page.getByRole('tab', { name: /Library/ }).first(), n: 2 },
        { at: page.getByRole('tab', { name: /Customize/ }).first(), n: 2 },
        { at: page.getByRole('tab', { name: /Devices/ }).first(), n: 3 },
      ],
      include: [page.getByRole('heading', { name: /Design library/ })],
    };
  },
  'welcome-end': async (page, d) => {
    await survey(page, d.draftId, 'Build');
    await page
      .getByRole('button', { name: /Survey settings/ })
      .first()
      .click();
    const welcome = page.getByTestId('welcome-page-section');
    await expect(welcome).toBeVisible();
    return {
      marks: [
        { at: page.getByRole('button', { name: /Survey settings/ }).first(), n: 1 },
        { at: welcome.getByRole('checkbox').first().locator('xpath=ancestor::label[1]'), n: 2 },
      ],
      include: [welcome],
    };
  },
  'welcome-end-2': async (page, d) => {
    await survey(page, d.draftId, 'Design');
    await page
      .getByRole('tab', { name: /Customize/ })
      .first()
      .click();
    const footer = page.getByLabel('Footer (small print under the survey)');
    await footer.scrollIntoViewIfNeeded();
    return {
      marks: [{ at: footer, n: 3 }],
    };
  },
  'welcome-end-3': async (page, d) => {
    await survey(page, d.draftId, 'Build');
    await page
      .getByRole('button', { name: /Survey settings/ })
      .first()
      .click();
    const thanks = page.getByLabel('Thank-you text (completes)');
    await thanks.scrollIntoViewIfNeeded();
    return { marks: [{ at: thanks, n: 4 }], include: [page.getByTestId('welcome-page-section')] };
  },
  languages: async (page, d) => {
    await survey(page, d.liveId, 'Languages');
    return {
      marks: [
        { at: tab(page, 'Languages'), n: 1 },
        { at: page.getByText('Add a language', { exact: true }).first(), n: 1 },
        { at: page.getByText('Survey view', { exact: true }).first(), n: 3 },
      ],
    };
  },
  // ---------------------------------------------------------------- logic
  'skip-logic': async (page, d) => {
    await survey(page, d.draftId, 'Build');
    await page
      .getByRole('button', { name: 'Expand all' })
      .click()
      .catch(() => undefined);
    await page.getByText('How do you describe yourself?').first().click();
    await page
      .getByRole('button', { name: /Logic & validation/ })
      .first()
      .click();
    const skip = page.getByTestId('skip-logic').first();
    await page.waitForTimeout(500);
    const panel = page.getByRole('heading', { name: /Logic & validation/ }).last();
    return {
      marks: [
        { at: panel, n: 1 },
        { at: skip, n: 2 },
        { at: page.getByText(/Terminate if selected/).first(), n: 3 },
      ],
    };
  },
  quotas: async (page, d) => {
    await survey(page, d.draftId, 'Build');
    await page
      .getByRole('button', { name: /Survey settings/ })
      .first()
      .click();
    const section = page.getByRole('group', { name: 'More options' }).getByRole('button', { name: /Quotas/ });
    await section.click();
    const add = page.getByRole('button', { name: '+ Quota' });
    await add.click();
    await page.waitForTimeout(300);
    return {
      marks: [
        { at: page.getByRole('button', { name: /Survey settings/ }).first(), n: 1 },
        { at: section, n: 1 },
        {
          at: page
            .getByRole('table')
            .filter({ has: page.getByRole('columnheader', { name: /Target/i }) })
            .last(),
          n: 2,
        },
        { at: add, n: 2 },
      ],
    };
  },
  'quotas-2': async (page, d) => {
    await survey(page, d.liveId, 'Quotas & data');
    return {
      marks: [
        { at: tab(page, 'Quotas & data'), n: 3 },
        { at: page.getByRole('heading', { name: /^Quotas/ }).first(), n: 3 },
      ],
    };
  },
  'test-survey': async (page, d) => {
    await survey(page, d.liveId, 'QA lab');
    return {
      marks: [
        { at: page.getByRole('heading', { name: /Logic check/ }).first(), n: 1 },
        { at: page.getByRole('button', { name: 'Run QA' }), n: 2 },
        { at: page.getByTestId('open-test-link').first(), n: 3 },
      ],
    };
  },
  // ---------------------------------------------------------------- launch
  publish: async (page, d) => {
    await survey(page, d.draftId);
    await page.getByRole('button', { name: 'Publish', exact: true }).click();
    const dialog = page.getByTestId('launch-mode-dialog');
    await expect(dialog).toBeVisible();
    return {
      marks: [
        { at: page.getByRole('button', { name: 'Publish', exact: true }), n: 1 },
        { at: dialog.getByTestId('launch-online').locator('xpath=..'), n: 2 },
        { at: dialog.getByTestId('launch-phone').locator('xpath=..'), n: 2 },
        { at: dialog.getByTestId('launch-country-select'), n: 2 },
      ],
      include: [dialog],
      tight: true,
    };
  },
  status: async (page, d) => {
    await survey(page, d.liveId);
    return {
      marks: [{ at: page.getByTestId('status-switch'), n: 1 }],
      include: [page.getByRole('heading', { level: 1 }), page.getByTestId('survey-link-bar')],
    };
  },
  links: async (page, d) => {
    await survey(page, d.liveId, 'Share & manage');
    return {
      marks: [
        { at: tab(page, 'Share & manage'), n: 1 },
        { at: page.getByText('Survey link with respondent ID').first(), n: 2 },
        { at: page.getByTestId('open-test-link').first(), n: 3 },
        { at: page.getByRole('tab', { name: /Access & schedule/ }).first(), n: 4 },
      ],
    };
  },
  'multi-country': async (page, d) => {
    await survey(page, d.liveId, 'Vendors & redirects');
    const panel = page.getByTestId('survey-countries');
    await panel.scrollIntoViewIfNeeded();
    return {
      marks: [
        { at: panel.getByLabel('Country to add'), n: 1 },
        {
          at: panel
            .getByText('One common link for all countries')
            .locator('xpath=ancestor::*[.//*[contains(text(),"A different link")]][1]'),
          n: 2,
        },
        { at: panel.getByTestId('country-IN'), n: 3 },
      ],
      include: [panel],
    };
  },
  // ---------------------------------------------------------------- vendors
  'add-company': async (page) => {
    await go(page, '/companies');
    return {
      marks: [{ at: page.getByRole('button', { name: '+ Add company' }), n: 1 }],
      include: [page.getByRole('table')],
    };
  },
  'add-company-2': async (page) => {
    await go(page, '/companies');
    await page.getByRole('button', { name: '+ Add company' }).click();
    const form = page.getByTestId('company-editor');
    await expect(form).toBeVisible();
    await form.getByRole('checkbox', { name: /Vendor/ }).check();
    await page.waitForTimeout(300);
    const vendor = form.getByTestId('company-vendor');
    return {
      marks: [
        { at: form.locator('fieldset.sc-company-kind'), n: 2 },
        { at: vendor.getByLabel(/Vendor ID/), n: 3 },
        { at: form.getByTestId('company-links'), n: 3 },
        { at: form.getByRole('button', { name: /^Save|Add company$/ }).last(), n: 4 },
      ],
      include: [form],
    };
  },
  'vendor-links': async (page, d) => {
    await survey(page, d.liveId, 'Vendors & redirects');
    const vendors = page.getByTestId('survey-vendors');
    return {
      marks: [
        { at: tab(page, 'Vendors & redirects'), n: 1 },
        { at: vendors.locator('select').filter({ hasText: 'Choose a vendor' }), n: 2 },
        { at: vendors.getByRole('button', { name: '+ Add vendor' }), n: 2 },
        { at: vendors.getByRole('button', { name: 'Survey link' }).first(), n: 3 },
        { at: vendors.locator('select').filter({ hasText: 'Active' }).first(), n: 4 },
      ],
      include: [vendors.getByText('Quick Panel').first()],
    };
  },
  redirects: async (page, d) => {
    await survey(page, d.liveId, 'Vendors & redirects');
    const vendors = page.getByTestId('survey-vendors');
    await vendors.getByRole('button', { name: 'Edit' }).first().click();
    await page.waitForTimeout(400);
    const table = vendors
      .getByRole('table')
      .filter({ has: page.getByRole('columnheader', { name: /Redirect URL/i }) })
      .first();
    return {
      marks: [{ at: table, n: 1 }],
      include: [table],
    };
  },
  // ---------------------------------------------------------------- security
  'security-checks': async (page) => {
    await go(page, '/settings/security');
    const row = (name: string) =>
      page.getByText(name, { exact: true }).first().locator(`xpath=ancestor::*[.//button[normalize-space()='On']][1]`);
    return {
      marks: [
        { at: row('Captcha'), n: 1 },
        { at: row('Duplicate detection'), n: 1 },
        { at: page.getByText('Setup needed').first(), n: 3 },
        { at: page.getByRole('button', { name: /Save security checks/ }), n: 1 },
      ],
      include: [page.getByRole('heading', { name: /Organization defaults/ })],
    };
  },
  quality: async (page, d) => {
    await survey(page, d.liveId, 'Quality & fieldwork');
    return {
      marks: [
        { at: tab(page, 'Quality & fieldwork'), n: 1 },
        { at: page.getByRole('heading', { name: /Quality review|Review queue/ }).first(), n: 2 },
      ],
    };
  },
  // ---------------------------------------------------------------- phone
  'phone-survey': async (page, d) => {
    await survey(page, d.draftId);
    await page.getByRole('button', { name: 'Publish', exact: true }).click();
    const dialog = page.getByTestId('launch-mode-dialog');
    await dialog.getByTestId('launch-phone').check();
    await expect(dialog.getByTestId('phone-interviewers')).toBeVisible();
    return {
      marks: [
        { at: dialog.getByTestId('launch-phone').locator('xpath=..'), n: 1 },
        { at: dialog.getByTestId('phone-interviewers'), n: 2 },
      ],
      include: [dialog],
      tight: true,
    };
  },
  'interviewer-access': async (page) => {
    await go(page, '/settings/users');
    const team = page.getByTestId('team');
    const role = team.getByRole('combobox', { name: 'Role', exact: true });
    await role.selectOption('INTERVIEWER').catch(() => role.selectOption({ label: 'interviewer' }));
    const period = team.getByTestId('access-period').last();
    await expect(period).toBeVisible();
    return {
      marks: [
        { at: role, n: 1 },
        { at: period, n: 2 },
      ],
      include: [team.getByText('Add a team member', { exact: true })],
    };
  },
  // ---------------------------------------------------------------- data
  export: async (page, d) => {
    await survey(page, d.liveId, 'Quotas & data');
    return {
      marks: [
        { at: tab(page, 'Quotas & data'), n: 1 },
        { at: page.getByRole('link', { name: 'Export Excel' }), n: 2 },
        { at: page.getByRole('link', { name: /Export SPSS/ }), n: 2 },
        { at: page.getByTestId('export-jobs').getByRole('button', { name: /Excel/ }).first(), n: 3 },
      ],
    };
  },
  analysis: async (page, d) => {
    await survey(page, d.liveId, 'Analysis');
    return {
      marks: [
        { at: tab(page, 'Analysis'), n: 1 },
        { at: page.getByText('Frequencies', { exact: true }).first(), n: 2 },
        { at: page.getByText('Crosstab', { exact: true }).first(), n: 2 },
        { at: page.getByRole('button', { name: 'Save report' }), n: 3 },
      ],
    };
  },
  reports: async (page) => {
    await go(page, '/reports');
    return {
      sidebar: true,
      marks: [
        { at: menuLink(page, 'Reports'), n: 1 },
        { at: page.getByText('Filters', { exact: true }).first(), n: 2 },
        { at: page.getByText('Columns', { exact: true }).first(), n: 2 },
        { at: page.getByTestId('run-report'), n: 3 },
        { at: page.getByTestId('download-xlsx'), n: 3 },
      ],
      include: [page.getByRole('heading', { level: 1 })],
    };
  },
  invoice: async (page, d) => {
    await survey(page, d.closedId, 'Invoice');
    const inv = page.getByTestId('survey-invoice');
    await expect(inv).toBeVisible();
    await page.getByTestId('invoice-completes').fill('400');
    await page.getByTestId('invoice-rate').fill('4.5');
    return {
      marks: [
        { at: tab(page, 'Invoice'), n: 1 },
        { at: page.getByTestId('invoice-completes'), n: 2 },
        { at: page.getByTestId('invoice-rate'), n: 2 },
        { at: page.getByTestId('invoice-save'), n: 2 },
        { at: page.getByTestId('invoice-total'), n: 3 },
      ],
    };
  },
  // ---------------------------------------------------------------- team
  invite: async (page) => {
    await go(page, '/settings/users');
    const team = page.getByTestId('team');
    return {
      marks: [
        { at: team.getByText('Add a team member', { exact: true }), n: 1 },
        { at: team.getByLabel('Member name'), n: 2 },
        { at: team.getByLabel('Member email'), n: 2 },
        { at: team.getByRole('combobox', { name: 'Role', exact: true }), n: 2 },
        { at: team.getByLabel('Survey access').last(), n: 2 },
        { at: team.getByLabel('Initial password'), n: 3 },
      ],
    };
  },
  permissions: async (page) => {
    await go(page, '/settings/users');
    const open = page.getByRole('button', { name: 'Permissions of Neha Verma' });
    await open.click();
    const grid = page.getByTestId('permission-grid').first();
    await expect(grid).toBeVisible();
    return {
      marks: [
        { at: open, n: 1 },
        { at: grid.getByRole('columnheader', { name: 'Access' }), n: 2 },
        { at: grid.getByRole('columnheader', { name: 'Edit' }), n: 2 },
        { at: grid.getByRole('columnheader', { name: 'Delete' }), n: 2 },
        { at: page.getByTestId('grid-full-access').first(), n: 3 },
      ],
      include: [grid.getByRole('row').nth(4)],
    };
  },
  // ---------------------------------------------------------------- settings
  smtp: async (page) => {
    await go(page, '/settings/email');
    await page.getByLabel('Our own SMTP server').check();
    await page.waitForTimeout(300);
    return {
      marks: [
        { at: settingsTab(page, 'Email (SMTP)'), n: 1 },
        { at: page.getByLabel('Our own SMTP server').locator('xpath=ancestor::label[1]'), n: 2 },
        { at: page.getByPlaceholder('smtppro.zoho.in'), n: 2 },
        { at: page.getByRole('button', { name: 'Save', exact: true }), n: 3 },
        { at: page.getByRole('button', { name: /Send test email/ }), n: 3 },
      ],
    };
  },
  'api-keys-integrations': async (page, d) => {
    operator(d.email);
    await go(page, '/settings/integrations');
    const card = page
      .getByRole('heading', { name: /IPinfo/ })
      .locator('xpath=ancestor::*[.//button[normalize-space()="Test connection"]][1]');
    return {
      marks: [
        { at: settingsTab(page, 'Integrations'), n: 1 },
        { at: card.getByRole('button', { name: 'Set up' }), n: 2 },
        { at: card.getByRole('button', { name: /Test connection/ }), n: 2 },
      ],
      include: [card, page.getByRole('heading', { level: 1 })],
      after: () => restoreOperator(),
    };
  },
  automation: async (page) => {
    await go(page, '/automation');
    await page.getByRole('button', { name: /New rule/ }).click();
    await page.waitForTimeout(400);
    return {
      marks: [
        { at: page.getByRole('heading', { level: 1 }), n: 1 },
        { at: page.getByLabel('When', { exact: true }), n: 2 },
        { at: page.getByText('Only if', { exact: true }), n: 2 },
        { at: page.getByText('Then', { exact: true }), n: 2 },
        { at: page.getByText(/An administrator approves before it acts/), n: 3 },
      ],
    };
  },
  // ---------------------------------------------------------------- account
  password: async (page) => {
    await go(page, '/account');
    const panel = page.getByRole('heading', { name: 'Change password' }).locator('xpath=ancestor::*[contains(@class,"panel")][1]');
    return {
      marks: [
        { at: page.getByRole('heading', { name: 'Change password' }), n: 1 },
        { at: page.getByRole('button', { name: 'Change password' }), n: 1 },
      ],
      include: [panel],
    };
  },
  'password-2': async (page) => {
    await go(page, '/account');
    await page
      .getByRole('button', { name: /^Profile and plan/ })
      .first()
      .click();
    const out = page.getByRole('button', { name: /Sign out everywhere/ }).or(page.getByRole('menuitem', { name: /Sign out everywhere/ }));
    await expect(out.first()).toBeVisible();
    return {
      sidebar: true,
      marks: [
        { at: page.getByRole('button', { name: /^Profile and plan/ }).first(), n: 2 },
        { at: out.first(), n: 2 },
      ],
      include: [page.getByRole('heading', { level: 1 })],
    };
  },
  plan: async (page) => {
    await go(page, '/account');
    return {
      marks: [
        { at: page.getByRole('heading', { name: 'Plan' }).locator('xpath=ancestor::section[1]'), n: 1 },
        { at: page.getByRole('link', { name: /Manage plan/ }), n: 2 },
      ],
    };
  },
  appearance: async (page) => {
    await go(page, '/');
    const toggle = page.getByRole('button', { name: /^Page colours/ });
    await toggle.click();
    const panel = page.getByRole('dialog', { name: 'Page colours' });
    await expect(panel).toBeVisible();
    return {
      sidebar: true,
      marks: [
        { at: panel, n: 1 },
        { at: page.getByRole('button', { name: 'Hide menu' }), n: 2 },
      ],
      include: [toggle],
    };
  },
  // ---------------------------------------------------------------- troubleshooting
  'not-available': async (page, d) => {
    await survey(page, d.liveId, 'Share & manage');
    await page
      .getByRole('tab', { name: /Access & schedule/ })
      .first()
      .click();
    await page.waitForTimeout(300);
    return {
      marks: [
        { at: page.getByTestId('status-switch'), n: 1 },
        { at: page.getByTestId('open-link-toggle').locator('xpath=ancestor::label[1]'), n: 2 },
      ],
      include: [page.getByText(/Response limit|Schedule/).last()],
    };
  },
  'emails-not-sent': async (page) => {
    await go(page, '/settings/email');
    return {
      marks: [
        { at: page.getByText('All mail accounts', { exact: true }), n: 1 },
        { at: page.getByRole('button', { name: /Send test email/ }), n: 2 },
      ],
    };
  },
  'emails-not-sent-2': async (page) => {
    await go(page, '/settings/email');
    const log = page.getByRole('heading', { name: /Delivery log/ });
    await log.scrollIntoViewIfNeeded();
    return { marks: [{ at: log, n: 3 }], include: [log.locator('xpath=ancestor::section[1]')] };
  },
  'old-screen': async (page) => {
    await go(page, '/support');
    const still = page.getByTestId('support-still');
    return {
      marks: [
        { at: still.getByRole('button', { name: /Chat with support/ }), n: 3 },
        { at: still.getByRole('button', { name: /Raise a ticket/ }), n: 3 },
      ],
      include: [page.getByRole('button', { name: /A screen looks different/ })],
    };
  },
  'contact-support': async (page) => {
    await go(page, '/support?tab=chat');
    return {
      marks: [
        { at: page.getByTestId('support-tab-chat'), n: 1 },
        { at: page.getByLabel('Your message'), n: 1 },
        { at: page.getByTestId('support-tab-tickets'), n: 3 },
      ],
    };
  },
  'contact-support-2': async (page) => {
    await go(page, '/support?tab=ticket');
    return {
      marks: [
        { at: page.getByTestId('support-tab-ticket'), n: 2 },
        { at: page.getByLabel(/Subject/).first(), n: 2 },
        { at: page.getByText('Priority', { exact: true }).first(), n: 2 },
      ],
    };
  },
};

// ---- drawing and saving -------------------------------------------------------------------------------

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

async function boxOf(l: Locator, file: string, what: string): Promise<Box | null> {
  try {
    await l.first().waitFor({ state: 'visible', timeout: 4000 });
    return await l.first().boundingBox();
  } catch {
    console.warn(`[faq-images] ${file}: ${what} not found, left out`);
    return null;
  }
}

/** Measures every marked element (document coordinates). */
async function measure(page: Page, file: string, frame: Frame) {
  const scrollY = await page.evaluate(() => window.scrollY);
  const doc = (b: Box | null) => (b ? { ...b, y: b.y + scrollY } : null);
  const marks = await Promise.all(frame.marks.map(async (m, i) => ({ n: m.n, box: doc(await boxOf(m.at, file, `mark ${i + 1}`)) })));
  const extras = await Promise.all((frame.include ?? []).map(async (l, i) => doc(await boxOf(l, file, `include ${i + 1}`))));
  return {
    marks: marks.filter((m): m is { n: Mark['n']; box: Box } => !!m.box),
    extras: extras.filter((b): b is Box => !!b),
  };
}

/**
 * Grows the window to the height of the marked area (so nothing needs scrolling and fixed menus stay put),
 * draws the markers, takes the picture and removes the markers.
 */
async function capture(page: Page, file: string, frame: Frame, mode: Mode): Promise<{ png: Buffer; width: number; height: number }> {
  await page.waitForTimeout(300);
  let m = await measure(page, file, frame);
  let all = [...m.marks.map((x) => x.box), ...m.extras];
  if (!all.length) throw new Error(`${file}: nothing to show`);
  const pad = 28;
  const want = Math.max(...all.map((b) => b.y + b.height)) + pad;
  if (want + 320 > HEIGHT) await page.setViewportSize({ width: WIDTH, height: Math.min(3600, Math.ceil(want) + 340) });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(350);
  m = await measure(page, file, frame);
  all = [...m.marks.map((x) => x.box), ...m.extras];
  const vh = page.viewportSize()!.height;
  let top = Math.max(0, Math.min(...all.map((b) => b.y)) - pad);
  let bottom = Math.min(vh, Math.max(...all.map((b) => b.y + b.height)) + pad);
  if (frame.window) {
    top = 0;
    bottom = Math.min(vh, HEIGHT);
  }
  if (bottom - top < 320) bottom = Math.min(vh, top + 320);
  let left = frame.sidebar || frame.window ? 0 : SIDEBAR;
  let right = WIDTH;
  if (frame.tight) {
    left = Math.max(0, Math.min(...all.map((b) => b.x)) - pad);
    right = Math.min(WIDTH, Math.max(...all.map((b) => b.x + b.width)) + pad);
  }

  await page.evaluate(
    ({ marks, mode }) => {
      const layer = document.createElement('div');
      layer.id = 'faq-shot-layer';
      Object.assign(layer.style, {
        position: 'fixed',
        left: '0',
        top: '0',
        width: '0',
        height: '0',
        zIndex: '2147483647',
        pointerEvents: 'none',
      });
      const ring = mode === 'dark' ? '#fbbf24' : '#d97706';
      for (const m of marks) {
        const b = document.createElement('div');
        Object.assign(b.style, {
          position: 'absolute',
          left: `${m.box.x - 5}px`,
          top: `${m.box.y - 5}px`,
          width: `${m.box.width + 10}px`,
          height: `${m.box.height + 10}px`,
          border: `3px solid ${ring}`,
          borderRadius: '10px',
          boxShadow: `0 0 0 4px ${ring}33`,
        });
        layer.appendChild(b);
        if (m.n !== undefined) {
          const s = document.createElement('div');
          s.textContent = String(m.n);
          Object.assign(s.style, {
            position: 'absolute',
            left: `${Math.max(2, m.box.x - 17)}px`,
            top: `${Math.max(2, m.box.y - 17)}px`,
            minWidth: '26px',
            height: '26px',
            padding: '0 6px',
            boxSizing: 'border-box',
            borderRadius: '13px',
            background: ring,
            color: '#1c1917',
            font: '700 14px/26px system-ui, sans-serif',
            textAlign: 'center',
            whiteSpace: 'nowrap',
            boxShadow: '0 2px 6px rgba(0,0,0,.35)',
          });
          layer.appendChild(s);
        }
      }
      document.body.appendChild(layer);
    },
    { marks: m.marks, mode },
  );
  const clip = { x: left, y: top, width: Math.round(right - left), height: Math.round(bottom - top) };
  const png = await page.screenshot({ clip, animations: 'disabled', caret: 'hide' });
  await page.evaluate(() => document.getElementById('faq-shot-layer')?.remove());
  await page.setViewportSize({ width: WIDTH, height: HEIGHT });
  return { png, width: Math.round(clip.width), height: Math.round(clip.height) };
}

/** PNG to WebP with the browser's own encoder (no image library needed). */
async function toWebp(converter: Page, png: Buffer): Promise<Buffer> {
  const data = await converter.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    c.getContext('2d')!.drawImage(img, 0, 0);
    return c.toDataURL('image/webp', 0.78).split(',')[1];
  }, png.toString('base64'));
  return Buffer.from(data, 'base64');
}

async function signedIn(browser: Browser, email: string, mode: Mode) {
  const ctx = await browser.newContext({ viewport: { width: WIDTH, height: HEIGHT }, colorScheme: mode, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();
  // The page colours are a saved choice of the member, so set them the way a person would.
  await page.getByRole('button', { name: /^Page colours/ }).click();
  await page
    .getByRole('dialog', { name: 'Page colours' })
    .getByRole('radio', { name: mode === 'dark' ? 'Dark' : 'Light' })
    .check();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  return page;
}

test.afterAll(() => restoreOperator());

test('Support FAQ pictures', async ({ page, browser }) => {
  const only = (process.env.FAQ_ONLY ?? '').split(',').filter(Boolean);
  const wanted = FAQS.filter((f) => !only.length || only.includes(f.id)).flatMap((f) => (f.images ?? []).map((i) => i.file));
  const missing = wanted.filter((f) => !SHOTS[f]);
  expect(missing, 'pictures listed in supportFaq.ts without a recipe here').toEqual([]);

  const run = `faq${Date.now().toString(36)}`;
  await page.setViewportSize({ width: WIDTH, height: HEIGHT });
  const demo = await createDemo(page, run);
  // An interviewer for the phone pictures and a programmer for the permission grid.
  for (const [name, role] of [
    ['Karan Mehta', 'INTERVIEWER'],
    ['Neha Verma', 'PROGRAMMER'],
  ]) {
    const res = await page.request.post('/api/users', {
      data: { name, email: `${name.split(' ')[0]!.toLowerCase()}-${run}@northwind.example`, password: 'team-member-pass-123', role },
      headers,
    });
    expect(res.ok(), await res.text()).toBe(true);
  }

  mkdirSync(OUT, { recursive: true });
  const sizesFile = join(OUT, 'sizes.json');
  const sizes: Record<string, { w: number; h: number }> = (() => {
    try {
      return JSON.parse(readFileSync(sizesFile, 'utf8'));
    } catch {
      return {};
    }
  })();
  const failed: string[] = [];
  const converter = await (await browser.newContext()).newPage();

  const modes = (process.env.FAQ_MODES ?? 'light,dark').split(',') as Mode[];
  for (const mode of modes) {
    const p = await signedIn(browser, demo.email, mode);
    for (const file of wanted) {
      let shot: Awaited<ReturnType<typeof capture>>;
      try {
        await p.setViewportSize({ width: WIDTH, height: HEIGHT });
        const frame = await SHOTS[file]!(p, demo);
        try {
          shot = await capture(p, file, frame, mode);
        } finally {
          frame.after?.();
        }
      } catch (e) {
        failed.push(`${mode} ${file}: ${(e as Error).message.split('\n')[0]}`);
        await p.keyboard.press('Escape').catch(() => undefined);
        continue;
      }
      const webp = await toWebp(converter, shot.png);
      writeFileSync(join(OUT, `${file}${mode === 'dark' ? '-dark' : ''}.webp`), webp);
      if (mode === 'light') sizes[file] = { w: shot.width, h: shot.height };
      console.log(`[faq-images] ${mode} ${file} ${shot.width}x${shot.height} ${Math.round(webp.length / 1024)} KB`);
      await p.keyboard.press('Escape').catch(() => undefined);
    }
    await p.context().close();
  }
  const sorted = Object.fromEntries(Object.entries(sizes).sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync(sizesFile, `${JSON.stringify(sorted, null, 2)}\n`);
  expect(failed, 'pictures that could not be made').toEqual([]);
});
