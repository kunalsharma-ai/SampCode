/**
 * Template library additions (2026-12 revamp): one ready-to-run survey for each category in the
 * template picker. Each is an ordinary survey definition that passes the logic check and the
 * synthetic-respondent simulation (see logic-engine templates.test.ts), with a suggested design.
 */
import type { SurveyDefinitionInput } from './index.js';
import type { TemplateCategory } from './templates.js';

export interface MoreTemplate {
  key: string;
  name: string;
  category: TemplateCategory;
  description: string;
  features: string[];
  design: string;
  definition: SurveyDefinitionInput;
}

const sat5 = [
  { code: 1, label: 'Very dissatisfied' },
  { code: 2, label: 'Dissatisfied' },
  { code: 3, label: 'Neutral' },
  { code: 4, label: 'Satisfied' },
  { code: 5, label: 'Very satisfied' },
];
const agree5 = [
  { code: 1, label: 'Strongly disagree' },
  { code: 2, label: 'Disagree' },
  { code: 3, label: 'Neither agree nor disagree' },
  { code: 4, label: 'Agree' },
  { code: 5, label: 'Strongly agree' },
];
const likely5 = [
  { code: 1, label: 'Definitely would not' },
  { code: 2, label: 'Probably would not' },
  { code: 3, label: 'Might or might not' },
  { code: 4, label: 'Probably would' },
  { code: 5, label: 'Definitely would' },
];
const ages = [
  { code: 1, label: 'Under 18' },
  { code: 2, label: '18-24' },
  { code: 3, label: '25-34' },
  { code: 4, label: '35-44' },
  { code: 5, label: '45-54' },
  { code: 6, label: '55-64' },
  { code: 7, label: '65 or older' },
];
const consent = (id: string, text: string) => ({
  id,
  type: 'single' as const,
  text,
  catalogType: 'consent',
  display: 'cards' as const,
  options: [
    { code: 1, label: 'Yes, I agree to take part' },
    { code: 2, label: 'No, I do not agree' },
  ],
  requiredMessage: 'Please choose whether you agree to take part.',
});

