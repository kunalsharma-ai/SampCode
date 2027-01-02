/**
 * Every word of the product showcase (Kunal 2027-01-02): the public page /why-sampcode, the in-app page /showcase
 * and the intro film read from here, so the wording stays in one place.
 *
 * Rules for this file (see docs/seo/README.md):
 * - only claims that are true of the product today. SampBidx is not built and eye tracking is experimental, so
 *   neither is mentioned. Integrations that need the customer's own account (AI, phone dialer, IP checks) say so.
 * - no invented numbers, customers, reviews or ratings. Counts below are counted from the code (security checks in
 *   packages/quality-core/src/security.ts, question types in packages/survey-schema).
 * - keywords are used where they read naturally; never a hidden list.
 */

export interface Usp {
  id: string;
  icon: ShowcaseIcon;
  title: string;
  text: string;
  points: string[];
}

/** Icon names resolved to lucide icons in components/showcase/icons.tsx (this file stays free of React). */
export type ShowcaseIcon =
  | 'sparkles'
  | 'shield'
  | 'layers'
  | 'globe'
  | 'phone'
  | 'chart'
  | 'flask'
  | 'users'
  | 'lock'
  | 'key'
  | 'file'
  | 'workflow'
  | 'eye'
  | 'server'
  | 'fingerprint'
  | 'receipt'
  | 'pen'
  | 'rocket'
  | 'gauge'
  | 'clock'
  | 'link'
  | 'tablet';

