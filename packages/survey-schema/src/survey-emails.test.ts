import { describe, expect, it } from 'vitest';
import {
  SURVEY_EMAIL_KINDS,
  defaultSurveyEmail,
  reminderKind,
  renderSurveyEmail,
  surveyEmailBrand,
  surveyEmailProblems,
  surveyEmailTemplate,
} from './survey-emails.js';

const t2o = surveyEmailBrand('t2o', 'consumer', 'https://survey.example.com');

describe('survey emails', () => {
  it('every built-in template renders without leftover variables or problems', () => {
    for (const brand of ['t2o', 'mfr', 'mho', 'none'] as const)
      for (const kind of SURVEY_EMAIL_KINDS) {
        const t = defaultSurveyEmail(brand, kind);
        expect(surveyEmailProblems(t, kind)).toEqual([]);
        const r = renderSurveyEmail(
          t,
          kind,
          surveyEmailBrand(brand, undefined, 'https://x.example'),
          {},
          { link: 'https://x.example/s/1', unsubscribeUrl: 'https://x.example/u/1' },
        );
        expect(r.html).not.toMatch(/\{\{/);
        expect(r.text).not.toMatch(/\{\{/);
        expect(r.subject).not.toMatch(/\{\{/);
      }
  });

  it('uses the panel logo, colours and support email', () => {
    const r = renderSurveyEmail(
      defaultSurveyEmail('t2o', 'invitation'),
      'invitation',
      t2o,
      { first_name: 'Alex', survey_title: 'EV study', minutes: 8 },
      { link: 'https://survey.example.com/s/abc?uid=1' },
    );
    expect(r.html).toContain('https://survey.example.com/survey-brands/t2o-logo.png');
    expect(r.html).toContain('#1f5bff');
    expect(r.html).toContain('support@turn2opinion.com');
    expect(r.html).toContain('about 8 minutes');
    expect(r.subject).toBe('Alex, a new survey is waiting for you');
    expect(r.text).toContain('Start the survey: https://survey.example.com/s/abc?uid=1');
  });

  it('drops paragraphs whose optional variable is empty, and falls back for required ones', () => {
    const r = renderSurveyEmail(defaultSurveyEmail('t2o', 'invitation'), 'invitation', t2o, {}, { link: 'https://x.example/s' });
    expect(r.html).not.toContain('minutes');
    expect(r.html).not.toContain('Reward');
    expect(r.html).not.toContain('closes on');
    expect(r.html).toContain('Hi there,');
    expect(r.html).toContain('our survey');
  });

  it('escapes every value and template text, and only allows http(s) links', () => {
    const t = { ...defaultSurveyEmail('mho', 'custom'), body: 'Hi {{first_name}} <b>bold</b>' };
    expect(surveyEmailProblems(t, 'custom')).toContain('Write plain text: HTML tags are shown as text, not used.');
    const r = renderSurveyEmail(
      t,
      'custom',
      surveyEmailBrand('mho', 'hcp', 'https://x.example'),
      { first_name: '<script>alert(1)</script>' },
      { link: 'javascript:alert(1)', unsubscribeUrl: 'data:text/html,x' },
    );
    expect(r.html).not.toContain('<script>');
    expect(r.html).toContain('&lt;script&gt;');
    expect(r.html).toContain('&lt;b&gt;bold&lt;/b&gt;');
    expect(r.html).not.toContain('javascript:');
    expect(r.html).not.toContain('data:text');
  });

  it('flags unknown variables and a missing button where the link goes', () => {
    const t = { ...defaultSurveyEmail('mfr', 'invitation'), subject: 'Hi {{name}}', button: '' };
    expect(surveyEmailProblems(t, 'invitation')).toEqual([
      'Unknown variable {{name}} in subject.',
      'Add button text: this email carries the survey link.',
    ]);
  });

  it('saved templates win; broken saved ones fall back to the built-in one', () => {
    const mine = { ...defaultSurveyEmail('mfr', 'completion'), subject: 'Thanks!' };
    expect(surveyEmailTemplate({ mfr: { completion: mine } }, 'mfr', 'completion').subject).toBe('Thanks!');
    expect(surveyEmailTemplate({ mfr: { completion: { subject: '' } as never } }, 'mfr', 'completion').subject).toContain('Thank you');
    expect(surveyEmailTemplate({}, 'mfr', 'completion').subject).toContain('Thank you');
  });

  it('picks reminder templates: the last reminder is the final one', () => {
    expect([1, 2, 3].map((n) => reminderKind(n, 3))).toEqual(['reminder_1', 'reminder_2', 'final_reminder']);
    expect(reminderKind(1, 1)).toBe('final_reminder');
    expect([1, 2].map((n) => reminderKind(n, 2))).toEqual(['reminder_1', 'final_reminder']);
  });
});
