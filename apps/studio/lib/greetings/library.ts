/**
 * Greetings (ADR 0095): the built-in message library. Every message has a stable id (the greeting manager can hide
 * it, and the studio avoids repeating recent ones). Placeholders are filled from real data only; a message whose
 * placeholder has no value is skipped:
 *
 *   {name} first name · {org} organization · {weekday} · {survey} last survey worked on · {days} days away ·
 *   {count} responses since the last visit · {plan} / {from} plan names · {occasion} · {years} · {milestone}
 */
import type { GreetingCategory, GreetingTime } from './types';

export interface LibraryMessage {
  id: string;
  title: string;
  subtitle?: string;
  time?: GreetingTime;
  /** Achievements: which milestone. Occasions: which built-in occasion. */
  for?: string;
}

export const LIBRARY: Record<GreetingCategory, LibraryMessage[]> = {
  login: [
    {
      id: 'login-1',
      title: '{name}, your research studio is ready.',
      subtitle: 'Program, test, field and analyse every survey in one place.',
    },
    { id: 'login-2', title: 'Welcome in, {name}.', subtitle: 'Your surveys, vendors and results are exactly where you left them.' },
    { id: 'login-3', title: 'Signed in. Let’s ship a great survey.', subtitle: 'Write it. Run it. Ship it.' },
    {
      id: 'login-4',
      title: 'Good morning, {name}. Ready to build something brilliant?',
      time: 'morning',
      subtitle: 'Fresh coffee, fresh questions.',
    },
    { id: 'login-5', title: 'Good afternoon, {name}.', time: 'afternoon', subtitle: 'Plenty of day left to launch something great.' },
    { id: 'login-6', title: 'Good evening, {name}.', time: 'evening', subtitle: 'A calm hour is a good hour for clean logic.' },
    { id: 'login-7', title: 'Burning the midnight oil, {name}?', time: 'night', subtitle: 'Your studio is ready whenever you are.' },
    { id: 'login-8', title: 'Welcome to {org}’s studio, {name}.', subtitle: 'Everything your team is fielding, in one place.' },
    { id: 'login-9', title: 'Happy {weekday}, {name}.', subtitle: 'Your next big insight starts with a single question.' },
    { id: 'login-10', title: 'Your workspace is warmed up.', subtitle: 'Surveys, quotas and fieldwork are ready to go.' },
  ],
  first_time: [
    { id: 'first-1', title: 'Welcome to SampCode, {name}!', subtitle: 'Let’s build your first survey. It takes about two minutes.' },
    {
      id: 'first-2',
      title: 'Hello {name}, great to have you here.',
      subtitle: 'Start blank, use a template, or let AI draft the questionnaire.',
    },
    { id: 'first-3', title: 'Your studio for {org} is set up.', subtitle: 'Write your questions, test them in the QA lab, then launch.' },
  ],
  daily: [
    { id: 'daily-m1', time: 'morning', title: 'Good morning, {name}.', subtitle: 'Another day, another chance to ask better questions.' },
    { id: 'daily-m2', time: 'morning', title: 'Morning, {name}! Ready to build something amazing?', subtitle: 'Your surveys are waiting.' },
    { id: 'daily-m3', time: 'morning', title: 'Rise and research, {name}.', subtitle: 'Fresh data is the best kind of data.' },
    {
      id: 'daily-m4',
      time: 'morning',
      title: 'Good morning. Your next big idea starts here.',
      subtitle: 'Turn it into a survey before lunch.',
    },
    { id: 'daily-a1', time: 'afternoon', title: 'Good afternoon, {name}.', subtitle: 'A great moment to check on fieldwork.' },
    {
      id: 'daily-a2',
      time: 'afternoon',
      title: 'Afternoon, {name}. Keep the momentum going.',
      subtitle: 'Small fixes today, cleaner data tomorrow.',
    },
    {
      id: 'daily-a3',
      time: 'afternoon',
      title: 'Halfway through {weekday}, and going strong.',
      subtitle: 'Your studio is ready when you are.',
    },
    { id: 'daily-e1', time: 'evening', title: 'Good evening, {name}.', subtitle: 'A quiet hour for thoughtful questionnaire design.' },
    { id: 'daily-e2', time: 'evening', title: 'Evening, {name}. Nice work today.', subtitle: 'Respondents keep answering while you rest.' },
    { id: 'daily-e3', time: 'evening', title: 'Winding down, {name}?', subtitle: 'Check today’s completes before you go.' },
    { id: 'daily-n1', time: 'night', title: 'Working late, {name}?', subtitle: 'Your surveys keep collecting answers around the clock.' },
    { id: 'daily-n2', time: 'night', title: 'The night shift, {name}.', subtitle: 'Quiet hours, clear logic.' },
    { id: 'daily-x1', title: 'Another day, another opportunity to create something great.' },
    { id: 'daily-x2', title: 'Your next big idea starts here, {name}.' },
    { id: 'daily-x3', title: 'Great research starts with one good question.', subtitle: 'Make today’s count.' },
    { id: 'daily-x4', title: 'Happy {weekday}, {name}.', subtitle: 'Let’s make it a productive one.' },
    { id: 'daily-x5', title: 'Write. Run. Ship.', subtitle: 'Today is a good day to launch.' },
  ],
  welcome_back: [
    { id: 'back-1', title: 'Welcome back, {name}!', subtitle: 'Your workspace is ready. Pick up right where you left off.' },
    { id: 'back-2', title: 'Good to see you again, {name}.', subtitle: 'You were away {days} days. Here’s what happened.' },
    { id: 'back-3', title: 'Welcome back. {count} new responses came in.', subtitle: 'Your surveys kept working while you were away.' },
    { id: 'back-4', title: 'Back in the studio, {name}.', subtitle: '“{survey}” is one click away.' },
  ],
  achievement: [
    {
      id: 'ach-first-survey',
      for: 'first_survey',
      title: 'Your first survey is born!',
      subtitle: 'Every big study starts exactly like this.',
    },
    {
      id: 'ach-first-launch',
      for: 'first_launch',
      title: 'First launch. You’re live!',
      subtitle: 'Your first survey is out in the world collecting answers.',
    },
    {
      id: 'ach-first-complete',
      for: 'first_complete',
      title: 'Your first complete is in!',
      subtitle: 'A real respondent finished your survey.',
    },
    { id: 'ach-100', for: 'completes_100', title: '100 completes!', subtitle: 'Great work. You’ve reached a new research milestone.' },
    { id: 'ach-1000', for: 'completes_1000', title: '1,000 completes!', subtitle: 'A thousand voices heard. That is serious fieldwork.' },
    {
      id: 'ach-10000',
      for: 'completes_10000',
      title: '10,000 completes!',
      subtitle: 'Ten thousand respondents. Your studio is a research engine.',
    },
    { id: 'ach-100000', for: 'completes_100000', title: '100,000 completes!', subtitle: 'A hundred thousand completes. Legendary.' },
    { id: 'ach-pub-10', for: 'published_10', title: '10 surveys launched!', subtitle: 'You’ve got a real launch rhythm going.' },
    { id: 'ach-pub-50', for: 'published_50', title: '50 surveys launched!', subtitle: 'Fifty launches. That’s a research powerhouse.' },
  ],
  occasion: [
    { id: 'occ-nye', for: 'nye', title: 'Happy New Year’s Eve, {name}!', subtitle: 'Thank you for every survey you shipped this year.' },
    { id: 'occ-ny', for: 'new_year', title: 'Happy New Year, {name}!', subtitle: 'New year, new questions, new insights.' },
    {
      id: 'occ-account',
      for: 'account_anniversary',
      title: 'Happy SampCode anniversary, {name}!',
      subtitle: '{years} with SampCode. Thank you for building with us.',
    },
    { id: 'occ-org', for: 'org_anniversary', title: 'Happy anniversary, {org}!', subtitle: '{years} of research in SampCode together.' },
  ],
  survey_created: [
    { id: 'created-1', title: 'Your new survey is ready to build.', subtitle: 'Add questions, then test them in the QA lab.' },
    { id: 'created-2', title: 'Blank canvas, big ideas.', subtitle: '“{survey}” is ready for its first question.' },
    { id: 'created-3', title: 'New survey created. Nice start!', subtitle: 'Tip: Preview shows exactly what respondents will see.' },
  ],
  survey_launched: [
    { id: 'launched-1', title: '“{survey}” is live!', subtitle: 'Share the link and watch the first answers come in.' },
    { id: 'launched-2', title: 'Lift-off! Your survey is in the field.', subtitle: 'Fieldwork numbers update right on this page.' },
    { id: 'launched-3', title: 'Launched. Great work.', subtitle: 'Respondents can start “{survey}” now.' },
  ],
  plan: [
    { id: 'plan-1', title: 'Welcome to {plan}!', subtitle: '{org} moved from {from} to {plan}. Your new limits are ready.' },
    { id: 'plan-2', title: 'Your {plan} plan is active.', subtitle: 'Thank you for growing with SampCode.' },
  ],
};

/** Every built-in message, for the greeting manager. */
export const ALL_LIBRARY = (Object.entries(LIBRARY) as Array<[GreetingCategory, LibraryMessage[]]>).flatMap(([category, list]) =>
  list.map((m) => ({ ...m, category })),
);

/** Milestone labels for badges. */
export const MILESTONE_BADGES: Record<string, { label: string; value: string }> = {
  first_survey: { label: 'First survey', value: '1' },
  first_launch: { label: 'First launch', value: '1' },
  first_complete: { label: 'First complete', value: '1' },
  completes_100: { label: 'Completes', value: '100' },
  completes_1000: { label: 'Completes', value: '1K' },
  completes_10000: { label: 'Completes', value: '10K' },
  completes_100000: { label: 'Completes', value: '100K' },
  published_10: { label: 'Launches', value: '10' },
  published_50: { label: 'Launches', value: '50' },
};
