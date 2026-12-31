/**
 * Support Assistance FAQ (Kunal 2026-12-30, ADR 0079): setup guidance for every area of SampCode, searchable.
 *
 * Two sources, searched together:
 *   1. FAQS below: the questions people ask most, each with numbered steps and a link to the right page.
 *   2. Every "i" help card of lib/help.ts (pages, survey tabs, sections, question types), so each option of
 *      the app has its own guide without writing it twice. Super admin cards are shown to the super admin only.
 *
 * Edit the wording here; the page (app/support/page.tsx) only displays it.
 */
import { HELP, type HelpKey } from './help';

export interface FaqArea {
  key: string;
  label: string;
}

export const FAQ_AREAS: FaqArea[] = [
  { key: 'start', label: 'Getting started' },
  { key: 'build', label: 'Surveys & questions' },
  { key: 'logic', label: 'Logic & testing' },
  { key: 'launch', label: 'Launch & survey links' },
  { key: 'vendors', label: 'Companies, vendors & redirects' },
  { key: 'security', label: 'Security checks & quality' },
  { key: 'phone', label: 'Phone & fieldwork' },
  { key: 'data', label: 'Data, reports & invoices' },
  { key: 'team', label: 'Users & permissions' },
  { key: 'settings', label: 'Email, integrations & settings' },
  { key: 'account', label: 'My account & sign-in' },
  { key: 'trouble', label: 'Troubleshooting' },
  { key: 'guide', label: 'Guide to every screen' },
];

export interface FaqItem {
  id: string;
  area: string;
  question: string;
  answer: string;
  steps: string[];
  /** Where to do it. */
  link?: { href: string; label: string };
  tip?: string;
  /** Extra words people search with. */
  keywords?: string;
  /** Only shown to the super admin. */
  superAdminOnly?: boolean;
}