export const MORE_TEMPLATES: MoreTemplate[] = [
  {
    key: 'customer-satisfaction',
    name: 'Customer satisfaction (CSAT)',
    category: 'Customer satisfaction',
    design: 'zapx',
    description: 'Overall satisfaction with emoji rating, drivers, effort and a follow-up for unhappy customers.',
    features: ['Emoji rating', 'Rating grid', 'Customer effort', 'Conditional follow-up'],
    definition: {
      schemaVersion: 1,
      title: 'Customer satisfaction',
      welcome: 'Tell us how we did. This takes about 2 minutes.',
      thankYou: 'Thank you, your feedback goes straight to our service team.',
      pages: [
        {
          id: 'P1',
          questions: [
            {
              id: 'CSAT',
              type: 'scale',
              text: 'Overall, how satisfied are you with us?',
              min: 1,
              max: 5,
              display: 'emoji',
              catalogType: 'emoji-rating',
            },
            {
              id: 'WHY_UNHAPPY',
              type: 'open',
              text: 'We are sorry to hear that. What went wrong?',
              multiline: true,
              minLength: 5,
              placeholder: 'Tell us what happened',
              condition: 'CSAT <= 2',
            },
          ],
        },
        {
          id: 'P2',
          questions: [
            {
              id: 'DRIVERS',
              type: 'grid',
              text: 'How satisfied are you with each of these?',
              rows: [
                { id: 'quality', label: 'Quality' },
                { id: 'price', label: 'Price' },
                { id: 'speed', label: 'Speed of service' },
                { id: 'staff', label: 'Friendliness of staff' },
              ],
              columns: sat5,
              randomizeRows: true,
            },
            {
              id: 'CES',
              type: 'scale',
              text: 'How easy was it to get what you needed today?',
              min: 1,
              max: 7,
              minLabel: 'Very difficult',
              maxLabel: 'Very easy',
            },
          ],
        },
      ],
      variables: [{ id: 'SATISFIED', label: 'Satisfied (4-5)', expr: 'CSAT >= 4' }],
    },
  },
  {
    key: 'market-research-ua',
    name: 'Usage and attitudes study',
    category: 'Market research',
    design: 'corporate',
    description: 'Category usage, brands used, purchase drivers and demographics with screening and quotas.',
    features: ['Screener', 'Quotas', 'Carry forward', 'Constant sum'],
    definition: {
      schemaVersion: 1,
      title: 'Usage and attitudes',
      welcome: 'Thank you for joining this study about coffee. It takes about 7 minutes.',
      pages: [
        {
          id: 'S1',
          questions: [
            { id: 'AGE', type: 'single', text: 'How old are you?', options: ages },
            {
              id: 'FREQ',
              type: 'single',
              text: 'How often do you drink coffee?',
              options: [
                { code: 1, label: 'Every day' },
                { code: 2, label: 'A few times a week' },
                { code: 3, label: 'Less often' },
                { code: 4, label: 'Never' },
              ],
            },
          ],
        },
        {
          id: 'P1',
          questions: [
            {
              id: 'BRANDS',
              type: 'multi',
              text: 'Which of these brands have you bought in the last 3 months?',
              randomize: true,
              options: [
                { code: 1, label: 'Brand A' },
                { code: 2, label: 'Brand B' },
                { code: 3, label: 'Brand C' },
                { code: 4, label: 'Brand D' },
                { code: 99, label: 'None of these', anchor: true, exclusive: true },
              ],
            },
          ],
        },
        {
          id: 'P2',
          questions: [
            {
              id: 'MAIN',
              type: 'single',
              text: 'Which one do you buy most often?',
              optionsFrom: { question: 'BRANDS', include: 'selected' },
              options: [
                { code: 1, label: 'Brand A' },
                { code: 2, label: 'Brand B' },
                { code: 3, label: 'Brand C' },
                { code: 4, label: 'Brand D' },
              ],
              condition: 'not selected(BRANDS, 99)',
            },
            {
              id: 'DRIVERS',
              type: 'sum',
              text: 'Share 100 points across what matters when you choose coffee.',
              total: 100,
              options: [
                { code: 1, label: 'Taste' },
                { code: 2, label: 'Price' },
                { code: 3, label: 'Brand' },
                { code: 4, label: 'Sustainability' },
              ],
            },
          ],
        },
      ],
      terminations: [
        { id: 'T_AGE', condition: 'AGE == 1', status: 'terminate', label: 'Under 18' },
        { id: 'T_NONUSER', condition: 'FREQ == 4', status: 'terminate', label: 'Does not drink coffee' },
      ],
      quotas: [
        { id: 'QT_YOUNG', label: 'Age 18-34', condition: 'AGE == 2 or AGE == 3', target: 150 },
        { id: 'QT_OLDER', label: 'Age 35+', condition: 'AGE >= 4', target: 150 },
      ],
    },
  },
  {
    key: 'product-feedback',
    name: 'Product feedback',
    category: 'Product feedback',
    design: 'tiles',
    description: 'Feature usage, feature satisfaction, the one missing thing and a product-market-fit check.',
    features: ['Picture cards', 'Ranking', 'Product-market fit', 'Display logic'],
    definition: {
      schemaVersion: 1,
      title: 'Product feedback',
      pages: [
        {
          id: 'P1',
          questions: [
            {
              id: 'USED',
              type: 'multi',
              text: 'Which features have you used in the last month?',
              display: 'cards',
              options: [
                { code: 1, label: 'Dashboards' },
                { code: 2, label: 'Reports' },
                { code: 3, label: 'Integrations' },
                { code: 4, label: 'Mobile app' },
                { code: 99, label: 'None of these', anchor: true, exclusive: true },
              ],
            },
          ],
        },
        {
          id: 'P2',
          questions: [
            {
              id: 'RANK',
              type: 'ranking',
              text: 'Rank the features you used from most to least useful.',
              optionsFrom: { question: 'USED', include: 'selected' },
              options: [
                { code: 1, label: 'Dashboards' },
                { code: 2, label: 'Reports' },
                { code: 3, label: 'Integrations' },
                { code: 4, label: 'Mobile app' },
              ],
              condition: 'not selected(USED, 99) and count(USED) >= 2',
            },
            {
              id: 'PMF',
              type: 'single',
              text: 'How would you feel if you could no longer use the product?',
              options: [
                { code: 1, label: 'Very disappointed' },
                { code: 2, label: 'Somewhat disappointed' },
                { code: 3, label: 'Not disappointed' },
              ],
            },
            { id: 'MISSING', type: 'open', text: 'What is the one thing we should add next?', multiline: true, required: false },
          ],
        },
      ],
      variables: [{ id: 'PMF_FIT', label: 'Very disappointed (product-market fit)', expr: 'PMF == 1' }],
    },
  },
  {
    key: 'hr-candidate-experience',
    name: 'Candidate experience',
    category: 'HR & recruitment',
    design: 'boardroom',
    description: 'Feedback from job applicants on each hiring step, with the role applied for and the outcome.',
    features: ['Searchable dropdown', 'Rating grid', 'Open feedback'],
    definition: {
      schemaVersion: 1,
      title: 'Candidate experience',
      welcome: 'Thank you for applying. Your answers are anonymous and do not affect any application.',
      pages: [
        {
          id: 'P1',
          questions: [
            {
              id: 'ROLE',
              type: 'single',
              text: 'Which team did you apply to?',
              display: 'search',
              catalogType: 'searchable-dropdown',
              options: [
                { code: 1, label: 'Engineering' },
                { code: 2, label: 'Sales' },
                { code: 3, label: 'Marketing' },
                { code: 4, label: 'Finance' },
                { code: 5, label: 'People and HR' },
                { code: 6, label: 'Operations' },
                { code: 7, label: 'Customer success' },
                { code: 8, label: 'Legal' },
                { code: 98, label: 'Other', anchor: true },
              ],
            },
            {
              id: 'STAGE',
              type: 'single',
              text: 'How far did you get?',
              options: [
                { code: 1, label: 'Applied only' },
                { code: 2, label: 'Interviewed' },
                { code: 3, label: 'Received an offer' },
              ],
            },
          ],
        },
        {
          id: 'P2',
          questions: [
            {
              id: 'STEPS',
              type: 'grid',
              text: 'How do you rate each step?',
              rows: [
                { id: 'apply', label: 'Applying online' },
                { id: 'comms', label: 'Communication from us' },
              ],
              columns: sat5,
            },
            {
              id: 'INTERVIEW',
              type: 'scale',
              text: 'How would you rate your interviews?',
              min: 1,
              max: 5,
              display: 'stars',
              condition: 'STAGE >= 2',
            },
            { id: 'APPLY_AGAIN', type: 'scale', text: 'How likely are you to apply to us again?', nps: true },
            { id: 'TIP', type: 'open', text: 'What could we do better?', multiline: true, required: false },
          ],
        },
      ],
    },
  },
  {
    key: 'patient-experience',
    name: 'Patient and caregiver experience',
    category: 'Patient & caregiver',
    design: 'clinical',
    description: 'Consent, visit experience and caregiver burden, with routing for caregivers and a calm accessible design.',
    features: ['Consent', 'Branching', 'Large text', 'Calculated score'],
    definition: {
      schemaVersion: 1,
      title: 'Patient and caregiver experience',
      welcome: 'This survey is voluntary and confidential. You can stop at any time.',
      pages: [
        { id: 'C1', questions: [consent('CONSENT', 'Do you agree to take part in this survey?')] },
        {
          id: 'P1',
          questions: [
            {
              id: 'ROLE',
              type: 'single',
              text: 'Are you answering as a patient or as a caregiver?',
              options: [
                { code: 1, label: 'Patient' },
                { code: 2, label: 'Caregiver for a patient' },
              ],
            },
            {
              id: 'VISIT',
              type: 'grid',
              text: 'Thinking about the most recent visit, how much do you agree?',
              rows: [
                { id: 'listened', label: 'Staff listened carefully' },
                { id: 'explained', label: 'Things were explained clearly' },
                { id: 'respect', label: 'I was treated with respect' },
              ],
              columns: agree5,
            },
          ],
        },
        {
          id: 'P2',
          condition: 'ROLE == 2',
          questions: [
            {
              id: 'HOURS',
              type: 'numeric',
              text: 'About how many hours a week do you spend caring?',
              min: 0,
              max: 168,
              unit: 'hours',
              placeholder: 'e.g. 10',
            },
            { id: 'SUPPORT', type: 'scale', text: 'How well supported do you feel as a caregiver?', min: 1, max: 5, display: 'stars' },
          ],
        },
        {
          id: 'P3',
          questions: [
            { id: 'COMMENT', type: 'open', text: 'Is there anything else you would like to tell us?', multiline: true, required: false },
          ],
        },
      ],
      variables: [
        { id: 'CARE_SCORE', label: 'Care score (1-5)', expr: 'round((VISIT.listened + VISIT.explained + VISIT.respect) / 3, 2)' },
      ],
      terminations: [{ id: 'T_CONSENT', condition: 'CONSENT == 2', status: 'terminate', label: 'Did not consent' }],
    },
  },
  {
    key: 'b2b-buyer',
    name: 'B2B buyer research',
    category: 'B2B',
    design: 'premiumBusiness',
    description: 'Decision-maker screener, vendor consideration, buying criteria and budget for business buyers.',
    features: ['Job title screener', 'Constant sum', 'Numeric', 'Quotas'],
    definition: {
      schemaVersion: 1,
      title: 'B2B buyer research',
      pages: [
        {
          id: 'S1',
          questions: [
            {
              id: 'SIZE',
              type: 'single',
              text: 'How many people work at your company?',
              options: [
                { code: 1, label: '1-49' },
                { code: 2, label: '50-249' },
                { code: 3, label: '250-999' },
                { code: 4, label: '1,000 or more' },
              ],
            },
            {
              id: 'ROLE',
              type: 'single',
              text: 'What is your role in buying software for your team?',
              options: [
                { code: 1, label: 'I make the final decision' },
                { code: 2, label: 'I influence the decision' },
                { code: 3, label: 'I am not involved' },
              ],
            },
          ],
        },
        {
          id: 'P1',
          questions: [
            {
              id: 'CRITERIA',
              type: 'sum',
              text: 'Share 100 points across what matters most when choosing a vendor.',
              total: 100,
              options: [
                { code: 1, label: 'Price' },
                { code: 2, label: 'Security and compliance' },
                { code: 3, label: 'Integrations' },
                { code: 4, label: 'Support' },
                { code: 5, label: 'Ease of use' },
              ],
            },
            {
              id: 'BUDGET',
              type: 'numeric',
              text: 'What is your yearly budget for this kind of software?',
              min: 0,
              max: 10000000,
              unit: 'USD',
              required: false,
            },
          ],
        },
      ],
      terminations: [{ id: 'T_ROLE', condition: 'ROLE == 3', status: 'terminate', label: 'Not involved in buying' }],
      quotas: [
        { id: 'QT_SMB', label: 'Under 250 employees', condition: 'SIZE <= 2', target: 100 },
        { id: 'QT_ENT', label: '250+ employees', condition: 'SIZE >= 3', target: 100 },
      ],
    },
  },
  {
    key: 'b2c-shopper',
    name: 'Shopper journey (B2C)',
    category: 'B2C',
    design: 'candy',
    description: 'How consumers discovered, compared and bought, with channel, reasons and repurchase intent.',
    features: ['Picture cards', 'Multi choice with None', 'Purchase intent'],
    definition: {
      schemaVersion: 1,
      title: 'Shopper journey',
      pages: [
        {
          id: 'P1',
          questions: [
            {
              id: 'CHANNEL',
              type: 'single',
              text: 'Where did you buy your most recent pair of trainers?',
              display: 'cards',
              options: [
                { code: 1, label: 'Online store' },
                { code: 2, label: 'Brand app' },
                { code: 3, label: 'High street shop' },
                { code: 4, label: 'Marketplace' },
              ],
            },
            {
              id: 'DISCOVER',
              type: 'multi',
              text: 'How did you find out about them?',
              options: [
                { code: 1, label: 'Social media' },
                { code: 2, label: 'Friends or family' },
                { code: 3, label: 'Search engine' },
                { code: 4, label: 'In the shop' },
                { code: 98, label: 'Other', anchor: true },
              ],
            },
          ],
        },
        {
          id: 'P2',
          questions: [
            { id: 'REBUY', type: 'single', text: 'Would you buy from the same place again?', options: likely5 },
            { id: 'WHY', type: 'open', text: 'Why do you say that?', multiline: true, required: false },
          ],
        },
      ],
    },
  },
  {
    key: 'event-feedback',
    name: 'Event feedback',
    category: 'Event',
    design: 'sunset',
    description: 'Attendee rating of sessions, venue and organisation, plus intent to attend next time.',
    features: ['Star rating', 'Rating grid', 'NPS'],
    definition: {
      schemaVersion: 1,
      title: 'Event feedback',
      welcome: 'Thanks for coming! Help us make the next event even better.',
      pages: [
        {
          id: 'P1',
          questions: [
            { id: 'OVERALL', type: 'scale', text: 'How would you rate the event overall?', min: 1, max: 5, display: 'stars' },
            {
              id: 'PARTS',
              type: 'grid',
              text: 'How satisfied were you with each part?',
              rows: [
                { id: 'talks', label: 'Talks and sessions' },
                { id: 'venue', label: 'Venue' },
                { id: 'food', label: 'Food and drink' },
                { id: 'network', label: 'Networking' },
              ],
              columns: sat5,
            },
          ],
        },
        {
          id: 'P2',
          questions: [
            { id: 'NPS', type: 'scale', text: 'How likely are you to recommend this event to a colleague?', nps: true },
            { id: 'NEXT', type: 'single', text: 'Will you come next year?', options: likely5 },
            { id: 'IDEAS', type: 'open', text: 'Which topics would you like next time?', multiline: true, required: false },
          ],
        },
      ],
    },
  },
  {
    key: 'website-feedback',
    name: 'Website and app feedback',
    category: 'Website & app',
    design: 'pocket',
    description: 'Short visit intercept: purpose of visit, task success, ease and what got in the way.',
    features: ['Task success', 'Branching', 'Mobile-first'],
    definition: {
      schemaVersion: 1,
      title: 'Website feedback',
      pages: [
        {
          id: 'P1',
          questions: [
            {
              id: 'PURPOSE',
              type: 'single',
              text: 'What did you come to do today?',
              options: [
                { code: 1, label: 'Buy something' },
                { code: 2, label: 'Find information' },
                { code: 3, label: 'Get help with an order' },
                { code: 98, label: 'Something else', anchor: true },
              ],
            },
            {
              id: 'DONE',
              type: 'single',
              text: 'Were you able to do it?',
              options: [
                { code: 1, label: 'Yes' },
                { code: 2, label: 'Partly' },
                { code: 3, label: 'No' },
              ],
            },
          ],
        },
        {
          id: 'P2',
          questions: [
            { id: 'BLOCKER', type: 'open', text: 'What got in the way?', multiline: true, condition: 'DONE >= 2', minLength: 3 },
            { id: 'EASE', type: 'scale', text: 'How easy is our site to use?', min: 1, max: 5, display: 'emoji' },
          ],
        },
      ],
    },
  },
  {
    key: 'course-evaluation',
    name: 'Course evaluation',
    category: 'Academic',
    design: 'academic',
    description: 'Student evaluation of a course and its teaching, with workload and open comments.',
    features: ['Agreement grid', 'Numeric', 'Open comments'],
    definition: {
      schemaVersion: 1,
      title: 'Course evaluation',
      welcome: 'Your answers are anonymous and help improve the course.',
      pages: [
        {
          id: 'P1',
          questions: [
            {
              id: 'TEACH',
              type: 'grid',
              text: 'How much do you agree with each statement?',
              rows: [
                { id: 'clear', label: 'The aims of the course were clear' },
                { id: 'engaging', label: 'Teaching was engaging' },
                { id: 'feedback', label: 'Feedback on my work was helpful' },
                { id: 'materials', label: 'Course materials were useful' },
              ],
              columns: agree5,
            },
            {
              id: 'HOURS',
              type: 'numeric',
              text: 'On average, how many hours a week did you spend on this course outside class?',
              min: 0,
              max: 80,
              unit: 'hours',
            },
          ],
        },
        {
          id: 'P2',
          questions: [
            { id: 'BEST', type: 'open', text: 'What was the best part of the course?', multiline: true, required: false },
            { id: 'CHANGE', type: 'open', text: 'What should change next year?', multiline: true, required: false },
          ],
        },
      ],
    },
  },
  {
    key: 'lead-generation',
    name: 'Lead generation form',
    category: 'Lead generation',
    design: 'chat',
    description: 'Qualify interest, capture contact details with validation and consent to be contacted.',
    features: ['Email and phone validation', 'Consent', 'Conversational design'],
    definition: {
      schemaVersion: 1,
      title: 'Get a personalised demo',
      welcome: 'Answer a few quick questions and we will tailor the demo to you.',
      thankYou: 'Thanks! Someone from our team will be in touch within one working day.',
      pages: [
        {
          id: 'P1',
          questions: [
            {
              id: 'NEED',
              type: 'multi',
              text: 'What are you looking for help with?',
              display: 'cards',
              options: [
                { code: 1, label: 'Collecting feedback' },
                { code: 2, label: 'Market research' },
                { code: 3, label: 'Employee surveys' },
                { code: 98, label: 'Something else', anchor: true },
              ],
            },
            {
              id: 'TIMING',
              type: 'single',
              text: 'When do you plan to start?',
              options: [
                { code: 1, label: 'This month' },
                { code: 2, label: 'In the next 3 months' },
                { code: 3, label: 'Just exploring' },
              ],
            },
          ],
        },
        {
          id: 'P2',
          questions: [
            { id: 'NAME', type: 'open', text: 'What is your name?', placeholder: 'Full name', minLength: 2, maxLength: 120 },
            {
              id: 'EMAIL',
              type: 'open',
              text: 'What is your work email?',
              format: 'email',
              placeholder: 'name@company.com',
              requiredMessage: 'We need an email address to send you the demo.',
            },
            { id: 'PHONE', type: 'open', text: 'Phone number (optional)', format: 'phone', required: false },
            {
              id: 'OPTIN',
              type: 'multi',
              text: 'Contact permission',
              catalogType: 'consent',
              options: [{ code: 1, label: 'I agree to be contacted about this request.' }],
              requiredMessage: 'Please tick the box so we can contact you.',
            },
          ],
        },
      ],
      variables: [{ id: 'HOT_LEAD', label: 'Starting this month', expr: 'TIMING == 1' }],
    },
  },
  {
    key: 'cx-journey',
    name: 'Customer experience journey',
    category: 'Customer experience',
    design: 'cardStack',
    description: 'Touchpoint-by-touchpoint experience across the customer journey, with effort and loyalty.',
    features: ['Carry forward', 'Conditional questions', 'Customer effort', 'NPS'],
    definition: {
      schemaVersion: 1,
      title: 'Customer experience',
      pages: [
        {
          id: 'P1',
          questions: [
            {
              id: 'TOUCH',
              type: 'multi',
              text: 'Which of these did you use in the last 6 months?',
              options: [
                { code: 1, label: 'Website' },
                { code: 2, label: 'Mobile app' },
                { code: 3, label: 'Phone support' },
                { code: 4, label: 'Live chat' },
                { code: 5, label: 'Store visit' },
              ],
            },
          ],
        },
        {
          id: 'P2',
          questions: [
            {
              id: 'RATE_WEB',
              type: 'scale',
              text: 'How would you rate your experience with: Website?',
              min: 1,
              max: 5,
              display: 'stars',
              condition: 'selected(TOUCH, 1)',
            },
            {
              id: 'RATE_APP',
              type: 'scale',
              text: 'How would you rate your experience with: Mobile app?',
              min: 1,
              max: 5,
              display: 'stars',
              condition: 'selected(TOUCH, 2)',
            },
            {
              id: 'RATE_PHONE',
              type: 'scale',
              text: 'How would you rate your experience with: Phone support?',
              min: 1,
              max: 5,
              display: 'stars',
              condition: 'selected(TOUCH, 3)',
            },
            {
              id: 'RATE_CHAT',
              type: 'scale',
              text: 'How would you rate your experience with: Live chat?',
              min: 1,
              max: 5,
              display: 'stars',
              condition: 'selected(TOUCH, 4)',
            },
            {
              id: 'RATE_STORE',
              type: 'scale',
              text: 'How would you rate your experience with: Store visit?',
              min: 1,
              max: 5,
              display: 'stars',
              condition: 'selected(TOUCH, 5)',
            },
            {
              id: 'EFFORT',
              type: 'scale',
              text: 'Overall, how easy is it to deal with us?',
              min: 1,
              max: 7,
              minLabel: 'Very difficult',
              maxLabel: 'Very easy',
            },
            { id: 'NPS', type: 'scale', text: 'How likely are you to recommend us?', nps: true },
          ],
        },
      ],
    },
  },
  {
    key: 'retail-store',
    name: 'Retail store visit',
    category: 'Retail',
    design: 'retail',
    description: 'In-store experience: what was bought, availability, checkout, staff and basket size.',
    features: ['Availability check', 'Numeric', 'Star rating'],
    definition: {
      schemaVersion: 1,
      title: 'Store visit',
      pages: [
        {
          id: 'P1',
          questions: [
            {
              id: 'FOUND',
              type: 'single',
              text: 'Did you find everything you came for?',
              options: [
                { code: 1, label: 'Yes, everything' },
                { code: 2, label: 'Most things' },
                { code: 3, label: 'No' },
              ],
            },
            { id: 'MISSING', type: 'open', text: 'What could you not find?', condition: 'FOUND >= 2', required: false },
            { id: 'SPEND', type: 'numeric', text: 'About how much did you spend?', min: 0, max: 5000, integer: false, unit: 'GBP' },
          ],
        },
        {
          id: 'P2',
          questions: [
            {
              id: 'STORE',
              type: 'grid',
              text: 'How would you rate the store on…',
              rows: [
                { id: 'clean', label: 'Cleanliness' },
                { id: 'staff', label: 'Helpful staff' },
                { id: 'queue', label: 'Checkout queue' },
                { id: 'prices', label: 'Prices' },
              ],
              columns: sat5,
            },
            { id: 'OVERALL', type: 'scale', text: 'Overall rating of your visit', min: 1, max: 5, display: 'stars' },
          ],
        },
      ],
    },
  },
  {
    key: 'opinion-poll',
    name: 'Opinion poll',
    category: 'Opinion poll',
    design: 'focusBold',
    description: 'A quick one-question-at-a-time poll with demographics for weighting.',
    features: ['One question at a time', 'Demographics', 'Prefer not to say'],
    definition: {
      schemaVersion: 1,
      title: 'Quick poll',
      pages: [
        {
          id: 'P1',
          questions: [
            {
              id: 'VIEW',
              type: 'single',
              text: 'Should our town build a new public library?',
              options: [
                { code: 1, label: 'Yes' },
                { code: 2, label: 'No' },
                { code: 3, label: 'Not sure' },
              ],
            },
            {
              id: 'STRENGTH',
              type: 'scale',
              text: 'How strongly do you feel about it?',
              min: 1,
              max: 5,
              minLabel: 'Not strongly',
              maxLabel: 'Very strongly',
              condition: 'VIEW <= 2',
            },
          ],
        },
        {
          id: 'P2',
          questions: [
            { id: 'AGE', type: 'single', text: 'How old are you?', options: ages },
            {
              id: 'AREA',
              type: 'single',
              text: 'Where do you live?',
              options: [
                { code: 1, label: 'Town centre' },
                { code: 2, label: 'Suburbs' },
                { code: 3, label: 'Outside town' },
                { code: 9, label: 'Prefer not to say', anchor: true },
              ],
            },
          ],
        },
      ],
      terminations: [{ id: 'T_AGE', condition: 'AGE == 1', status: 'terminate', label: 'Under 18' }],
    },
  },
];
