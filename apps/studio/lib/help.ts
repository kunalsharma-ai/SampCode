/**
 * Every "i" help card in the SampCode CRM, in one place so anyone can edit the wording without
 * touching a page. Each entry answers three questions in plain language:
 *
 *   what  - what the feature is for (one or two sentences)
 *   how   - how to use it (one step per string; one string is shown as a sentence)
 *   where - where in the product and when in a project to use it
 *   tip   - optional extra advice
 *
 * Keys: `page.*` page headers, `tab.*` survey tabs, `section.*` panels and headings, `qtype.*`
 * question types (same keys as the survey schema), `sa.*` super admin. Use a key with
 * `<InfoTip k="section.quotas" />` (components/neon/InfoTip.tsx). TypeScript rejects unknown keys.
 */
export interface HelpEntry {
  title: string;
  what: string;
  how: string[];
  where: string;
  tip?: string;
}

const entries = {
  // ---------------------------------------------------------------- pages
  'page.dashboard': {
    title: 'Dashboard',
    what: 'Your home screen: live numbers for all your surveys, the latest activity and shortcuts to the work you do most.',
    how: [
      'Read the cards at the top for completes, response rate and quality across all surveys.',
      'Click a recent survey to open it, or use the shortcuts to create, program, test and launch.',
      'Use the search at the top to jump to any survey or page.',
    ],
    where: 'Start every working session here to see what changed and what needs attention.',
  },
  'page.surveys': {
    title: 'All surveys',
    what: 'Every survey in one list, by client, with its permanent link. Links never change when you edit or publish again.',
    how: [
      'Search by name, survey ID or URL ending, or pick a status tab (Draft, Live, Hold, Closed).',
      'Archive a Draft or Closed survey with the box icon on its row (you confirm first); archived surveys are under Settings > Archived surveys.',
      'Filter by client and change the sort order with the two menus; Customize adds extra columns.',
      'Press + New survey to start a blank survey, or copy one from its row.',
    ],
    where: 'Come here to find any survey, copy its link or change its status without opening it.',
  },
  'page.companies': {
    title: 'Companies',
    what: 'One list of your clients (with contact details) and sample vendors (with their redirect end links); a company can be both.',
    how: [
      'Press + Add company and tick Client, Vendor or both. The Type column shows the tags; All, Clients and Vendors filter the list.',
      'For a vendor, fill in its vendor ID and the redirect end link for each outcome (complete, terminate, quota full…).',
      "When you create a survey, choose its client from this list; in the survey's Vendors & redirects tab, add vendors from this list.",
    ],
    where: 'Set up a client or vendor once here; every survey then picks it from the list, so names and links are never typed twice.',
  },
  'page.survey': {
    title: 'Survey workspace',
    what: 'The place where one survey is built, tested, launched and analysed. Each tab below is one step of the survey’s life.',
    how: [
      'Build the questionnaire (Build, Programmer or AI & import).',
      'Style it (Design, Languages) and check it (Preview, QA lab).',
      'Save the draft, then Publish to make it live for respondents.',
      'Send it out (Distribution, Interviewers), watch fieldwork (Quality, Quotas & data) and report (Analysis).',
    ],
    where: 'Work left to right through the tabs. You always edit a draft; respondents only ever see the published version.',
    tip: 'Every published version is kept, so you can compare or roll back from Programmer → Versions.',
  },
  'page.library': {
    title: 'Question bank',
    what: 'A shared library of questions and page blocks your team reuses across surveys, such as standard demographics or screeners.',
    how: [
      'In a survey’s Build tab, use "Save to question bank" on a question or page.',
      'Find saved items here, search and tag them.',
      'Insert them into another survey with "+ from bank" in the outline.',
    ],
    where: 'Use it to keep wording consistent between studies and to build new surveys faster.',
  },
  'page.calls': {
    title: 'Calls',
    what: 'The phone interviewer’s desk: it hands you the next person to call, shows the script and records the call outcome.',
    how: [
      'Pick a phone survey you are assigned to.',
      'Click "Next case", call the number shown and run the interview on screen.',
      'Save the call outcome (complete, callback, no answer, refusal).',
    ],
    where: 'Used by interviewers during CATI fieldwork. Callbacks come first and unanswered numbers are retried later automatically.',
  },
  'page.automation': {
    title: 'Automation',
    what: 'Rules that do routine work for you: when something happens (a quota fills, quality drops, a schedule fires) SampCode acts or asks you first.',
    how: [
      'Click "New rule" or start from a recipe.',
      'Choose the trigger, the conditions and the action.',
      'Decide if the action runs on its own or waits for approval.',
    ],
    where: 'Set rules up before fieldwork starts; check "Waiting for approval" and "Recent runs" during fieldwork.',
  },
  'page.reports': {
    title: 'Reports',
    what: 'One combined view of every survey you can see. Overall, Client and Vendor reports add up clicks, completes, conversion and (once a survey is invoiced) revenue, payout and profit; Conversion and Clicks reports list every respondent with UID, VID, status, LOI and approval.',
    how: [
      'Pick a report under Reports in the left menu, or switch report at the top.',
      'Choose the dates and the report’s filters (each report has its own, for example client, vendor, project, response status or country).',
      'The Columns row follows your filters: picking a client, vendor, project or sample option shows the columns that fit it. Clear the filters to get your usual columns back.',
      'Add or remove columns, then click "Run report". Download the result as Excel or CSV.',
    ],
    where:
      'Test responses are never counted. Revenue and payout come from survey invoices (Invoice tab); a survey without an invoice shows "—", not 0. Project manager and sales person come from the client company on the Companies page (sales people are marked on Users & permissions), and IP addresses are never stored.',
  },
  'page.appearance': {
    title: 'Application view settings',
    what: 'How the SampCode workspace looks to you: theme, light or dark mode, density, motion and accessibility options.',
    how: ['Pick a theme and mode; changes apply instantly.', 'Use Accessibility for larger text, high contrast or less motion.'],
    where: 'Settings › Application view settings. Change it any time. Administrators can also set the organization’s default look here.',
    tip: 'This styles the CRM itself. To style what respondents see, use a survey’s Design tab.',
  },
  'page.account': {
    title: 'My account',
    what: "Your own profile, your organization's plan and subscription, and sign-in security.",
    how: [
      'Check your details, role and when you last signed in.',
      'See your plan, what it includes and how much of it is used this month.',
      'Check whether the subscription is active and when it renews or ends.',
      'Change your password here.',
      'Use "Sign out everywhere" if you lost a device or think someone else signed in.',
    ],
    where: 'Visit it when you join, and whenever you want to update your password.',
  },
  'page.support': {
    title: 'Support Assistance',
    what: 'Help for every part of SampCode in one place: searchable setup guides, a chat with the SampCode support team, and support tickets.',
    how: [
      'FAQ & setup guides: type what you want to do (for example "vendor link" or "SMTP") and open an answer for its steps.',
      'Chat with support: write your question; replies show here, in the bell and as a number next to Support Assistance in the menu.',
      'Raise a ticket: give a subject, full details, screenshots or files, your email, phone and priority. It is emailed to support@sampledge.com, you get a confirmation email with the ticket number from support@sampledge.com, and the team connects within 24 to 48 hours.',
      'My tickets: follow the status of your tickets.',
    ],
    where:
      'Every team member can use it (administrators, programmers and interviewers). Never send passwords or API keys in a chat or ticket.',
    tip: 'Administrators of the organization that runs SampCode also see the Support inbox, where they answer chats and tickets of every organization.',
  },
  'page.settings': {
    title: 'Organization settings',
    what: 'Administration for your whole organization: team members and roles, AI, redirect defaults, single sign-on, API keys, webhooks, plan and data rules.',
    how: ['Scroll to the section you need; each one saves on its own.', 'Add teammates under Team and give each the right role.'],
    where: 'Used by administrators when setting SampCode up and whenever the team or integrations change.',
  },
  'page.apiKeys': {
    title: 'API keys',
    what: 'Keys that let scripts and other systems use SampCode on your behalf.',
    how: ['Create a key, give it a clear name and copy it straight away (it is shown only once).', 'Revoke keys that are no longer used.'],
    where: 'Use it when a developer connects SampCode to another tool.',
  },
  'page.planBilling': {
    title: 'Plan & billing',
    what: 'Your current plan, how much of each limit you have used so far, every plan side by side, and the invoices of your current plan.',
    how: [
      'Read Usage so far to see how close you are to each limit.',
      'In Compare plans press Upgrade or Downgrade. With online billing you pay in Stripe; otherwise the change goes to your SampCode operator as a request.',
      'A downgrade is possible only when your team members, interviewers and live surveys fit the smaller plan.',
      'Download each invoice as a PDF from the Invoices row.',
    ],
    where: 'Settings › Plan & billing, for administrators.',
  },
  'page.securityChecks': {
    title: 'Security checks',
    what: 'Checks at survey entry that turn away bots, duplicates and respondents from the wrong place: gate survey, prescreening, URL protection, geolocation, browser fingerprinting, captcha, duplicate detection, browser language, time zone, TOR and cookies.',
    how: [
      'Set each check On or Off as the default for every survey.',
      'Override a check for a vendor company on the Companies page, for a survey or for one vendor on a survey in its Security checks tab (after Analysis).',
      'Save. The most specific saved choice wins: vendor on a survey, then survey, then vendor company, then these defaults.',
    ],
    where: 'Only real respondents of a published survey are checked. Test links, previews and the QA lab are never turned away.',
    tip: 'TOR detection and Geolocation need IPinfo in Settings › Integrations. Until it is set up they are greyed out and cannot be turned on.',
  },
  'page.greetings': {
    title: 'Greetings',
    what: 'The welcome messages SampCode shows your team: after signing in, once a day, after some days away, on milestones (first survey, first launch, 100 / 1,000 / 10,000 completes), on special occasions and when a survey is created or launched.',
    how: [
      'Switch each kind of greeting on or off, and choose which roles get it and how it looks.',
      'Add your own messages (optionally only in the morning, afternoon, evening or night, and only between two dates), or hide built-in ones.',
      'Add special occasions with their dates (every year or once), a look (fireworks, lanterns, confetti, aurora) and your words.',
      'Preview any greeting, then Save.',
    ],
    where:
      'Settings › Greetings, for administrators. Each member can still choose Cinematic, Light or Off and turn sounds on in Application view settings.',
    tip: 'Use {name}, {org} and {weekday} in your messages; they are filled in for each person. Milestones and anniversaries come only from real data.',
  },
  'page.audit': {
    title: 'Operation log',
    what: 'A permanent record of who did what and when: sign-ins, survey publishes, team changes, data exports and settings changes.',
    how: ['Filter by person, action or date.', 'Open an entry to see the details of the change.'],
    where: 'Use it for security reviews, client audits or to find out who changed something.',
  },
  'page.archived': {
    title: 'Archived surveys',
    what: 'Every archived survey in one place. Only Draft or Closed surveys can be archived; an archived survey is hidden from All surveys, cannot be opened or viewed, and its link turns everyone away. Questions and responses are kept.',
    how: [
      'Search by name, survey ID or URL ending.',
      'To view an archived survey, restore it first: it opens again from All surveys.',
      'Admins press Restore on a row and enter their own password to put the survey back in All surveys with the status it had.',
      'A draft that was never published or launched also has Delete permanently (admins, with their own password). It cannot be undone; the operation log records it.',
    ],
    where: 'Come here to find an old survey again, bring one back, or clear out drafts nobody needs.',
  },
  'page.email': {
    title: 'Email (SMTP)',
    what: "Choose the mail server your organization's emails are sent from, and which survey events send an email: a thank-you to respondents, survey launched, on hold or closed, quota full and completes alerts.",
    how: [
      'Keep SampCode\'s shared mail server, or pick "Our own SMTP server" and fill in the server, port, encryption, user name and password (for Zoho with two-factor sign-in, an app password).',
      'Press "Send test email" to check delivery. The status at the top shows whether email works.',
      'Switch on the events you want, choose who receives them and edit the subject and text. {{placeholders}} are filled in for each email.',
    ],
    where:
      'The password is stored encrypted and is never shown again. The delivery log at the bottom lists every email of the last 30 days.',
  },
  'page.supply360': {
    title: 'Supply360',
    what: "Sends every survey to Supply360 (Samp360 DIY) the moment it goes live: it appears in Supply360's Projects section with its link, countries, targets, LOI, IR and CPI, the way SampTrek projects do. Supply360 then invites people and reports the completes back.",
    how: [
      'Add Supply360 on the Companies page as a vendor with the vendor ID S360 and the four end links from Supply360, then choose it here.',
      'Paste the webhook address from Supply360\'s SampCode page, tick "Send every survey to Supply360 when it goes live" and save. Copy the secret it shows into Supply360.',
      "Press Make key and paste the key, SampCode's address and the vendor ID into Supply360 (Settings, SampCode, Add connection, LIVE).",
    ],
    where:
      'From then on Supply360 is added as a vendor to each survey at its first publish. The list at the bottom shows every survey sent and whether Supply360 received it; Send again repeats it.',
    tip: 'Surveys that were already live before you turned it on: press Send all live surveys.',
  },
  'page.integrations': {
    title: 'Integrations',
    what: 'Connections to outside services that power features: Claude (AI), IPinfo (fraud checks), Deepgram (transcription), Twilio (calls and SMS), SMTP email such as Zoho Mail or SendGrid (email), Stripe (billing), S3 (file storage), SampAudience (audiences) and an optional CDN. Every API key lives here, encrypted in the database, not in server files.',
    how: [
      'Open a service, paste its key and click "Test connection".',
      'Save; the feature that needs it switches on for everyone in the organization.',
    ],
    where: 'Set these up once when you start, or when a feature says it is "not connected yet".',
    tip: 'Keys are stored encrypted and are never shown again after saving.',
  },

  // ---------------------------------------------------------------- dashboard sections
  'section.dashJourney': {
    title: 'Survey journey',
    what: 'The steps every survey goes through, from draft to reporting, and how many of your surveys are at each step.',
    how: ['Click a step to see the surveys in it.'],
    where: 'Use it to spot surveys that are stuck, for example built but never tested.',
  },
  'section.dashTrend': {
    title: 'Survey performance',
    what: 'Completes and responses over the last 30 days, from live data.',
    how: ['Hover the chart to read the numbers for a day.'],
    where: 'Check it daily during fieldwork to see if responses are coming in as planned.',
  },
  'section.dashFunnel': {
    title: 'Respondent journey',
    what: 'How many people started, finished, were screened out or dropped out.',
    how: ['Compare the bars: a big drop between "started" and "complete" means the survey loses people.'],
    where: 'Use it to find surveys that are too long or have a confusing question.',
  },
  'section.dashStatus': {
    title: 'Response overview',
    what: 'All responses split by status: complete, terminated, over quota, quality fail and in progress.',
    how: ['Read the share of each status in the chart.'],
    where: 'Use it to see quickly whether fieldwork is healthy.',
  },
  'section.dashDevice': {
    title: 'Device distribution',
    what: 'Which devices respondents use: phone, tablet or desktop.',
    how: ['Compare the shares to check the survey works well on the devices people really use.'],
    where: 'Check it before launch decisions about design and question types (for example big grids on phones).',
  },
  'section.dashReach': {
    title: 'Global reach',
    what: 'The countries your respondents answer from.',
    how: ['Read the list or map to confirm people come from the markets you target.'],
    where: 'Use it during fieldwork as a quick fraud and targeting check.',
  },
  'section.dashCapabilities': {
    title: 'Create, program, test & launch',
    what: 'Shortcuts to the main jobs in SampCode.',
    how: ['Click a card to go straight to that step.'],
    where: 'Handy when you know what you want to do and want to skip the menus.',
  },
  'section.dashRecent': {
    title: 'Recent surveys',
    what: 'The surveys you or your team changed most recently.',
    how: ['Click one to open it.'],
    where: 'The fastest way back to the work you were doing.',
  },
  'section.dashSurveys': {
    title: 'Surveys',
    what: 'The latest surveys, each on its own row with its client, status and publish information. There are no survey folders.',
    how: ['Click a survey to open it.', 'Click "New survey" to start one, or "View all" for the full list with filters.'],
    where: 'Each survey has its own link, vendors, end links and tracking.',
  },
  'section.dashCopilot': {
    title: 'AI copilot',
    what: 'Ask SampCode’s AI to draft a survey or a change in plain language.',
    how: [
      'Type what you need, for example "a 10 question brand awareness survey", and send it.',
      'Review the proposal before applying it.',
    ],
    where: 'Use it to get a first draft fast. Needs Claude connected in Settings › Integrations.',
  },
  'section.dashLook': {
    title: 'Choose your look',
    what: 'Quick theme switcher for the workspace.',
    how: ['Pick a theme; it applies immediately.'],
    where: 'Any time. More options are under Settings › Application view settings.',
  },

  // ---------------------------------------------------------------- vendors & redirects (survey tab)
  'section.vendors': {
    title: 'Sample vendors',
    what: 'The panels or suppliers that send respondents to this survey. Each vendor has a card with its live status against what it was offered: completes against its target, terminates, quota full, quality and security rejects, actual incidence and interview length, and its cost at the offered CPI.',
    how: [
      'Choose a vendor registered on the Companies page. Its details are shown; then fill in its offer per survey country: target group, LOI, IR, the CPI you pay it and the completes you want from it, its contact person and any notes.',
      'Click "+ Add … to this survey": the vendor gets its own survey link and a card.',
      "Use the buttons on top of a card to move it up or down, edit the offer, change the vendor's link settings, open its security checks, copy or open its link, see its own report, put it on Hold, Close it or remove it.",
      'Hold or Close turns new respondents from the vendor away; those already in the survey can finish. Resume lets them in again.',
    ],
    where: "Vendors are added once the survey is published. The invoice's vendor payouts start from each vendor's offered CPI.",
    tip: "The report button shows only that vendor's respondents, with a CSV you can send to the vendor.",
  },
  'section.securityChecks': {
    title: 'Security checks for the whole survey',
    what: 'The security checks every real respondent of this survey goes through at entry, from the open link and from every vendor. Each check can follow the organization defaults (Inherit) or be turned On or Off for the whole survey.',
    how: [
      'Choose Inherit, On or Off for each check. Next to Inherit you see what applies and where it comes from.',
      'Save. Your choice is kept and applies to all respondents, unless a vendor has its own override below.',
      'Checks that need IPinfo are greyed out with "Setup needed" until it is set up in Settings > Integrations.',
    ],
    where: 'Applies once the survey is published, to real respondents only. Test links are never checked.',
  },
  'section.vendorSecurity': {
    title: 'Vendor overrides',
    what: 'A vendor on this survey can get its own choice for single checks, for example Captcha off for a trusted panel while it stays on for everyone else.',
    how: [
      'Click Override on the vendor row, change only the checks that should be different, and save.',
      'The row then shows which checks are overridden and where its respondents differ from the whole survey.',
      "Inherit all removes the vendor's overrides, so it follows the whole survey again.",
    ],
    where: 'Order: vendor on this survey, then the whole survey, then the vendor company (Companies page), then the organization defaults.',
  },
  'section.countries': {
    title: 'Countries',
    what: 'The countries this survey runs in, the vendors that send respondents to each country, and an optional target of completes per country.',
    how: [
      "Type a country and press Enter. It starts with all the survey's vendors and shows on their cards at once.",
      'Type how many completes you want from it, or leave it empty.',
      'Click the vendors of a country to tick who sends there, or to give a vendor different end links in that country.',
      'Under "Survey links", choose one link for all countries or a link for each (the links carry cc=<country>).',
    ],
    where:
      "Before launch: every survey needs at least one country to launch, and the launch pop-up asks for it. Respondents from other countries, or from a vendor that does not send to their country, are screened out with the vendor's terminate link.",
    tip: 'Test links are never screened out, so you can try every country.',
  },
  'section.redirectDefaults': {
    title: 'Redirect defaults',
    what: 'Fallback redirect links used by direct vendors when a status or link is left empty.',
    how: ['Fill in the links for complete, terminate, over quota and quality fail.', 'Save.'],
    where:
      "Set them while the survey is a draft (or once for the organization in Settings). After publishing they are hidden: end links come from each vendor's details on the Companies page.",
  },
  'section.projectAccess': {
    title: 'Survey access',
    what: 'Who may open this survey. Administrators and members with access to all surveys always see it.',
    how: ['Add the members who should see this survey.'],
    where: 'Use it to keep client work private to the people working on it.',
  },

  // ---------------------------------------------------------------- survey tabs
  'tab.vendors': {
    title: 'Vendors & redirects',
    what: "This survey's client and category, the sample vendors that send respondents, and their redirect end links.",
    how: [
      'Pick a vendor from your Companies list (or a built-in one) and click "+ Add vendor"; check its end links and save.',
      'End links come from the vendor details on the Companies page; a vendor added here also joins every country of the survey.',
      'Give members with assigned survey access this survey in Users & permissions (Choose surveys).',
    ],
    where:
      'This tab opens once the survey is published. Every survey has its own vendors, end links and tracking: there are no survey folders to group them (issue #144).',
  },
  'section.reportal': {
    title: 'Reportal link',
    what: 'A link to a live status report of this survey: title, status, publish dates, completes against the target, outcomes, interview length, daily progress and vendors.',
    how: [
      'Switch the reportal link on.',
      'Choose who may open it: anyone with the link, or signed-in members who can see this survey.',
      'Copy the link and send it. "New link" stops the old link; switching off stops it too.',
    ],
    where: 'Share it with clients or teammates who only need to follow fieldwork. Test responses are never counted.',
  },
  'tab.overview': {
    title: 'Overview',
    what: "The survey's dashboard: its status, completes against the target, completion rate, incidence, where respondents ended, daily activity, answers per question, vendors, countries, invitations and its timeline.",
    how: [
      'Read the rings first: completes against the target, completion rate and incidence.',
      "Click a vendor or the client to open that company's dashboard.",
      'Use the buttons at the top right to go to links, vendors, quality review, quotas and data, or analysis.',
    ],
    where: 'A published survey opens on this tab. Test answers are never counted here.',
    tip: 'Numbers refresh each time you open the tab.',
  },
  'tab.share': {
    title: 'Share & manage',
    what: "The survey's permanent links and everything about who can answer: QR code, embed code, share buttons, password, schedule, response limit, plus status, duplicate, archive and delete.",
    how: [
      'Copy the public link or the test link: they never change when you edit, save or publish again.',
      'Open "Access & schedule" to add a password, a custom URL ending, start and end dates or a response limit.',
      'Use Pause, Resume and Close to control when new respondents are accepted.',
    ],
    where:
      'This tab opens once the survey is published. Before that, the test link, respondent id variable, template, copy and delete are under Draft tools in QA lab.',
    tip: 'Once the survey is live, Build, JSON, Programmer, AI & import and Design are hidden. Click Edit questions and confirm to bring them back.',
  },
  'tab.build': {
    title: 'Build',
    what: 'The visual questionnaire builder: pages, questions, answer options, logic, quotas and terminations, without writing code.',
    how: [
      'Change the survey title and description in "Survey details" at the top. Renaming never changes the survey links.',
      'Click "New question" at the top of the outline and choose a question type in the list that opens.',
      'Click "New page" under the pages to start a new screen; you choose its first question the same way.',
      'Click any item in the outline on the left to edit it on the right.',
      'Drag pages and questions to reorder them.',
      'Click "Survey settings" at the top of the outline for loops, variables, quotas and more.',
    ],
    where: 'Your main workspace while writing the questionnaire. The logic check on the right shows problems as you go.',
  },
  'tab.json': {
    title: 'JSON',
    what: 'The whole survey as one JSON document, exactly what the builder edits.',
    how: [
      'Edit the text (line numbers on the left) and click "Save JSON": it saves and opens Build with the questions.',
      'Copy it to share or back up a survey.',
    ],
    where: 'For programmers who prefer text, or for bulk edits such as renaming many options at once.',
  },
  'tab.code': {
    title: 'Programmer',
    what: 'Tools for survey programmers: an expression debugger, the dependency explorer, versions and diffs, and Decipher-style XML migration.',
    how: [
      'Enter test answers and an expression to see exactly how logic evaluates.',
      'Check the dependency explorer before renaming or deleting a question.',
      'Compare the draft with any published version.',
    ],
    where: 'Use it while programming complex logic and before every publish.',
  },
  'tab.assist': {
    title: 'AI & import',
    what: 'Create or change the survey with AI in plain language, or import an existing questionnaire (Excel, CSV, Word, PDF or text).',
    how: [
      'Describe what you want, or upload a questionnaire file.',
      'SampCode creates a proposal; review every change.',
      'Apply the proposal to the draft, or reject it.',
    ],
    where: 'Use it at the start to turn a client questionnaire into a survey in minutes, or later for big edits.',
    tip: 'The Excel template is imported exactly and works without AI.',
  },
  'tab.design': {
    title: 'Design',
    what: 'How respondents see the survey: theme, colours, logo, fonts and which devices may take it.',
    how: [
      'Choose a theme and adjust colours and logo.',
      'Allow or block phones, tablets and desktops.',
      'Check the result in the device preview (Devices).',
    ],
    where: 'Use it once the questions are stable and before launch, to match the client’s brand.',
  },
  'tab.languages': {
    title: 'Languages',
    what: 'Translations of the survey, so each respondent sees it in their own language.',
    how: [
      'Pick any language from the list (all languages Google Translate supports) and add it.',
      'Every question and answer you programmed is listed with its translation next to it.',
      'Translate automatically with Google Translate (or Claude) for one question, one language or all languages, then correct by hand. Or type every translation yourself.',
      'The right-hand pane shows the selected question as respondents see it in that language.',
      'Approve machine translations; untranslated or unreviewed texts block publishing.',
    ],
    where: 'Use it for multi-country studies, after the source questionnaire is final.',
  },
  'tab.qa': {
    title: 'QA lab',
    what: 'Automatic testing: synthetic respondents run through every path of the survey and report errors, dead ends and questions never reached.',
    how: [
      'Choose how many test respondents and click "Run QA".',
      'Fix the problems in the report.',
      'Save test cases and run them after every change.',
      'While the survey is a draft, Draft tools at the top has the test link, the respondent id variable, survey access, template and file, and copy, archive and delete.',
    ],
    where: 'Run it before every publish. It saves no responses and never touches quotas.',
  },
  'tab.distribute': {
    title: 'Distribution',
    what: 'Get the survey to respondents: vendor links, a test link, email and SMS invitations, SampAudience audiences and the field status.',
    how: [
      'Publish the survey first.',
      'Copy the link for each vendor, or send invitations to your own contacts.',
      'Use the test link to try the live survey without counting toward quotas.',
    ],
    where: 'Use it on launch day and whenever you open or close fieldwork.',
  },
  'tab.capi': {
    title: 'Interviewers',
    what: 'Face-to-face (CAPI) and phone (CATI) interviewing: assign interviewers, upload call lists and watch their work.',
    how: [
      'Assign interviewers to the survey.',
      'For phone studies, upload the list of people to call.',
      'Follow progress in the supervisor dashboard.',
    ],
    where: 'Use it for studies with interviewers in the field or on the phone, rather than online self-completion.',
  },
  'tab.quality': {
    title: 'Quality & fieldwork',
    what: 'Live fieldwork numbers and automatic quality checks (speeders, straight-liners, duplicates, bots, VPNs) with a review queue.',
    how: [
      'Set the quality rules and thresholds, then publish.',
      'Review the completes that score low: approve or reject them.',
      'Tick "also block" to stop that device or network in every survey.',
    ],
    where: 'Check it every day during fieldwork. People decide; nothing is rejected silently.',
  },
  'tab.results': {
    title: 'Quotas & data',
    what: 'How full each quota is, the list of responses, and data exports (Excel and CSV).',
    how: ['Watch quota cells fill up.', 'Open a response to see its answers.', 'Start an export and download it when ready.'],
    where: 'Use it during and after fieldwork to monitor targets and to deliver data.',
  },
  'tab.invoice': {
    title: 'Invoice',
    what: 'The client invoice for this survey, made once fieldwork is over: completes x rate or a fixed fee, extra lines, discount, tax, payment terms, and what each vendor is owed.',
    how: [
      'Close the survey, then choose Invoicing in the status list (or just save the invoice).',
      'Check the completes billed, the rate or fixed fee, tax and terms, then save.',
      'Download the PDF for the client and mark the invoice Sent, then Paid when the money arrives.',
    ],
    where: 'Use it after fieldwork. Vendor payouts and margin are for the team only and are not on the PDF.',
  },
  'tab.analysis': {
    title: 'Analysis',
    what: 'Frequencies, crosstabs, charts, weighting and an AI research assistant, all on the live data.',
    how: [
      'Choose who to include and the questions to show.',
      'Add a banner for crosstabs, and weighting if needed.',
      'Save the report to come back to it.',
    ],
    where: 'Use it during fieldwork for top-lines and at the end for the full report.',
  },
  'tab.security': {
    title: 'Security checks',
    what: 'The entry security checks of this survey (gate, captcha, duplicates, TOR, geolocation, eye tracking, face coding and more): set once for the whole survey, with optional overrides per vendor.',
    how: [
      'Set the checks for the whole survey; they apply to every respondent.',
      'Eye tracking and face coding use the webcam: respondents are asked first, and the picture never leaves their device. Only numbers are kept (attention share, one person in view, expression averages) and they appear as camera columns in exports.',
      'Override single checks for a vendor in Vendor overrides if that vendor needs something different.',
      "Defaults for new surveys are in Settings > Security checks; a vendor company's own choices are on the Companies page.",
    ],
    where: 'Shown once the survey is published. Only real respondents are checked, never test links or previews.',
  },

  // ---------------------------------------------------------------- build tab
  'section.questionLogic': {
    title: 'Logic & validation',
    what: 'Everything that decides when this question is asked, which answers it offers and which answers it accepts.',
    how: [
      'Display condition: show the question only to some respondents.',
      'Skip logic: jump ahead or terminate when an answer is chosen.',
      'Carry forward: offer only the options chosen at an earlier question.',
      'Validation: check the answer before the respondent can go on.',
    ],
    where: 'Open it from the logic button on any question. Press the (i) next to each heading for details.',
  },
  'section.displayCondition': {
    title: 'Display condition',
    what: 'Shows this question only to respondents whose earlier answers match the rule; everyone else never sees it.',
    how: [
      'Press + Add display condition and build the rule from earlier questions.',
      'Only questions asked before this one can be used.',
      'Press Remove to show the question to everyone again.',
    ],
    where: 'Use it for follow-up questions, e.g. ask "Which brand?" only to people who said they own a car.',
  },
  'section.skipLogic': {
    title: 'Skip logic',
    what: 'Jump ahead when an answer is chosen. The questions and pages in between are hidden for that respondent.',
    how: [
      'Press + Add skip logic, pick the answers and where to jump to. The preview lists what will be hidden.',
      'Each hidden question or page gets a display condition, so you can still see and change it there.',
      'Press + Terminate if selected to screen the respondent out when they pick one of the answers.',
    ],
    where: 'Single and multiple choice questions. Use it for screeners and to skip sections that do not apply.',
  },
  'section.carryForward': {
    title: 'Carry forward answer options',
    what: 'Offer only the options the respondent chose (or did not choose) at an earlier question, e.g. "Which of the brands you know do you use?".',
    how: [
      'Pick the earlier question under "Show only the options" and choose chosen or not chosen.',
      "To show an earlier answer in the question text, type {{Q1}} (the earlier question's ID).",
    ],
    where: 'Single choice, multiple choice and ranking questions that share options with an earlier question.',
  },
  'section.validation': {
    title: 'Validation',
    what: 'Check the answer before the respondent can go on, e.g. age between 18 and 99, or the total must be 100.',
    how: [
      'Press + Add validation and build the rule the answer must meet.',
      'Each rule must hold for the answer to be accepted; otherwise the respondent sees its message.',
      'Rules can use this question and the questions before it.',
    ],
    where: 'Any question that collects an answer, to catch impossible or inconsistent answers early.',
  },
  'section.surveySettings': {
    title: 'Survey settings',
    what: 'Settings for the whole survey: title, welcome and thank-you texts, going back, progress bar and similar options.',
    how: ['Fill in the texts and tick the options you want.'],
    where: 'Set them at the start; check them again before launch.',
  },
  'section.welcomePage': {
    title: 'Welcome page',
    what: 'A screen before the first question with the survey introduction, a list of instructions and a Start button.',
    how: [
      'Tick "Show a welcome page" and type the instructions, one per line. Two or more lines are shown as a numbered list.',
      'The welcome text and the welcome image above appear on this page. Leave the heading empty to use the survey title.',
      'Change the button text if you like; otherwise it says "Start survey" (translated with the other screen texts).',
    ],
    where: 'Live links, test links, the preview and the CAPI app all show it. Translate it in the Languages tab.',
  },
  'section.surveyFooter': {
    title: 'Survey footer',
    what: 'Small print under every page of the survey, such as a privacy note, a support email or a link to your terms.',
    how: [
      'Type plain text, or HTML when you need links or formatting. Plain text is shown exactly as typed.',
      'Add a link with <a href="https://acme.com/privacy">Privacy policy</a>. Addresses must start with https://, http://, www. or mailto: (e.g. mailto:help@acme.com).',
      'Bold, italic, underline, line breaks and paragraphs work too: <b>, <i>, <u>, <br>, <p>. Up to 1000 characters.',
    ],
    where:
      'Live links, test links and the preview show it under the survey. Links open in a new tab, so respondents never lose their place.',
    tip: 'For safety, scripts, styles, pictures and any other tags are removed, and links with other kinds of addresses show as plain text.',
  },
  'section.moreOptions': {
    title: 'More options',
    what: 'Optional survey settings that most surveys do not need every time: terminations, quotas, URL variables, calculated variables, recodes, cleaning rules, loops and randomized blocks.',
    how: [
      'Press + next to an option to open it, then add what you need.',
      'Press − to fold it away again. A number shows how many items an option already has.',
    ],
    where: 'Open only the options this survey needs; the rest stay out of the way.',
  },
  'section.rdg': {
    title: 'RDG (random data generator)',
    what: 'Makes random test data by sending random respondents through the survey with its real logic: skips, terminations, quotas, validation and calculated variables. The file has the same columns as the data export.',
    how: [
      'Once the survey is published, open Quotas & data and press RDG next to the export buttons, choose how many respondents and the file type, then Generate and download.',
      'Open the file and check that skips, terminations and quotas behave as the questionnaire says.',
      'Type a seed to get exactly the same data again.',
    ],
    where:
      'The RDG button appears after the first publish; it is hidden while the survey is a draft that was never published. Nothing is saved: no responses are created and quotas stay untouched.',
  },
  'section.copySurvey': {
    title: 'Copy survey',
    what: 'Makes a new draft survey with the same design: every page (section), question, logic, quota, variable, welcome page, thank-you text, language and theme.',
    how: [
      'Press Copy on any survey (in All surveys, on the dashboard or at the top of the survey), type a name and press Copy survey.',
      'The copy opens in the builder as a draft. Add its vendors, completes target and launch type (online link, phone app or CAPI), then publish it.',
    ],
    where:
      'Nothing about sample or launch is copied: no respondents or data, no vendors or end links, no completes target, no phone-app or CAPI fieldwork settings, no password or schedule, and it is not published.',
  },
  'section.companyClient': {
    title: 'Client details',
    what: 'A client company: its name, how to reach it, and the survey title and footer its new surveys start with.',
    how: [
      'Fill in the fields marked *: name, contact person (first and last name), email, country and a phone number valid for that country.',
      'Optionally set the default survey title and footer; each survey can change or remove them.',
    ],
    where: 'Projects choose their client from this list when they are created.',
  },
  'section.companyVendor': {
    title: 'Vendor details',
    what: 'A sample vendor: its vendor ID, contact details and where respondents go back to after the survey.',
    how: [
      'Type the vendor name and vendor ID (shown on links as vid=…).',
      'Fill in a redirect end link per outcome. [UID] is replaced by the respondent id and [STATUS] by the status word.',
    ],
    where:
      "In a survey's Vendors & redirects tab, add the vendor from the list: its links are copied into the survey and can still be changed there.",
  },
  'section.terminations': {
    title: 'Terminations',
    what: 'Rules that end the interview early, for example when someone does not qualify (a screen-out).',
    how: [
      'Quickest: open a question\'s Logic & validation panel, click "+ Terminate if selected", tick the answers and click Add terminate.',
      'Or add a rule here with a condition, e.g. Q1 == 2 or selected(Q2, 3, 4).',
      'Choose terminate or quality fail.',
    ],
    where:
      'Use it for screeners at the start of the survey. Rules are checked after every page and the first match wins. Rules made from a question are listed here too (TERM_<question ID>).',
  },
  'section.quotas': {
    title: 'Quotas',
    what: 'Targets for how many completes you need per group (for example 100 men and 100 women). When a group is full, new people in it are sent out as over quota.',
    how: [
      'Add a quota, pick the question or condition and set the target per cell.',
      'Use the quota table builder for combined cells like age × gender.',
    ],
    where: 'Set quotas before launch so you do not pay for completes you do not need.',
  },
  'section.page': {
    title: 'Page',
    what: 'One screen of the survey. All questions on a page are shown together.',
    how: [
      'Add questions to the page.',
      'Use the page title section for a title, a description and an optional image (a logo or product picture) shown above the questions.',
      'Split a page with "Page break after" on a question (or "page break here" in the outline); "Join with page N" or "Remove" on the page break merges it back.',
      'Click the star to save the page to the question bank as a block.',
      'Set "Show only if" to skip the whole page for some respondents.',
    ],
    where: 'Group questions that belong together; put screeners on their own pages.',
  },
  'section.question': {
    title: 'Question',
    what: 'The selected question: its text, answer options, logic and validation.',
    how: [
      'Edit the variable name and question text (use {{VAR}} to show an earlier answer).',
      'Add "Show only if" to ask it only to some people.',
      'Set required, validation and randomisation.',
    ],
    where: 'Every question in the outline opens here.',
  },
  'section.newQuestionType': {
    title: 'New question',
    what: '"New question" opens every question type as a list in the middle of the screen.',
    how: [
      'Under "Next to", keep the last question or choose the question the new one should follow, then click a question type.',
      'Rest the mouse on a type to see what it is for, with a live demo.',
    ],
    where: 'The top of the outline; "+ question" under an opened page starts after that page\'s last question.',
  },
  'section.loops': {
    title: 'Loops',
    what: 'Ask the same pages once for each item, for example once for every brand the person uses.',
    how: ['Add a loop, choose the pages and the list of items.', 'Use {{LOOP}} in the text to show the current item.'],
    where: 'Use it for brand evaluations, product tests or any repeated block.',
  },
  'section.blocks': {
    title: 'Randomized blocks',
    what: 'Show a run of pages in a random order to each respondent, or only some of them (for example 2 of 4 concepts).',
    how: ['Add a block, choose its pages and how many to show.'],
    where: 'Use it in concept tests to avoid order bias.',
  },
  'section.variables': {
    title: 'Calculated variables',
    what: 'Values worked out from answers, such as a score or a segment, usable in logic, quotas, piping and exports.',
    how: ['Add a variable, give it a name and an expression.'],
    where: 'Use it for segmentations, scores or anything you would otherwise compute in Excel later.',
  },
  'section.recodes': {
    title: 'Recodes',
    what: 'New analysis variables that group answers, such as age bands or top-2 box. Original answers are never changed.',
    how: ['Pick the source variable.', 'Write one group per line: code | label | values (for example 1 | 18-34 | 18..34).'],
    where: 'Use it before analysis so banners and tables show grouped answers.',
  },
  'section.cleaning': {
    title: 'Cleaning rules',
    what: 'Fix or fill answers when data is analysed or exported. Stored answers are never changed.',
    how: ['Add a rule: set, clear or impute.', 'Give it a condition (empty applies to every record).'],
    where: 'Use it after fieldwork to clean data reproducibly instead of by hand.',
  },
  'section.urlVariables': {
    title: 'URL variables',
    what: 'Values passed on the survey link, such as &seg=B2B from a panel or CRM. They are saved with the response like an answer.',
    how: ['Add the parameter name.', 'Use it in conditions, quotas and piping.'],
    where: 'Use it when a vendor or client already knows something about the respondent.',
  },
  'section.dynamicList': {
    title: 'Dynamic options',
    what: 'Fill this question’s options from the answers to an earlier question, for example only the brands they know.',
    how: ['Choose the source question and whether to show selected or unselected options.'],
    where: 'Use it for follow-ups such as "Which of these brands do you use most?".',
  },
  'section.media': {
    title: 'Media',
    what: 'Images, video or audio shown with the question.',
    how: ['Upload a file or choose one from the media library.'],
    where: 'Use it for ad tests, packaging tests and concept boards.',
  },
  'section.logicCheck': {
    title: 'Logic check',
    what: 'Live checks of the draft: missing options, broken conditions, unknown variables and other errors that would stop publishing.',
    how: ['Click a problem to jump to it, fix it, and the list updates.'],
    where:
      'In the QA lab tab, above the synthetic-respondent test. Check it before publishing; Publish stays disabled while errors remain.',
  },

  // ---------------------------------------------------------------- AI & import
  'section.aiArchitect': {
    title: 'AI Survey Architect',
    what: 'Describe a survey or a change in plain language and the AI drafts it for you as a proposal.',
    how: ['Type your instruction, for example "add an NPS question at the end".', 'Review the proposal and apply it.'],
    where: 'Use it for first drafts and large edits. Needs Claude connected in Settings › Integrations.',
  },
  'section.import': {
    title: 'Import a questionnaire',
    what: 'Turn an existing questionnaire file into a survey.',
    how: ['Download the Excel template for exact imports, or upload Word, PDF or text.', 'Check the confidence score per row and apply.'],
    where: 'Use it when the client sends a questionnaire document.',
  },
  'section.proposals': {
    title: 'Proposals',
    what: 'Every change the AI or an import suggested, waiting for your decision.',
    how: ['Open a proposal to see each change.', 'Apply or reject it.'],
    where: 'Nothing changes the draft until you apply a proposal.',
  },

  // ---------------------------------------------------------------- programmer
  'section.testAnswers': {
    title: 'Test answers',
    what: 'A pretend respondent’s answers used by the debugger.',
    how: ['Edit any answer in the JSON; the results on the right update.'],
    where: 'Use it to reproduce a routing problem someone reported.',
  },
  'section.expression': {
    title: 'Expression',
    what: 'Evaluate any logic expression against the test answers and see each step.',
    how: ['Type an expression such as selected(Q2, 3) and read the trace.'],
    where: 'Use it to check conditions before you put them in the survey.',
  },
  'section.dependencies': {
    title: 'Dependency explorer',
    what: 'What each question reads, and everything that reads it.',
    how: ['Pick a question to see its links.'],
    where: 'Check it before renaming or deleting anything.',
  },
  'section.versions': {
    title: 'Versions & diff',
    what: 'Every published version, kept unchanged, with a comparison against the draft.',
    how: ['Pick a version to see the differences.', 'Load an old version back into the draft if needed.'],
    where: 'Use it before publishing to review exactly what changes for respondents.',
  },
  'section.xmlMigrate': {
    title: 'XML migration',
    what: 'Convert a Decipher-style XML survey into a SampCode survey.',
    how: ['Paste the XML or choose a file.', 'Read the list of items to rebuild by hand.', 'Check the result in Build and the QA lab.'],
    where: 'Use it when moving existing surveys from another platform.',
  },
  'section.testCases': {
    title: 'Test cases',
    what: 'Saved answers with the route and ending they must produce.',
    how: ['Save cases from Programmer → Debugger.', 'Click "Run test cases" after each change.'],
    where: 'Use it to make sure a change never breaks logic that already worked.',
  },

  // ---------------------------------------------------------------- design & languages
  'section.theme': {
    title: 'Theme',
    what: 'The look of the respondent survey: preset, colours, logo, background picture and font.',
    how: [
      'Choose a preset and adjust it.',
      'Background picture: upload a logo or photo to show behind the survey, then pick how it fits and how much it is washed out.',
      'Font: pick one from the list (standard fonts or web fonts served by SampCode).',
      'Check it in Preview.',
    ],
    where: 'Use it to match the client’s brand before launch.',
  },
  'section.brandTopic': {
    title: 'Brand and topic',
    what: 'Which research panel and audience the survey is for (Turn2Opinion, MyFrequentRewards or MyHealthOpinions), and its topic.',
    how: [
      'Pick the panel, then its audience: its logo, colours and font are applied to the survey.',
      'Pick the topic: welcome and thank you pages, section bands, answer icons and the background pattern follow it.',
      'Choose a welcome page design, or leave it on Automatic for the audience.',
      'Fine-tune colours in Customize. Turn answer icons off or pick your own per answer in Build.',
    ],
    where: 'Use it before launch so every respondent screen shows the right panel. Panels are never mixed on one survey.',
  },
  'section.devices': {
    title: 'Devices',
    what: 'Which devices may take the survey. Respondents on other devices are screened out before starting.',
    how: ['Tick the devices that are allowed.'],
    where: 'Use it when the survey only works on large screens, for example a big grid or a shelf test.',
  },
  'section.languages': {
    title: 'Languages',
    what: 'The source language and the translations of this survey.',
    how: ['Add a language, translate the texts and mark them reviewed.'],
    where: 'Use it for multi-country studies.',
  },
  'section.survey-view': {
    title: 'Survey view',
    what: 'The survey as respondents see it, in the language you are translating (respondent view).',
    how: [
      'Click View (or any text) on a question in the middle to show that question here; it updates as you type.',
      'Switch Desktop, Tablet or Phone to check that longer translations still fit.',
      'Answers you click here are not saved and never count as responses.',
    ],
    where: 'Use it to check each translation in place before you publish.',
  },
  'section.language': {
    title: 'Translation',
    what: 'The translation of every text into this language.',
    how: [
      'Type each translation, or click Translate (one question) or "Translate missing" (the whole language) to fill them with Google Translate or Claude.',
      'Correct any machine translation by typing over it, then approve it.',
    ],
    where: 'Untranslated or unreviewed languages block publishing.',
  },

  // ---------------------------------------------------------------- QA lab
  'section.qaLab': {
    title: 'QA Laboratory',
    what: 'Synthetic respondents test every option, boundary and skip in your survey.',
    how: ['Set the number of respondents and click "Run QA".', 'Read the report: anything never reached is listed.'],
    where: 'Before every publish. Nothing is saved as a response.',
  },
  'section.qaRuns': {
    title: 'Past runs',
    what: 'Earlier QA runs with their result and coverage.',
    how: ['Click a run to open its report.'],
    where: 'Use it to show the client the survey was tested.',
  },
  'section.qaReport': {
    title: 'QA report',
    what: 'The result of one QA run: pass or fail, coverage and every problem found.',
    how: ['Fix each problem and run QA again.'],
    where: 'Aim for a pass with high coverage before going live.',
  },

  // ---------------------------------------------------------------- distribution
  'section.vendorLinks': {
    title: 'Vendor links',
    what: 'The survey link to give each sample vendor. Each one records where respondents come from and redirects them back.',
    how: ['Copy a vendor’s link and send it to the vendor.'],
    where: 'Use it on launch day. Add vendors in the Vendors & redirects tab first.',
  },
  'section.testLink': {
    title: 'Test link',
    what: 'A link to the live survey for testing. Test responses are flagged, left out of quotas and exports, and never redirect.',
    how: ['Open it and take the survey.'],
    where: 'Use it right after publishing, and send it to the client for sign-off.',
  },
  'section.fieldStatus': {
    title: 'Field status',
    what: 'Whether the survey is Live, on Hold or Closed. Surveys on Hold and closed surveys send new respondents to the quota-full redirect; people already in progress can finish.',
    how: ['Use Go live, Hold or Close.', 'Each status has its own colour everywhere: Live green, Hold amber, Draft blue, Closed red.'],
    where: 'Close the survey when quotas are met, so no extra respondents come in.',
  },
  'section.invitations': {
    title: 'Email and SMS invitations',
    what: 'Send personal survey links to your own contact list, with reminders and one-click unsubscribe.',
    how: [
      'Upload the contact list (CSV).',
      'Write the message, pick when to send the wave, and set reminders for people who have not finished.',
    ],
    where: 'Use it for customer and employee surveys where you own the contacts.',
  },
  'section.sampleon': {
    title: 'SampAudience audiences',
    what: 'Order respondents from the SUPPLY360 panels: feasibility check, approval and automatic outcome reporting.',
    how: ['Describe the audience and check feasibility.', 'Send for approval, then launch.'],
    where: 'Use it when you need panel sample instead of your own contacts. Publish the survey first.',
  },

  // ---------------------------------------------------------------- interviewers
  'section.capiAssign': {
    title: 'Interviewers (CAPI and phone)',
    what: 'Which interviewers may run this survey face to face in the SampCode Interviewer app, or on the phone from Calls.',
    how: ['Tick the interviewers to assign.', 'They download the live version and can interview offline.'],
    where: 'Use it before face-to-face or phone fieldwork starts.',
  },
  'section.cati': {
    title: 'Phone interviews (CATI)',
    what: 'The list of people to call and the calling rules (callbacks, retries, maximum attempts).',
    how: ['Upload the people to call (CSV).', 'Set retries and attempts.', 'Interviewers then work the list from Calls.'],
    where: 'Use it for telephone studies. Numbers are stored encrypted.',
  },
  'section.dnc': {
    title: 'Do-not-call list',
    what: 'Numbers that must never be called again. Anyone who asks on a call is added automatically.',
    how: ['Add numbers by hand or upload a list.'],
    where: 'Keep it up to date to respect people’s wishes and the law.',
  },
  'section.supervisor': {
    title: 'Supervisor dashboard',
    what: 'Progress of face-to-face interviewers: interviews per person, locations, durations and quality flags.',
    how: ['Click Refresh to get the latest synced interviews.'],
    where: 'Check it daily during face-to-face fieldwork.',
  },

  // ---------------------------------------------------------------- quality
  'section.fieldwork': {
    title: 'Fieldwork',
    what: 'Live counts for this survey: starts, completes, terminates, drop-outs and the average length.',
    how: [
      'Read the cards; test links are excluded.',
      'The key numbers are also pinned under the survey top bar on every tab once the survey is published; they refresh every minute, or use its refresh button.',
    ],
    where: 'Check it every day during fieldwork.',
  },
  'section.qualityReview': {
    title: 'Quality review',
    what: 'Completes that scored below the review threshold, waiting for a person to decide.',
    how: ['Open each complete and read why it was flagged.', 'Approve or reject; tick "also block" to stop that device or network.'],
    where: 'Work through it daily so vendors get fast feedback.',
  },
  'section.capiCapture': {
    title: 'Face-to-face capture',
    what: 'What the Interviewer app records during face-to-face interviews: location, audio and photos.',
    how: ['Choose what to record, then save and publish.'],
    where: 'Use it for CAPI studies that need proof of interview.',
  },
  'section.blocked': {
    title: 'Blocked devices and networks',
    what: 'Devices and networks you rejected for fraud. Completes from them are flagged in every survey of your organization.',
    how: ['Add them when rejecting a complete; remove one here if blocked by mistake.'],
    where: 'Use it to stop the same cheater coming back.',
  },
  'section.qualitySettings': {
    title: 'Quality settings',
    what: 'The automatic checks and thresholds: speeding, straight-lining, gibberish, duplicates, VPNs and bots.',
    how: ['Switch checks on, set the thresholds, then save and publish.'],
    where: 'Set them before launch; tune them after the first day of fieldwork.',
  },

  // ---------------------------------------------------------------- quotas & data
  'section.quotaProgress': {
    title: 'Quotas',
    what: 'How full each quota cell is right now.',
    how: ['Watch the bars; full cells send new people out as over quota.'],
    where: 'Check it during fieldwork and tell vendors which groups are still needed.',
  },
  'section.responses': {
    title: 'Responses',
    what: 'Every interview with its status, source and answers.',
    how: ['Filter by status, open a response to see answers.'],
    where: 'Use it to check individual interviews or answer vendor questions.',
  },
  'section.exports': {
    title: 'Exports',
    what: 'Download the data as Excel, SPSS (.sav) or CSV, with recodes and cleaning applied. Excel has three sheets: answers as labels, answers as codes, and the codebook.',
    how: [
      'Choose whether to include test responses, then start a background CSV, Excel or SPSS export.',
      'Download it when it is ready.',
      'The SPSS file carries the question texts as variable labels and the answer labels as value labels.',
    ],
    where: 'Use it to deliver data to clients or for analysis in other tools.',
  },

  // ---------------------------------------------------------------- analysis
  'section.savedReports': {
    title: 'Saved reports',
    what: 'Analysis set-ups you saved, so you can open the same tables again with fresh data.',
    how: ['Click "Save report" after setting up tables.', 'Click a saved report to open it.'],
    where: 'Use it for daily top-lines during fieldwork.',
  },
  'section.whoToInclude': {
    title: 'Who to include',
    what: 'Which interviews are counted in the tables, by status, date, vendor or answers.',
    how: ['Tick the statuses and set filters.'],
    where: 'Normally completes only. Add others to study drop-outs.',
  },
  'section.weighting': {
    title: 'Weighting',
    what: 'Adjusts results so the sample matches known population shares, for example by gender and age.',
    how: ['Add a variable and enter the target share for each group.', 'Check the achieved weights.'],
    where: 'Use it when your sample is unbalanced compared with the real population.',
  },
  'section.choiceResults': {
    title: 'MaxDiff and conjoint',
    what: 'Scores from MaxDiff and conjoint questions: importance, preference shares and simulations.',
    how: ['Pick the choice question to see its results.'],
    where: 'Use it to report which features or messages matter most.',
  },
  'section.eyeResults': {
    title: 'Eye tracking results',
    what: 'Heatmaps and area-of-interest figures estimated from respondents’ webcams. Experimental: treat as approximate.',
    how: ['Pick the eye tracking question and an area of interest.'],
    where: 'Use it for ad and packaging tests.',
  },
  'section.assistant': {
    title: 'Research assistant',
    what: 'Ask a question about the results in plain language. SampCode computes the tables and the AI explains them, citing each table.',
    how: ['Type your question, for example "Which age group likes the concept most?".', 'Check each finding against the cited table.'],
    where: 'Use it to find stories in the data faster. Open answers are never sent to the AI.',
  },

  // ---------------------------------------------------------------- settings
  'section.team': {
    title: 'Users and permissions',
    what: 'Everyone in your organization, their role (admin, programmer, sales person, viewer or interviewer), which surveys they see, what they may do in each option of SampCode and, for viewers and interviewers, how long their access lasts.',
    how: [
      'Under "Add a team member", add an administrator, a programmer or a sales person: enter the name, email and a first password and choose the role.',
      'Under "Add a viewer or interviewer", add an outside viewer or a field interviewer. There are no page permissions to set: choose viewer or interviewer, enter the name, email and a first password, the access period and the surveys.',
      'For a programmer, set what they may do per option: Access (switches the option on or off for them), Edit and Delete. "Full" on a row gives the whole option; "Full access" at the top gives everything in one click.',
      'Choose "sales person" as the role for someone who sells: they can then be picked as the sales person of a client on the Companies page and in the Reports filters. Their permissions start with what a sales person usually needs (dashboard, surveys and analysis to look at, clients, invoices and Reports); change any cell before or after adding them. "Sales person pages" in their Permissions goes back to that start.',
      'A viewer is an outside person, such as a client, who only checks survey status. Tick the surveys they may see: they get a live dashboard with clicks, completes, terminates, over quota and drop-outs for those surveys, and nothing else (no vendor or client names, links, respondents, reports or money).',
      "An interviewer only runs interviews (the SampCode mobile app, the CAPI app and the phone dialer). Tick the surveys assigned to them; you can also assign them on a survey's Interviewers tab or when you launch a phone survey.",
      'For a viewer or interviewer, set an access period with the from and until dates (No end date clears them). When it ends they are signed out and cannot sign in until you extend it.',
      'Click "Permissions", "Choose surveys" or "Access period" on a member\'s row to change them later, and Disable or Enable to stop or restore their account.',
    ],
    where: 'Use it when someone joins or leaves, or needs different rights. Changes apply to their next action.',
    tip: 'Administrators always have full access. To limit an administrator, make them a programmer first.',
  },
  'page.viewerStatus': {
    title: 'Survey status',
    what: 'The live status of the surveys shared with you: how many people clicked the link, completed, were screened out (terminates), hit a full quota, were stopped by quality checks, are still answering or dropped out.',
    how: [
      'Read the totals at the top for all your surveys together.',
      'Use the status tabs or the search box to find one survey; its row shows progress against the target and the same counts.',
      'The numbers refresh by themselves every 30 seconds; press Refresh to update them now.',
    ],
    where: 'Incidence = completes ÷ (completes + terminates). Conversion = completes ÷ clicks. Test interviews are never counted.',
  },
  'page.users': {
    title: 'Users & permissions',
    what: 'Create users and decide, option by option, whether they can open it, edit in it or delete in it.',
    how: [
      'Add a member and set their permissions grid, or give full access in one click.',
      "Change a member's role, survey access, permissions or access period from the list.",
    ],
    where: 'Settings > Users & permissions, for administrators.',
  },
  'section.ai': {
    title: 'AI',
    what: 'Whether AI features are allowed in your organization, for which tasks, and how much was used this month.',
    how: ['Allow AI and tick the tasks it may help with.', 'Set a monthly budget (0 means no cap).'],
    where: 'Set it once; check usage at month end.',
  },
  'section.orgRedirects': {
    title: 'Organization redirect defaults',
    what: 'Redirect links used for any project that has none of its own.',
    how: ['Enter the links and save.'],
    where: 'Set them once when you start with SampCode.',
  },
  'section.sso': {
    title: 'Single sign-on',
    what: 'Let members sign in with your company account (SAML or OpenID Connect) instead of a password.',
    how: ['Choose the protocol and paste the details from your identity provider.', 'Save and test with "Sign in with SSO".'],
    where: 'Set it up once with your IT team.',
  },
  'section.scim': {
    title: 'SCIM provisioning',
    what: 'Let your identity provider add, update and remove SampCode members automatically.',
    how: ['Create a SCIM token and paste it and the URL into your identity provider.'],
    where: 'Use it in larger companies so access follows HR changes.',
  },
  'section.plan': {
    title: 'Plan',
    what: 'Your subscription and how much of it you use: members, interviewers, live surveys and completes this month.',
    how: ['Read the meters; change the plan under Compare plans on this page.'],
    where: 'Check it before a big study so you do not run out of completes mid-fieldwork.',
  },
  'section.billing': {
    title: 'Billing',
    what: 'Pay for and change your plan online.',
    how: ['Choose a plan and complete checkout.'],
    where: 'Used by administrators when upgrading.',
  },
  'section.webhooks': {
    title: 'Webhooks',
    what: 'SampCode sends a signed message to your system when something happens, such as a complete or a quota filling.',
    how: ['Add the URL of your system and pick the events.', 'Check the signature with the secret shown once.'],
    where: 'Use it to connect SampCode to your CRM, data warehouse or alerts.',
  },
  'section.governance': {
    title: 'Data residency and retention',
    what: 'Where your data is stored and how long responses, captures and contacts are kept before they are deleted.',
    how: ['Enter the number of days to keep each kind of data and save.'],
    where: 'Set it to match your contracts and privacy rules (for example GDPR).',
  },
  'section.integrationSetup': {
    title: 'Set up per organization',
    what: 'Services your organization connects with its own keys.',
    how: ['Open a service, paste its key, test and save.'],
    where: 'Use it when you want features billed to your own accounts.',
  },
  'section.integrationServer': {
    title: 'Still set on the server',
    what: 'Only the database connection and the web addresses stay in the server settings file. No API key is kept there.',
    how: ['Nothing to do here; whoever installed SampCode set them once.'],
    where: 'For information only.',
  },
  'section.integration': {
    title: 'Integration',
    what: 'One outside service and its connection details.',
    how: ['Paste the key, click "Test connection", then save.'],
    where: 'Use it when a feature that needs this service says it is not connected.',
  },
  'section.profile': {
    title: 'Your details',
    what: 'Who you are signed in as: name, email, role, organization and your sign-in history.',
    how: ['Ask an administrator to change your name, email, role or access period.'],
    where: 'My account, under the profile menu at the top right.',
    tip: 'If the last sign-in is a time you do not recognise, change your password and use "Sign out everywhere".',
  },
  'section.accountPlan': {
    title: 'Plan',
    what: "Your organization's SampCode plan: its limits, how much is used this month and the features it includes.",
    how: ['Bars fill up as you use the plan. Completes start again on the 1st of each month (UTC).'],
    where: 'My account. Administrators change the plan in Settings.',
  },
  'section.subscription': {
    title: 'Subscription',
    what: "Whether your organization's subscription is active, on trial, past due or expired, and when it renews or ends.",
    how: ['Administrators open "Manage plan" to pay, upgrade or renew.', 'Other members ask an administrator.'],
    where: 'My account.',
    tip: 'When online billing is on, the state comes from Stripe. Otherwise your SampCode operator sets it.',
  },
  'section.password': {
    title: 'Change password',
    what: 'Set a new password. Your other devices are signed out; this one stays signed in.',
    how: ['Enter your current password and the new one twice.'],
    where: 'Change it regularly, or right away if you think it leaked.',
  },

  // ---------------------------------------------------------------- automation
  'section.autoApprovals': {
    title: 'Waiting for approval',
    what: 'Actions a rule wants to take that need a person’s OK first.',
    how: ['Approve or reject each one.'],
    where: 'Check it during fieldwork so rules are not held up.',
  },
  'section.autoRules': {
    title: 'Rules',
    what: 'Your automation rules and whether each is on.',
    how: ['Switch a rule on or off, or click Edit to change it.'],
    where: 'Review them before each new study.',
  },
  'section.autoRuns': {
    title: 'Recent runs',
    what: 'What the rules did recently and whether it worked.',
    how: ['Open a run to see details or errors.'],
    where: 'Use it to confirm a rule did what you expected.',
  },
  'section.autoEditor': {
    title: 'Rule editor',
    what: 'Set up when a rule runs and what it does.',
    how: ['Choose the trigger (event or schedule), add conditions, pick the action and save.'],
    where: 'Use it to create or change a rule.',
  },

  // ---------------------------------------------------------------- appearance
  'section.appTheme': {
    title: 'Theme',
    what: 'The overall style of the workspace.',
    how: ['Click a theme to apply it.'],
    where: 'Choose the one you find easiest to work with.',
  },
  'section.appMode': {
    title: 'Mode, density and motion',
    what: 'Light or dark mode, how compact the screens are and how much animation you see.',
    how: ['Pick the options; they apply at once.'],
    where: 'Use compact density on small laptops; switch motion off if animations distract you.',
  },
  'section.appColour': {
    title: 'Colour and light',
    what: 'Accent colours and glow strength.',
    how: ['Pick colours or move the sliders.'],
    where: 'Personal taste; it does not affect respondents.',
  },
  'section.appAccess': {
    title: 'Accessibility',
    what: 'Larger text, high contrast, focus outlines and reduced motion.',
    how: ['Switch on what helps you.'],
    where: 'Use it any time you find the screen hard to read.',
  },
  'section.appOrgDefault': {
    title: 'Organization default',
    what: 'The look new members get. Members can still change their own.',
    how: ['Set the look, then save it as the organization default.'],
    where: 'Used by administrators to give the team a consistent look.',
  },
  'section.appByArea': {
    title: 'Theme by area',
    what: 'A different theme for each area of work, for example build, fieldwork and analysis.',
    how: ['Pick a theme for each area.'],
    where: 'Helps you see at a glance which kind of work you are in.',
  },
  'section.appPresets': {
    title: 'Workspace presets',
    what: 'Saved combinations of appearance settings.',
    how: ['Save the current look as a preset; click a preset to apply it.'],
    where: 'Use it to switch quickly, for example between day and night set-ups.',
  },
  'section.appPreview': {
    title: 'Live preview',
    what: 'Sample buttons, fields and tables in the current look.',
    how: ['Change settings and watch the preview.'],
    where: 'Check it before saving an organization default.',
  },

  // ---------------------------------------------------------------- calls
  'section.phoneSurveys': {
    title: 'Phone surveys',
    what: 'The live phone surveys you are assigned to.',
    how: ['Click a survey, then "Next case" to get someone to call.'],
    where: 'Start each calling session here.',
  },
  'section.phoneApp': {
    title: 'Phone interviews',
    what: 'Whether phone calls for this survey are recorded, and the Phone button that adds the survey to the SampCode Android app.',
    how: [
      'Tick "Record phone calls" to record calls through the SampCode dialer (Twilio in Settings > Integrations).',
      'Edit the notice the respondent hears before being connected.',
      'After publishing, click Phone, then confirm to add the survey to the phone app.',
    ],
    where: 'After publishing and in Share & manage. Recordings play in Fieldwork calls and with each response in Quotas & data.',
  },
  'section.phoneInterviewers': {
    title: 'Interviewers of a phone survey',
    what: "The team members with the interviewer role who may call respondents for this phone survey in the SampCode Android app. Each interview keeps the interviewer's name, also in the data download (column interviewer_name).",
    how: [
      'Tick an interviewer to assign them, untick to end the assignment.',
      'Administrators click "Add interviewer", type the name, email and a password, and the new interviewer is added to the team and to the list.',
      'Give the interviewer their email and password to sign in to the Android app.',
    ],
    where:
      'On the launch pop-up when you choose Phone survey, on the phone card after publishing and in Share & manage, and in Fieldwork calls.',
  },
  'section.phoneAppSurveys': {
    title: 'Phone app surveys',
    what: 'Every survey interviewers can run from the SampCode Android app, with its status, calls, interviews, call backs and recordings.',
    how: [
      'Click "+ Add survey to phone app" (or a survey\'s Phone button) and confirm.',
      'Click "View calls" to see each call: respondent, interviewer, outcome, interview and the recording to play.',
      'Click Remove to take a survey out of the phone app (its calls and recordings stay).',
    ],
    where: 'Fieldwork calls. Interviewers must be assigned to the survey (Interviewers tab) to see it in the app.',
  },
  'section.currentCall': {
    title: 'Current survey',
    what: 'The survey you are calling for, with the next case and its history.',
    how: ['Call the number, run the interview, then save the call outcome.'],
    where: 'Used during each call.',
  },

  // ---------------------------------------------------------------- library
  'section.libraryList': {
    title: 'Saved questions and blocks',
    what: 'Everything saved to the question bank.',
    how: ['Search or filter by tag.', 'Edit or delete items you no longer need.'],
    where: 'Keep it tidy so the team finds the right standard questions.',
  },

  // ---------------------------------------------------------------- question types
  'qtype.single': {
    title: 'Single choice',
    what: 'The respondent picks exactly one answer from a list.',
    how: ['Add the options with their codes.', 'Tick "randomize" to shuffle them; keep "Other" or "None" fixed.'],
    where: 'Use it for gender, yes/no, the brand used most and most screener questions.',
  },
  'qtype.multi': {
    title: 'Multiple choice',
    what: 'The respondent picks every answer that applies.',
    how: ['Add the options.', 'Mark "None of these" as exclusive so it cannot be combined.', 'Set a minimum or maximum if needed.'],
    where: 'Use it for awareness, brands used, channels seen.',
  },
  'qtype.open': {
    title: 'Open text',
    what: 'The respondent types an answer in their own words.',
    how: ['Choose short or long text and an optional length limit.'],
    where: 'Use it sparingly for "why" questions and suggestions; it is the slowest to answer and to analyse.',
  },
  'qtype.numeric': {
    title: 'Numeric',
    what: 'The respondent enters a number, in a box or on a slider.',
    how: ['Set minimum and maximum (needed for a slider) and decimals.'],
    where: 'Use it for age, household size, spend or counts.',
  },
  'qtype.grid': {
    title: 'Grid',
    what: 'Several statements rated on the same answer scale, one row each. As a multiple answer grid, each row can take several columns.',
    how: [
      'Add the rows (statements) and the columns (scale points).',
      'Tick "Several answers per row" for checkboxes; mark a column like "None of these" as exclusive so it clears the others in its row.',
    ],
    where: 'Use it for attribute ratings. Keep grids short: they are tiring on phones.',
  },
  'qtype.scale': {
    title: 'Rating scale / NPS',
    what: 'One rating on a scale, such as 1-5 satisfaction or 0-10 Net Promoter Score.',
    how: ['Choose the scale length and the end labels.'],
    where: 'Use it for satisfaction, likelihood to recommend and purchase intent.',
  },
  'qtype.ranking': {
    title: 'Ranking',
    what: 'The respondent puts items in order of preference.',
    how: ['Add the items; set how many must be ranked.'],
    where: 'Use it when you need a clear order, with 7 items or fewer.',
  },
  'qtype.sum': {
    title: 'Constant sum',
    what: 'The respondent shares a fixed total (for example 100 points or 100%) across items.',
    how: ['Add the items and set the total.'],
    where: 'Use it for share of wallet or relative importance.',
  },
  'qtype.cardsort': {
    title: 'Card sort',
    what: 'The respondent drags cards into groups (piles).',
    how: ['Add the cards and the groups.'],
    where: 'Use it for categorising features, messages or website menus.',
  },
  'qtype.hotspot': {
    title: 'Image hot-spot',
    what: 'The respondent clicks the parts of an image they like or notice.',
    how: ['Upload the image and draw the areas to report on.'],
    where: 'Use it for ads, packaging and web page tests.',
  },
  'qtype.photo': {
    title: 'Photo',
    what: 'The respondent takes or uploads a photo.',
    how: ['Add the question; set how many photos are allowed.'],
    where: 'Use it for receipts, shelf checks and diaries.',
  },
  'qtype.signature': {
    title: 'Signature',
    what: 'The respondent signs on the screen.',
    how: ['Add the question with the consent text.'],
    where: 'Use it for consent forms in face-to-face interviews.',
  },
  'qtype.barcode': {
    title: 'Barcode / QR code',
    what: 'The respondent scans a product barcode or QR code with the camera.',
    how: ['Add the question; the scanned code is stored as the answer.'],
    where: 'Use it for product checks in store or at home.',
  },
  'qtype.maxdiff': {
    title: 'MaxDiff (best-worst)',
    what: 'The respondent sees small sets of items and picks the best and the worst in each. It gives a reliable ranking of many items.',
    how: ['Add the items and set items per set and number of sets.', 'See the scores in Analysis.'],
    where: 'Use it to rank 8-30 features, claims or messages.',
  },
  'qtype.conjoint': {
    title: 'Conjoint (choice-based)',
    what: 'The respondent chooses between product profiles built from attributes and levels, which shows how much each attribute matters.',
    how: ['Add attributes and levels, then the number of tasks.', 'Use the simulator in Analysis.'],
    where: 'Use it for pricing and product design.',
  },
  'qtype.eyetrack': {
    title: 'Eye tracking (webcam, experimental)',
    what: 'Estimates where the respondent looks on an image using their webcam, with their permission.',
    how: ['Upload the stimulus and mark areas of interest.', 'Read the heatmap in Analysis.'],
    where: 'Use it for ad and packaging tests. Results are approximate.',
  },
  'qtype.info': {
    title: 'Information',
    what: 'Text, an image or a video shown with no answer to give.',
    how: ['Write the text or add media.'],
    where: 'Use it for introductions, instructions and section breaks.',
  },

  // ---------------------------------------------------------------- super admin
  'sa.overview': {
    title: 'Super admin',
    what: 'The control centre for the whole SampCode installation: every organization, its plan, members and activity.',
    how: ['Register organizations, set plans and features, and automate subscription handling from here.'],
    where: 'Only for SampCode operators.',
  },
  'sa.organizations': {
    title: 'Organizations',
    what: 'Every customer organization, with its plan and status.',
    how: ['Register a new organization, or open one to manage it.'],
    where: 'Use it when onboarding a new customer.',
  },
  'sa.organization': {
    title: 'Organization',
    what: 'One customer: its subscription, features, integrations, members and activity.',
    how: ['Change the plan or dates, switch single features on or off, and suspend if needed.'],
    where: 'Use it for upgrades, trials and support questions.',
  },
  'sa.members': {
    title: 'Members',
    what: 'Every account on this installation.',
    how: ['Search a person and open their organization.'],
    where: 'Use it for support requests.',
  },
  'sa.plans': {
    title: 'Plans & features',
    what: 'What each subscription includes on the web CRM and the mobile app, and its limits.',
    how: ['Create or edit a plan and tick its features.'],
    where: 'Use it when you change your price list.',
  },
  'sa.automation': {
    title: 'Subscription automation',
    what: 'Rules that warn before subscriptions end, suspend or downgrade, start trials and alert on usage.',
    how: ['Add a ready-made rule and adjust it.'],
    where: 'Set it once so renewals never depend on someone remembering.',
  },
  'sa.integrations': {
    title: 'Platform integrations',
    what: 'Integrations used by every organization, and which organizations may use their own.',
    how: ['Set keys on the setup page; allow own integrations per organization.'],
    where: 'Use it when setting up the installation.',
  },
  'sa.website': {
    title: 'Website & SEO',
    what: 'Search details of the public SampCode website and the sign-in page: titles, descriptions, keywords, site address, indexing, sharing picture, Search Console, Bing and analytics ids.',
    how: ['Leave a field empty to use the built-in text.', 'Changes show on the website within five minutes.'],
    where: 'Use it when launching the site, after a rename, or to connect Google Search Console.',
  },
  'sa.activity': {
    title: 'Activity',
    what: 'Sign-ins, survey changes, team and integration changes and every super admin action, from all organizations.',
    how: ['Filter by organization or action.'],
    where: 'Use it for security reviews and support.',
  },
  'sa.subscriptions': {
    title: 'Subscriptions',
    what: 'How many organizations are on each plan.',
    how: ['Click "Plans & features" to change what plans include.'],
    where: 'A quick health check of the business.',
  },
  'sa.ending': {
    title: 'Ending in the next 30 days',
    what: 'Subscriptions that end soon.',
    how: ['Open an organization to renew or extend it.'],
    where: 'Check it weekly to avoid unplanned suspensions.',
  },
  'sa.features': {
    title: 'Features',
    what: 'Switch single features on or off for this organization, on top of its plan.',
    how: ['Tick or untick a feature; it applies live, also in the mobile app.'],
    where: 'Use it for trials of one feature or to switch something off.',
  },
  'sa.orgOwnIntegrations': {
    title: 'Organizations’ own integrations',
    what: 'Which integrations each organization may connect with its own keys. Unticked ones are blocked in the web CRM and the mobile app.',
    how: ['Tick or untick per organization; it applies at once.'],
    where: 'Use it when a customer wants to bring their own AI, telephony or storage account.',
  },
  'sa.subscription': {
    title: 'Subscription',
    what: 'This organization’s plan, status, trial and end dates.',
    how: ['Change the plan or dates and save; suspend or reactivate if needed.'],
    where: 'Use it for renewals, upgrades and unpaid accounts.',
  },
  'sa.register': {
    title: 'Register an organization',
    what: 'Create a new customer organization with its first administrator and plan.',
    how: ['Enter the organization name, the admin’s email and the plan, then register.'],
    where: 'Use it when a new customer signs up.',
  },
  'sa.newPlan': {
    title: 'New plan',
    what: 'Create a subscription plan with its limits and features.',
    how: ['Give it a code and name, set limits, tick features and save.'],
    where: 'Use it when you add a new price tier.',
  },
  'sa.readyRules': {
    title: 'Ready-made rules',
    what: 'Common subscription rules you can add in one click.',
    how: ['Click a rule to add it switched on; change it afterwards if needed.'],
    where: 'The fastest way to start with subscription automation.',
  },
  'sa.newRule': {
    title: 'New rule',
    what: 'Build your own subscription rule: when it applies and what it does.',
    how: ['Pick the trigger, the plans it applies to and the action, then save.'],
    where: 'Use it when the ready-made rules do not fit.',
  },
  'sa.yourRules': {
    title: 'Your rules',
    what: 'All subscription rules and whether each is on.',
    how: ['Switch rules on or off, edit or delete them.'],
    where: 'Review them when your pricing or policy changes.',
  },
  'sa.autoRuns': {
    title: 'What automation did',
    what: 'Every action the subscription rules took, such as warnings sent or organizations suspended.',
    how: ['Read the list to check rules behave as expected.'],
    where: 'Check it after adding or changing a rule.',
  },
} satisfies Record<string, HelpEntry>;

export type HelpKey = keyof typeof entries;
export const HELP: Record<HelpKey, HelpEntry> = entries;

/** Help key for a question type (every type in the survey schema has one). */
export const qtypeHelp = (type: string): HelpKey => (`qtype.${type}` in entries ? (`qtype.${type}` as HelpKey) : 'section.question');

/**
 * Info box for a question created from the question library: the library's description first, then
 * how to use the underlying question type, and the library's note (what to set up) as the tip.
 */
export function catalogHelp(type: { no: number; name: string; description: string; note?: string }, baseType: string): HelpEntry {
  const base = HELP[qtypeHelp(baseType)];
  return {
    title: `${type.no}. ${type.name}`,
    what: `${type.description}.`,
    how: base.how,
    where: base.where,
    tip: type.note ?? base.tip,
  };
}