export const FAQS: FaqItem[] = [
  // ---------------------------------------------------------------- getting started
  {
    id: 'first-survey',
    area: 'start',
    question: 'How do I create my first survey?',
    answer: 'Every survey starts as a draft. Respondents only see it after you publish it.',
    steps: [
      'Press + New survey in the top bar (or on All surveys).',
      'Enter the survey title and description, pick the client from your Companies list, and start blank, from a template or from a SampCode file.',
      'Add pages and questions in the Build tab. Your draft saves automatically.',
      'Check it in QA lab, then press Publish.',
    ],
    link: { href: '/surveys', label: 'Open All surveys' },
    keywords: 'new survey create start project template',
  },
  {
    id: 'setup-order',
    area: 'start',
    question: 'What should an administrator set up first?',
    answer: 'A few one-time settings make every later survey faster.',
    steps: [
      'Users & permissions: invite your team and give each person a role.',
      'Companies: add your clients and your sample vendors (with their redirect links).',
      'Settings > Email (SMTP): choose the mail server for notification emails and send a test email.',
      'Settings > Security checks: choose the default entry checks for every survey.',
      'Settings > Application view settings: pick the look of the workspace.',
    ],
    link: { href: '/settings', label: 'Open Settings' },
    keywords: 'onboarding setup admin configure first steps',
  },
  {
    id: 'roles',
    area: 'start',
    question: 'What can each role do?',
    answer: 'Roles decide what a member can do; administrators can narrow it further per option.',
    steps: [
      'Administrator: everything, including users, settings and billing.',
      'Programmer: builds, tests and launches surveys (an administrator can switch options off).',
      'Viewer: an outside person (for example a client) who only sees the live status of the surveys picked for them, optionally for a limited period.',
      'Interviewer: only the phone or face-to-face interviewing screens, optionally for a limited period.',
    ],
    link: { href: '/settings/users', label: 'Open Users & permissions' },
    keywords: 'admin programmer viewer interviewer access role',
  },
  // ---------------------------------------------------------------- build
  {
    id: 'add-question',
    area: 'build',
    question: 'How do I add or change a question?',
    answer: 'Questions are added in the Build tab of the survey.',
    steps: [
      'Open the survey and go to Build.',
      'Press New question, pick a question type (hover a card to see a live demo) and choose where it goes.',
      'Type the question text and the answer options. Use the (i) next to each setting for help.',
      'Use New page to add a page; drag or use the outline to reorder.',
    ],
    tip: 'Question IDs never renumber on their own; the small position number shows the order.',
    keywords: 'question type answer options build page outline',
  },
  {
    id: 'question-bank',
    area: 'build',
    question: 'How do I reuse questions across surveys?',
    answer: 'Save questions or pages to the Question bank, then insert them into any survey.',
    steps: [
      'In Build, use "Save to question bank" on a question or page.',
      'Star the ones you use most so they show first.',
      'In another survey, use "+ from bank" in the outline to insert them.',
    ],
    link: { href: '/library', label: 'Open Question bank' },
    keywords: 'library reuse template bank star',
  },
  {
    id: 'copy-survey',
    area: 'build',
    question: 'How do I copy a survey?',
    answer: 'Copy makes a new draft with the same questions and design. Sample, vendors and launch type are not copied.',
    steps: [
      'Find the survey on All surveys.',
      'Press the copy button on its row (or Copy in the survey top bar).',
      'Give the copy a name and open it.',
    ],
    link: { href: '/surveys', label: 'Open All surveys' },
    keywords: 'duplicate clone copy',
  },
  {
    id: 'design',
    area: 'build',
    question: 'How do I change how the survey looks to respondents?',
    answer: 'The Design tab styles what respondents see: theme, colours, logo, background picture and font.',
    steps: [
      'Open the survey and go to Design.',
      'Pick a theme from the Library and press Apply, or change colours and fonts under Customize.',
      'Add your logo or a background picture, then check phone and desktop under Devices.',
    ],
    tip: 'Settings > Application view settings changes the SampCode workspace, not the survey.',
    keywords: 'theme colour logo font background style branding',
  },
  {
    id: 'welcome-end',
    area: 'build',
    question: 'How do I add a welcome page, footer or end page?',
    answer: 'They are part of the survey settings in Build.',
    steps: [
      'Open Build and expand the survey settings at the top.',
      'Switch on the welcome page and write the instructions shown before the Start button.',
      'Add a footer (plain text or safe HTML with links).',
      'Edit the end pages respondents see after they complete or are screened out.',
    ],
    keywords: 'welcome intro start footer thank you end page',
  },
  {
    id: 'languages',
    area: 'build',
    question: 'How do I translate a survey?',
    answer: 'The Languages tab holds every translation, question by question.',
    steps: [
      'Open the survey and go to Languages, then add the languages you need.',
      'Translate per question, per language or all at once (automatic translation needs Google Translate in Settings > Integrations).',
      'Check each language in the Survey view on the right.',
    ],
    keywords: 'translation language multilingual google translate',
  },
  // ---------------------------------------------------------------- logic
  {
    id: 'skip-logic',
    area: 'logic',
    question: 'How do I add skip logic or show a question only to some people?',
    answer: 'Each question has a Logic & validation panel.',
    steps: [
      'In Build, open the question and its Logic & validation panel.',
      'Use skip logic to choose where an answer leads, or a display condition to show the question only when a rule is true.',
      'Use "Terminate if selected" to screen people out on an answer.',
      'Run the Logic check at the top of QA lab to find broken rules.',
    ],
    keywords: 'skip logic branching display condition terminate screen out piping',
  },
  {
    id: 'quotas',
    area: 'logic',
    question: 'How do I set quotas?',
    answer: 'Quotas stop new completes once a group is full.',
    steps: [
      'Open the survey and go to Quotas & data.',
      'Add a quota: pick the question and answers that define the group and the target count.',
      'Publish. Respondents over a full quota get the quota-full end link.',
    ],
    keywords: 'quota target limit full cell',
  },
  {
    id: 'test-survey',
    area: 'logic',
    question: 'How do I test a survey before launch?',
    answer: 'Use the test link and QA lab; test answers are never counted in data or reports.',
    steps: [
      'Open QA lab and run the Logic check.',
      'Run simulated respondents to see every path through the survey.',
      'Open the test link and answer as a respondent on phone and desktop.',
      'Fill test data with RDG (random data) after the first publish if you need sample data.',
    ],
    keywords: 'test link qa lab preview random data rdg simulate',
  },
  // ---------------------------------------------------------------- launch
  {
    id: 'publish',
    area: 'launch',
    question: 'How do I launch (publish) a survey?',
    answer: 'Publishing makes the survey live. Every survey needs at least one country and is launched online or by phone.',
    steps: [
      'Press Publish in the survey top bar.',
      'The first time, choose Online or Phone and pick the countries.',
      'After publishing, Share & manage and Vendors & redirects appear for links and sample.',
      'To change questions later, press Edit questions and publish again; earlier versions are kept.',
    ],
    keywords: 'publish launch go live country online phone',
  },
  {
    id: 'status',
    area: 'launch',
    question: 'How do I pause, close or reopen a survey?',
    answer: 'Use the status menu in the survey top bar: Draft, Live, Hold, Closed and Invoicing.',
    steps: [
      'Open the survey and choose the new status in the top bar.',
      'Hold stops new respondents; people already inside can finish.',
      'Closed ends fieldwork. Invoicing comes after Closed when you bill the client.',
    ],
    keywords: 'hold pause close stop live status reopen',
  },
  {
    id: 'links',
    area: 'launch',
    question: 'Where is my survey link, and how do respondent IDs work?',
    answer: 'Every survey has a permanent link that never changes when you edit or publish again.',
    steps: [
      'Open the survey and go to Share & manage, or use the copy button on All surveys.',
      'Add uid= with the respondent ID to the link (for example ?uid=12345). A used ID is refused.',
      'Use the test link for testing; it matches the live link with a test key.',
      'Switch the link on or off, set a password, a schedule or a response limit in Share & manage.',
    ],
    keywords: 'link url uid respondent id test link password schedule',
  },
  {
    id: 'multi-country',
    area: 'launch',
    question: 'How do I run one survey in several countries?',
    answer: 'A survey can use one common link or a link per country, with vendors and end links per country.',
    steps: [
      'Add the countries when you publish (or in the survey countries panel).',
      'Choose a common link or per-country links.',
      'Add vendors for each country in Vendors & redirects.',
    ],
    keywords: 'country countries multi-country international',
  },
  // ---------------------------------------------------------------- vendors
  {
    id: 'add-company',
    area: 'vendors',
    question: 'How do I add a client or a sample vendor?',
    answer: 'Clients and vendors are kept once in Companies and picked from there in every survey.',
    steps: [
      'Open Companies and press + Add company.',
      'Tick Client, Vendor or both and fill in the details.',
      'For a vendor, enter its vendor ID and the redirect end link for each outcome (complete, terminate, quota full, security).',
      'Save. Only vendors with complete details can be added to surveys.',
    ],
    link: { href: '/companies', label: 'Open Companies' },
    keywords: 'company client vendor panel supplier add',
  },
  {
    id: 'vendor-links',
    area: 'vendors',
    question: 'How do I give a vendor its survey link?',
    answer: "Each vendor on a survey gets its own unique link and redirects respondents back to the vendor's end links.",
    steps: [
      'Publish the survey, then open Vendors & redirects.',
      'Add the vendor from your Companies list.',
      'Copy the unique link shown after adding. The [%RID%] placeholder is replaced by the vendor with its panel ID.',
      'Set the vendor to Hold or Closed to stop new sample; people already inside can finish.',
    ],
    keywords: 'vendor link redirect rid uid panel id hold sample',
  },
  {
    id: 'redirects',
    area: 'vendors',
    question: 'How do redirects (complete, terminate, quota full) work?',
    answer: 'At the end of the survey, respondents are sent to the end link of their outcome.',
    steps: [
      'End links come from the vendor on the survey, then the vendor company, then the survey and organization defaults.',
      'Check them in Vendors & redirects before launch with the test link.',
      'Without any end link, respondents see the SampCode end page and are sent to www.sampledge.com after 5 seconds.',
    ],
    keywords: 'redirect end link complete terminate quota full overquota security',
  },
  // ---------------------------------------------------------------- security
  {
    id: 'security-checks',
    area: 'security',
    question: 'How do I block bots, duplicates and fraud?',
    answer: 'Security checks run when a respondent enters a live survey.',
    steps: [
      'Open Settings > Security checks and switch on the checks you want for every survey (captcha, duplicates, TOR, geolocation and more).',
      'Override them for a vendor company on Companies, for one survey, or for one vendor on a survey.',
      'Checks that need IPinfo (TOR, location) work once IPinfo is set up in Settings > Integrations.',
    ],
    link: { href: '/settings/security', label: 'Open Security checks' },
    keywords: 'fraud bot captcha duplicate tor vpn geolocation fingerprint security',
  },
  {
    id: 'quality',
    area: 'security',
    question: 'How do I review and reject bad interviews?',
    answer: 'Quality & fieldwork lists flagged interviews (speeders, straight-liners, gibberish).',
    steps: [
      'Open the survey and go to Quality & fieldwork.',
      'Open a flagged interview, check the evidence and approve or reject it.',
      'Rejected completes are left out of reports and invoices.',
    ],
    keywords: 'quality reject approve speeder straightliner review',
  },
  // ---------------------------------------------------------------- phone
  {
    id: 'phone-survey',
    area: 'phone',
    question: 'How do I run a phone (CATI) survey?',
    answer: 'Launch the survey as a phone survey and assign interviewers.',
    steps: [
      'Press Publish and choose Phone.',
      'Tick the interviewers in the launch pop-up (or add new ones).',
      'Load the numbers to call in the Interviewers tab.',
      'Interviewers open Calls, press Next case and record the outcome. Calls can be recorded through the Twilio dialer.',
    ],
    keywords: 'phone cati interviewer call dialer twilio recording',
  },
  {
    id: 'interviewer-access',
    area: 'phone',
    question: 'How do I give an interviewer temporary access?',
    answer: 'Viewers and interviewers can have an access period that ends on its own.',
    steps: [
      'Open Users & permissions and add the person as Interviewer.',
      'Set "Access from" and "until" (or No end date).',
      'After the end date the person can no longer sign in.',
    ],
    link: { href: '/settings/users', label: 'Open Users & permissions' },
    keywords: 'interviewer temporary access period expire',
  },
  // ---------------------------------------------------------------- data
  {
    id: 'export',
    area: 'data',
    question: 'How do I download the data?',
    answer: 'Downloads are in Quotas & data of each survey.',
    steps: [
      'Open the survey and go to Quotas & data.',
      'Choose Excel, CSV or SPSS (.sav) and who to include.',
      'Start the download; large files are prepared in the background.',
    ],
    tip: 'Test responses are never included.',
    keywords: 'export download excel csv spss sav data',
  },
  {
    id: 'analysis',
    area: 'data',
    question: 'How do I see results and crosstabs?',
    answer: 'The Analysis tab shows frequencies, crosstabs, weighting and dashboards.',
    steps: [
      'Open the survey and go to Analysis.',
      'Pick questions for frequencies or a crosstab.',
      'Save the view as a report to reuse it.',
    ],
    keywords: 'analysis crosstab frequency chart weighting results',
  },
  {
    id: 'reports',
    area: 'data',
    question: 'How do I get a report across all surveys?',
    answer: 'Reports combine every survey you can see: overall, conversion, client, vendor and clicks reports.',
    steps: [
      'Open Reports in the left menu and pick a report.',
      'Choose the dates, filters and columns.',
      'Press Run report and download as Excel or CSV.',
    ],
    link: { href: '/reports', label: 'Open Reports' },
    keywords: 'report conversion vendor client clicks revenue profit',
  },
  {
    id: 'invoice',
    area: 'data',
    question: 'How do I invoice a client for a survey?',
    answer: 'The Invoice tab appears once a survey is Closed.',
    steps: [
      'Close the survey, then open its Invoice tab.',
      'Check the completes, rate and vendor payouts and save the invoice.',
      'Download it as PDF or Excel and set the survey to Invoicing.',
    ],
    keywords: 'invoice billing pdf payout revenue',
  },
  // ---------------------------------------------------------------- team
  {
    id: 'invite',
    area: 'team',
    question: 'How do I add a team member?',
    answer: 'Administrators add members in Users & permissions.',
    steps: [
      'Open Users & permissions and press Add member.',
      'Enter the name, email and role, and choose all projects or only assigned ones.',
      'Share the sign-in details. Members can change their password in My account.',
    ],
    link: { href: '/settings/users', label: 'Open Users & permissions' },
    keywords: 'invite add user member team',
  },
  {
    id: 'permissions',
    area: 'team',
    question: 'How do I limit what someone can see or change?',
    answer: 'Each option (surveys, vendors, reports and more) has Access, Edit and Delete switches per member.',
    steps: [
      'Open Users & permissions and choose the member.',
      'Switch options off, or allow only Access (read) or Edit.',
      'Use Full access to give everything back in one click.',
    ],
    tip: 'Changing a role asks for your own password to confirm. Support Assistance is always open to every team member.',
    link: { href: '/settings/users', label: 'Open Users & permissions' },
    keywords: 'permission access edit delete grid restrict role change',
  },
  // ---------------------------------------------------------------- settings
  {
    id: 'smtp',
    area: 'settings',
    question: 'How do I set up email (SMTP), for example Zoho Mail?',
    answer: "Notification emails go through SampCode's shared server or your own SMTP server.",
    steps: [
      'Open Settings > Email (SMTP).',
      'Choose "Our own SMTP server" and enter the server (Zoho: smtppro.zoho.in), port 465 with SSL/TLS, user name and password. With two-factor sign-in use an app password.',
      'Save, then press Send test email.',
      'Switch on the events that should send email and edit the text.',
    ],
    link: { href: '/settings/email', label: 'Open Email (SMTP)' },
    keywords: 'email smtp zoho gmail notification mail server',
  },
  {
    id: 'api-keys-integrations',
    area: 'settings',
    question: 'Where do I enter API keys (AI, IPinfo, Twilio, Stripe, S3)?',
    answer: 'Every key is entered in the app and stored encrypted in the database, never in server files.',
    steps: [
      'Open Settings > Integrations (administrators of the organization that runs SampCode).',
      'Open the service, paste its key and press Test connection.',
      'Save. The feature that needs it switches on.',
    ],
    link: { href: '/settings/integrations', label: 'Open Integrations' },
    keywords: 'api key integration claude ai ipinfo twilio stripe s3 deepgram sendgrid',
  },
  {
    id: 'automation',
    area: 'settings',
    question: 'How do I automate routine work (alerts, pausing a survey)?',
    answer: 'Automation rules act when something happens, or ask you first.',
    steps: [
      'Open Automation and press New rule (or start from a recipe).',
      'Choose the trigger, conditions and action.',
      'Decide whether it runs on its own or waits for approval.',
    ],
    link: { href: '/automation', label: 'Open Automation' },
    keywords: 'automation rule trigger alert workflow',
  },
  // ---------------------------------------------------------------- account
  {
    id: 'password',
    area: 'account',
    question: 'How do I change my password or sign out everywhere?',
    answer: 'Both are on My account.',
    steps: ['Open the profile menu at the top right and choose My account.', 'Change your password, or press Sign out everywhere.'],
    link: { href: '/account', label: 'Open My account' },
    tip: 'Forgot your password? Use "Forgot password" on the sign-in page.',
    keywords: 'password forgot reset sign out logout security',
  },
  {
    id: 'plan',
    area: 'account',
    question: 'Where do I see my plan and subscription?',
    answer: "My account shows your plan, its limits, this month's use and the subscription status.",
    steps: ['Open My account from the profile menu.', 'Administrators change the plan in Settings.'],
    link: { href: '/account', label: 'Open My account' },
    keywords: 'plan subscription billing limit seats',
  },
  {
    id: 'appearance',
    area: 'account',
    question: 'How do I switch to dark mode or hide the menu?',
    answer: 'Use the light/dark button in the top bar, or Settings > Application view settings for more.',
    steps: [
      'Press the colour mode button in the top bar (Light, Dark or As per system).',
      'Hide the left menu with the menu button or Ctrl+\\ (⌘\\ on a Mac) for full page width.',
    ],
    link: { href: '/settings/appearance', label: 'Open Application view settings' },
    keywords: 'dark mode light theme menu hide sidebar',
  },
  // ---------------------------------------------------------------- troubleshooting
  {
    id: 'not-available',
    area: 'trouble',
    question: 'Respondents see "This survey is not available". Why?',
    answer: 'The link turns people away when the survey is not live for them.',
    steps: [
      'Check the survey is published and its status is Live (not Draft, Hold or Closed).',
      'Check the link is switched on in Share & manage, and the schedule and response limit allow entry.',
      'For vendor links, check the vendor is Active on the survey.',
      'Check security checks did not turn the respondent away (see the survey data for the reason).',
    ],
    keywords: 'not available error link closed blocked respondent',
  },
  {
    id: 'emails-not-sent',
    area: 'trouble',
    question: 'Emails are not arriving. What should I check?',
    answer: 'The delivery log tells you what happened to each email.',
    steps: [
      'Open Settings > Email (SMTP) and look at the status at the top.',
      'Press Send test email. A password error usually means an app password is needed.',
      'Check the delivery log at the bottom for failed emails and resend them.',
    ],
    link: { href: '/settings/email', label: 'Open Email (SMTP)' },
    keywords: 'email not sent smtp error delivery',
  },
  {
    id: 'old-screen',
    area: 'trouble',
    question: 'A screen looks different from this guide. What now?',
    answer: 'Your installation may run an older SampCode version.',
    steps: [
      'Refresh the page (Ctrl+F5).',
      'Ask your administrator when SampCode was last updated.',
      'Still stuck? Chat with support or raise a ticket.',
    ],
    keywords: 'old version different screen missing button update deploy',
  },
  {
    id: 'contact-support',
    area: 'trouble',
    question: 'How do I reach the SampCode support team?',
    answer: 'Chat with us for quick questions, or raise a ticket for anything that needs investigation.',
    steps: [
      'Chat with support: write your question; replies appear in the chat and in the bell.',
      'Raise a ticket: add a subject, full details, screenshots or files, your email, phone and priority.',
      'The team will connect with you within 24 to 48 hours with a resolution. Track your tickets under My tickets.',
      'You get emails from support@sampledge.com: a confirmation with your ticket number, every status change, and replies to your support chat. Reply to those emails to add details.',
    ],
    keywords: 'contact support help ticket chat email phone',
  },
];