export const SHOWCASE = {
  brand: 'SampCode',
  by: 'Sampledge',
  tagline: 'Write. Run. Ship.',
  hero: {
    eyebrow: 'Survey software for market research teams',
    title: 'Program smarter. Field faster. Deliver without limits.',
    titleLines: ['Program smarter.', 'Field faster.', 'Deliver without limits.'],
    lead: 'SampCode is the online survey platform for market research agencies and insight teams. Write the questionnaire with a visual builder or AI, test it in the QA lab, protect every entry with security checks, field it online, by phone or face to face, and ship clean data, reports and invoices from the same place.',
    primary: 'Sign in to SampCode',
    film: 'Watch the 30-second film',
    chips: ['AI survey programming', 'QA lab', '11 entry security checks', 'Online, phone & CAPI', 'SPSS & Excel exports'],
  },
  ribbon: [
    'Survey programming',
    'AI questionnaire drafts',
    'QA lab',
    'Entry security checks',
    'Vendor management',
    'Multi-country launches',
    'CATI phone interviews',
    'Offline CAPI app',
    'Live fieldwork',
    'Crosstabs',
    'SPSS exports',
    'Invoicing',
  ],
  purpose: {
    title: 'What SampCode is for',
    who: [
      'Market research agencies',
      'Fieldwork and online sample companies',
      'In-house insight and customer experience teams',
      'Survey programmers and project managers',
      'Clients who follow fieldwork on a live status page',
    ],
    problems: [
      'Questionnaires scripted by hand and checked by clicking through',
      'Vendor links, redirects and offers kept in spreadsheets',
      'Fraudulent and duplicate completes found only after fieldwork',
      'Status updates sent to clients by email every day',
      'Data, tables and invoices produced in separate tools',
    ],
    lead: 'Research projects usually pass through four or five tools: one to script, one to test, one to manage panel vendors, one for tables and a spreadsheet for invoices. SampCode puts the whole survey lifecycle in one workspace, so a project moves from brief to billing without copying data between systems.',
    steps: [
      {
        icon: 'pen' as ShowcaseIcon,
        word: 'Write',
        title: 'Survey programming without the wait',
        text: 'Build visually, paste JSON, write XML in the programmer view, import a questionnaire or draft one with AI. Logic, piping, quotas and translations are part of the builder.',
      },
      {
        icon: 'flask' as ShowcaseIcon,
        word: 'Run',
        title: 'Tested, protected fieldwork',
        text: 'The QA lab checks every path and fills test data. Security checks guard the entry, then the survey runs online, in phone interviews or in the offline face-to-face app.',
      },
      {
        icon: 'rocket' as ShowcaseIcon,
        word: 'Ship',
        title: 'Clean data, reports and invoices',
        text: 'Watch completes by vendor and country live, review quality, then deliver crosstabs, reports, SPSS and Excel files and the invoice for the project.',
      },
    ],
  },
  usps: {
    title: 'Why SampCode is different',
    lead: 'Built by a sample and fieldwork company for the way research projects really run.',
    items: [
      {
        id: 'one-workspace',
        icon: 'layers',
        title: 'One workspace, brief to billing',
        text: 'Programming, QA, vendors, fieldwork, analysis, reports and invoicing share one survey record.',
        points: ['No copying data between tools', 'One status: Draft, Live, Hold, Closed, Invoicing', 'Operation log of every change'],
      },
      {
        id: 'ai-programming',
        icon: 'sparkles',
        title: 'AI-assisted survey programming',
        text: 'Draft a questionnaire from a brief, import JSON from any AI tool, or paste a Word questionnaire and let SampCode build it.',
        points: ['Visual builder, JSON and XML views', 'Question bank with favourites', 'AI runs on your own Claude account'],
      },
      {
        id: 'entry-security',
        icon: 'shield',
        title: 'Security checks at every entry',
        text: 'Eleven checks stop fraud before a respondent reaches question one, set once for the organization and fine-tuned per client, survey or vendor.',
        points: ['Duplicate, TOR and geolocation checks', 'Browser fingerprinting and captcha', 'Checks only run for live respondents'],
      },
      {
        id: 'sample-vendors',
        icon: 'link',
        title: 'Made for sample vendors',
        text: 'Add vendors per country with their offer (CPI, completes, LOI, IR), unique links and redirects, and put any vendor on hold without stopping the survey.',
        points: [
          'Live and test link per market',
          'Complete, terminate, quota-full and security redirects',
          'Vendor report and payouts from the offer',
        ],
      },
      {
        id: 'every-mode',
        icon: 'phone',
        title: 'Online, phone and face to face',
        text: 'Each survey launches online or as a phone study, with interviewer assignment, call recording through your dialer and an offline app for face-to-face interviews.',
        points: ['Multi-country launches', 'Interviewer mobile app', 'Same questionnaire, same data file'],
      },
      {
        id: 'quality-first',
        icon: 'flask',
        title: 'Quality before the first complete',
        text: 'A logic check and random test data show broken routing and empty quotas before launch; quality review flags speeders and straight-liners during fieldwork.',
        points: ['QA lab with test cases', 'Random data generator', 'Quality review queue'],
      },
      {
        id: 'delivery',
        icon: 'chart',
        title: 'Analysis and delivery built in',
        text: 'Frequencies, crosstabs and dashboards update while the survey is live; exports go out as SPSS .sav, Excel and CSV.',
        points: [
          'Overall, conversion, client and vendor reports',
          'Shareable live status for clients',
          'Invoice tab per survey (PDF and Excel)',
        ],
      },
      {
        id: 'enterprise-access',
        icon: 'users',
        title: 'Access control for real teams',
        text: 'Administrators, programmers, sales people, interviewers and outside viewers each see what their role allows, down to view, edit and delete per option.',
        points: ['Single sign-on and SCIM', 'Access periods that expire', 'Password check for sensitive changes'],
      },
    ] satisfies Usp[],
  },
  tour: {
    title: 'See the real product',
    lead: 'These are screens of SampCode itself, with demo data. Nothing here is a mock-up.',
    screens: [
      {
        id: 'dashboard',
        label: 'Dashboard',
        title: 'Every survey at a glance',
        text: 'Live, held, draft and closed surveys, completes today and the next step for each project, on one customizable dashboard.',
        alt: 'SampCode survey dashboard showing live surveys, completes and fieldwork progress',
      },
      {
        id: 'build',
        label: 'Build',
        title: 'A survey builder that programmers and researchers share',
        text: 'Questions, pages, logic and validation side by side, with a live preview. Switch to JSON or XML whenever code is quicker.',
        alt: 'SampCode survey builder with question outline, question editor and logic panel',
      },
      {
        id: 'qa',
        label: 'QA lab',
        title: 'Test every path before launch',
        text: 'The logic check lists unreachable questions and broken conditions; random data shows how quotas and routing behave.',
        alt: 'SampCode QA lab with logic check results and survey test tools',
      },
      {
        id: 'security',
        label: 'Security checks',
        title: 'Fraud stopped at the door',
        text: 'Turn each entry check on for the whole survey, then override it for one vendor. Setup needs are shown before a check can be used.',
        alt: 'SampCode survey security checks tab with entry checks and vendor overrides',
      },
      {
        id: 'vendors',
        label: 'Vendors',
        title: 'Vendors, offers and redirects',
        text: 'Each vendor card shows its live status against the offer, with links per market and one-click hold.',
        alt: 'SampCode vendor cards with offer, completes and live links per country',
      },
      {
        id: 'analysis',
        label: 'Analysis',
        title: 'Results while fieldwork runs',
        text: 'Frequencies, crosstabs and charts from the live data, ready to export to SPSS or Excel.',
        alt: 'SampCode analysis view with frequency charts for a live survey',
      },
      {
        id: 'reports',
        label: 'Reports',
        title: 'Reports for operations and finance',
        text: 'Overall, conversion, client, vendor and click reports with filters, columns and Excel or CSV download.',
        alt: 'SampCode reports page with conversion and vendor reports',
      },
    ],
  },
  easier: {
    title: 'How SampCode makes the work easier',
    lead: 'The same project, with and without one connected workspace.',
    rows: [
      {
        task: 'Programming a questionnaire',
        before: 'Scripted by hand, reviewed in email threads',
        after: 'Visual builder, AI draft and JSON import in one editor',
      },
      {
        task: 'Testing before launch',
        before: 'Click-through tests and guesswork',
        after: 'Logic check, test cases and random data in the QA lab',
      },
      {
        task: 'Adding sample vendors',
        before: 'Links and redirects kept in spreadsheets',
        after: 'Vendor cards with offers, links per market and redirects',
      },
      {
        task: 'Stopping fraud',
        before: 'Cleaning bad completes after fieldwork',
        after: 'Eleven checks refuse bad entries before question one',
      },
      { task: 'Keeping clients informed', before: 'Daily status emails', after: 'A live status page the client opens any time' },
      {
        task: 'Closing the project',
        before: 'Exports, tables and invoices from separate tools',
        after: 'SPSS, Excel, reports and invoice from the same survey',
      },
    ],
  },
  security: {
    title: 'Security designed in, not added on',
    lead: 'SampCode protects three things: who enters your surveys, who enters your workspace, and the data you keep.',
    groups: [
      {
        icon: 'fingerprint' as ShowcaseIcon,
        title: 'Respondent entry',
        plain: 'Before anyone answers question one, SampCode checks that they are real, new and where they say they are.',
        items: [
          'Gate survey and prescreening',
          'URL protection against link tampering',
          'Duplicate detection and cookie validation',
          'Browser fingerprinting and captcha',
          'Geolocation, timezone and browser language checks',
          'TOR detection (with your IPinfo account)',
        ],
      },
      {
        icon: 'key' as ShowcaseIcon,
        title: 'Workspace access',
        plain: 'Each person sees only the surveys and options their role allows, and sensitive changes ask for their password.',
        items: [
          'Roles with view, edit and delete per option',
          'Single sign-on and SCIM user provisioning',
          'Account lock after repeated wrong passwords',
          'Own password needed to change roles or restore data',
          'Viewer and interviewer access that expires',
          'Operation log of who changed what',
        ],
      },
      {
        icon: 'server' as ShowcaseIcon,
        title: 'Data and platform',
        plain: 'Passwords and keys are stored encrypted, every page is served over HTTPS, and published work is protected from slips.',
        items: [
          'API keys and passwords encrypted at rest (AES-256-GCM)',
          'No third-party keys in server files: all set in the app',
          'Strict content security policy on every page',
          'HTTPS with HSTS, no framing, secure session cookies',
          'Published surveys locked against accidental edits',
          'Archive and restore instead of silent deletes',
        ],
      },
    ],
  },
  how: {
    title: 'Write it, run it, ship it',
    lead: 'Survey programming the way programmers like it: a few lines of survey code become a working question that respondents answer on any device. Use the visual builder, or write the code yourself.',
  },
  pricing: {
    title: 'Plans for every research team',
    lead: 'The plans below come straight from SampCode’s plan catalogue, so what you see is what the product offers today.',
  },
  modes: {
    title: 'Every fieldwork mode, one data file',
    lead: 'One questionnaire runs online, on the phone and face to face, and all answers land in the same data file.',
    items: [
      {
        icon: 'globe' as ShowcaseIcon,
        title: 'Online',
        text: 'Permanent survey links, vendor links with respondent IDs, welcome and thank-you pages in your design.',
      },
      {
        icon: 'phone' as ShowcaseIcon,
        title: 'Phone (CATI)',
        text: 'Launch as a phone study, assign interviewers and record calls through your Twilio dialer.',
      },
      {
        icon: 'tablet' as ShowcaseIcon,
        title: 'Face to face (CAPI)',
        text: 'An offline interviewing app that syncs when the tablet is back online.',
      },
      {
        icon: 'link' as ShowcaseIcon,
        title: 'Multi-country',
        text: 'One survey in several countries, with a target, vendors and end links per country.',
      },
    ],
  },
  roles: {
    title: 'Made for every person on the project',
    items: [
      { title: 'Research and project managers', text: 'Status, quotas, vendors and reports for every survey in one place.' },
      { title: 'Survey programmers', text: 'Builder, JSON and XML views, logic tools and a QA lab that catches mistakes.' },
      { title: 'Sales and finance', text: 'Client companies, sales person and project manager on reports, invoices per survey.' },
      { title: 'Clients and partners', text: 'A live survey status page without access to anything else.' },
    ],
  },
  film: {
    title: 'SampCode in 30 seconds',
    lead: 'A short animated film: from the first question to the final report.',
  },
  faq: {
    title: 'Questions people ask about SampCode',
    items: [
      {
        q: 'What is SampCode?',
        a: 'SampCode is an online survey platform by Sampledge for market research agencies and insight teams. It covers survey programming, testing, fieldwork with sample vendors, quality control, analysis, reporting and invoicing in one workspace.',
      },
      {
        q: 'Who is SampCode for?',
        a: 'Research agencies, fieldwork and sample companies, and in-house insight teams that program surveys, work with panel vendors and deliver data to clients.',
      },
      {
        q: 'How does SampCode stop survey fraud?',
        a: 'Eleven entry security checks run before a respondent sees the first question: gate survey, prescreening, URL protection, geolocation, browser fingerprinting, captcha, duplicate detection, browser language, timezone, TOR detection and cookie validation. They are set for the organization and can be changed per client, survey or vendor.',
      },
      {
        q: 'Can I run phone and face-to-face interviews?',
        a: 'Yes. A survey can be launched online or as a phone study with assigned interviewers and call recording through your own Twilio dialer, and the offline interviewing app handles face-to-face fieldwork.',
      },
      {
        q: 'Does SampCode use AI?',
        a: 'Yes, for drafting and importing questionnaires and for research assistance. AI features run on your organization’s own Claude account, set up in Settings > Integrations, and can be switched off.',
      },
      {
        q: 'Which export formats are supported?',
        a: 'SPSS .sav, Excel and CSV for data, Excel and CSV for reports, and PDF or Excel for invoices.',
      },
      {
        q: 'How do I start?',
        a: 'Sign in with your SampCode account, or ask your administrator to invite you. New organizations can be created from the sign-in page where the installation allows it.',
      },
    ],
  },
  cta: {
    title: 'Ready to write, run and ship your next survey?',
    lead: 'Sign in to your workspace, or talk to the Sampledge team about a plan for your organization.',
    primary: 'Sign in to SampCode',
    contact: 'Talk to Sampledge',
    contactUrl: 'mailto:support@sampledge.com?subject=SampCode%20plans',
  },
} as const;

