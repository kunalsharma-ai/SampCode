/**
 * Ready-made Welcome and Thank you pages (issue #264). Picking one fills the page's heading, content,
 * button text and background; everything stays editable. Content is plain, safe HTML with inline CSS that the
 * respondent screens keep (survey-renderer rich.ts), and {{...}} piping is not used, so it reads well in every
 * language once translated.
 */
import type { PageBackground } from './index.js';

export interface PageTemplate {
  key: string;
  name: string;
  description: string;
  title: string;
  content: string;
  /** Start button (Welcome) or link button (Thank you) text. */
  buttonLabel?: string;
  background?: PageBackground;
}

export const WELCOME_TEMPLATES: PageTemplate[] = [
  {
    key: 'classic',
    name: 'Classic',
    description: 'A short, friendly welcome with the key facts as a list.',
    title: 'Welcome to our survey',
    content:
      '<p>Thank you for taking part. Your opinions help us improve the products and services you use.</p>' +
      '<ul><li>It takes about <strong>10 minutes</strong>.</li><li>There are no right or wrong answers.</li>' +
      '<li>Your answers are confidential and used only for research.</li></ul>',
    buttonLabel: 'Start survey',
  },
  {
    key: 'friendly',
    name: 'Friendly',
    description: 'Warm colours and a big, centred greeting.',
    title: 'Hi there! 👋',
    content:
      '<p style="text-align: center; font-size: 1.15em">We would love to hear what you think.</p>' +
      '<p style="text-align: center">It only takes a few minutes, and every answer counts.</p>',
    buttonLabel: "Let's go",
    background: { color: '#fff4e6', textColor: '#3b2414' },
  },
  {
    key: 'corporate',
    name: 'Corporate',
    description: 'Formal tone with a confidentiality note, on a deep blue band.',
    title: 'Customer research study',
    content:
      '<p>You have been invited to take part in a research study. Please read the information below before you begin.</p>' +
      '<h3>What to expect</h3><ol><li>About 12 minutes of questions.</li><li>Please answer on your own.</li>' +
      '<li>You can pause and come back with the same link.</li></ol>' +
      '<p style="font-size: 0.875em">Your answers are treated in line with market research codes of conduct and are never sold.</p>',
    buttonLabel: 'Begin',
    background: { color: '#1e3a8a', textColor: '#ffffff' },
  },
  {
    key: 'minimal',
    name: 'Minimal',
    description: 'One line and a button, nothing else.',
    title: 'Before you start',
    content: '<p style="text-align: center">A few quick questions. Thank you for your time.</p>',
    buttonLabel: 'Start',
  },
];

export const THANK_YOU_TEMPLATES: PageTemplate[] = [
  {
    key: 'classic',
    name: 'Classic',
    description: 'A clear thank-you and what happens next.',
    title: 'Thank you!',
    content:
      '<p>Your answers have been saved. We really appreciate the time you took to share your views.</p>' +
      '<p>You can now close this window.</p>',
  },
  {
    key: 'celebrate',
    name: 'Celebrate',
    description: 'Bright, centred and cheerful.',
    title: 'You did it! 🎉',
    content:
      '<p style="text-align: center; font-size: 1.15em"><strong>Thanks for completing the survey.</strong></p>' +
      '<p style="text-align: center">Your feedback goes straight to the team.</p>',
    background: { color: '#ecfdf5', textColor: '#064e3b' },
  },
  {
    key: 'corporate',
    name: 'Corporate',
    description: 'Formal thank-you with a link button to your website.',
    title: 'Thank you for your participation',
    content:
      '<p>Your responses have been recorded. They will be combined with those of other participants and reported only in total.</p>' +
      '<p style="font-size: 0.875em">If you have questions about this study, please contact the research team.</p>',
    buttonLabel: 'Visit our website',
    background: { color: '#0f172a', textColor: '#f8fafc' },
  },
  {
    key: 'minimal',
    name: 'Minimal',
    description: 'One warm line.',
    title: 'Thanks!',
    content: '<p style="text-align: center">That is all. Have a great day.</p>',
  },
];