// ---- Guides from the "i" help cards ---------------------------------------------------------------

const GUIDE_PREFIX: Array<[string, string]> = [
  ['page.', 'Page'],
  ['tab.', 'Survey tab'],
  ['section.', 'Section'],
  ['qtype.', 'Question type'],
  ['sa.', 'Super admin'],
];

/** Every help card as a guide entry: "How do I use <title>?" with its steps. */
export function guideItems(includeSuperAdmin: boolean): FaqItem[] {
  return (Object.keys(HELP) as HelpKey[])
    .filter((k) => includeSuperAdmin || !k.startsWith('sa.'))
    .map((k) => {
      const h = HELP[k];
      const kind = GUIDE_PREFIX.find(([p]) => k.startsWith(p))?.[1] ?? 'Guide';
      return {
        id: `guide-${k}`,
        area: 'guide',
        question: `${kind}: ${h.title}`,
        answer: h.what,
        steps: [...h.how, h.where],
        tip: h.tip,
        superAdminOnly: k.startsWith('sa.'),
      };
    });
}

/** All entries a member can see. */
export function allFaqs(superAdmin: boolean): FaqItem[] {
  return [...FAQS.filter((f) => superAdmin || !f.superAdminOnly), ...guideItems(superAdmin)];
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9 ]+/g, ' ');

/**
 * Search: every word of the query must appear somewhere in the entry (question, answer, steps, tip or
 * keywords). Matches in the question count most, so the best answers come first.
 */
export function searchFaqs(items: FaqItem[], query: string): FaqItem[] {
  const words = norm(query)
    .split(/\s+/)
    .filter((w) => w.length > 1);
  if (!words.length) return items;
  const scored: Array<{ item: FaqItem; score: number; order: number }> = [];
  items.forEach((item, order) => {
    const q = norm(item.question);
    const body = norm(
      [item.answer, ...item.steps, item.tip ?? '', item.keywords ?? '', FAQ_AREAS.find((a) => a.key === item.area)?.label ?? ''].join(' '),
    );
    let score = 0;
    for (const w of words) {
      if (q.includes(w)) score += 3;
      else if (body.includes(w)) score += 1;
      else return;
    }
    // Hand-written answers before screen guides when equally good.
    if (item.area !== 'guide') score += 0.5;
    scored.push({ item, score, order });
  });
  return scored.sort((a, b) => b.score - a.score || a.order - b.order).map((s) => s.item);
}