/**
 * Numbers shown with counting animation. Each one is counted from the code, not estimated:
 * security checks = SECURITY_CHECKS without the two experimental camera checks (quality-core/security.ts);
 * question types = survey-schema question kinds without eye tracking and the info block; report types = the five
 * tabs of Reports; export formats = SPSS .sav, Excel, CSV; fieldwork modes = online, phone, face to face.
 */
export const COUNTERS = [
  { value: 11, suffix: '', label: 'Entry security checks' },
  { value: 15, suffix: '+', label: 'Question types' },
  { value: 3, suffix: '', label: 'Fieldwork modes' },
  { value: 5, suffix: '', label: 'Report types' },
  { value: 3, suffix: '', label: 'Data export formats' },
] as const;

/** Search wording for the public page (docs/seo/keywords.md has the full clusters). */
export const SEO_DEFAULTS = {
  siteName: 'SampCode by Sampledge',
  title: 'SampCode: Survey Software for Market Research | Sampledge',
  description:
    'SampCode is the survey platform for market research teams: AI survey programming, QA lab, 11 entry security checks, online, phone and CAPI fieldwork, vendor management, analysis and SPSS exports.',
  keywords: [
    'survey software',
    'market research survey platform',
    'survey programming software',
    'online survey tool for research agencies',
    'AI survey builder',
    'CATI software',
    'CAPI offline survey app',
    'survey fraud detection',
    'panel vendor management',
    'survey quality control',
    'SPSS export survey tool',
    'fieldwork management software',
  ],
  loginTitle: 'Sign in to SampCode | Survey software by Sampledge',
  loginDescription: 'Sign in to your SampCode workspace to program, test, field and analyse market research surveys.',
  ogImage: '/showcase/og-sampcode.png',
} as const;
