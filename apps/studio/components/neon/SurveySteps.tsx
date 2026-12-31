'use client';
/**
 * Survey step bar (Kunal 2026-12-31, Concept A): the five stages of a survey in plain words above the section
 * tabs. A stage opens its first tab that the survey shows right now; every tab stays in the tab row below,
 * so nothing is removed. Tab visibility rules are untouched: the caller passes only the tabs it shows.
 */
import { Check } from 'lucide-react';

const STEPS = [
  {
    id: 'build',
    label: 'Build',
    tabs: ['build', 'json', 'code', 'assist', 'design', 'languages'],
    tip: 'Write the questions and set how the survey looks. Developers can also edit JSON or code here.',
  },
  { id: 'test', label: 'Test', tabs: ['qa'], tip: 'Try the survey like a respondent and run the checks before anyone sees it.' },
  {
    id: 'launch',
    label: 'Launch',
    tabs: ['share', 'distribute', 'capi', 'security'],
    tip: 'Get the survey links, send invitations or phone interviewers, and set entry checks.',
  },
  { id: 'vendors', label: 'Vendors', tabs: ['vendors'], tip: 'Panel companies send respondents. Add each one and copy their unique link.' },
  {
    id: 'results',
    label: 'Results',
    tabs: ['results', 'quality', 'analysis', 'invoice'],
    tip: 'See quotas, answers, charts and downloads, and make the invoice at the end.',
  },
] as const;

export function SurveySteps({ tab, shown, onGo }: { tab: string; shown: readonly string[]; onGo: (tab: string) => void }) {
  const steps = STEPS.map((s) => ({ ...s, first: s.tabs.find((t) => shown.includes(t)) })).filter((s) => s.first);
  const at = steps.findIndex((s) => (s.tabs as readonly string[]).includes(tab));
  const current = at >= 0 ? steps[at] : undefined;
  return (
    <nav className="au-steps" aria-label="Survey steps" data-testid="survey-steps">
      <ol>
        {steps.map((s, i) => (
          <li key={s.id} className={i === at ? 'now' : at >= 0 && i < at ? 'done' : ''}>
            <button type="button" aria-current={i === at ? 'step' : undefined} onClick={() => onGo(s.first as string)}>
              <span className="au-steps-dot" aria-hidden="true">
                {at >= 0 && i < at ? <Check size={14} /> : i + 1}
              </span>
              {s.label}
            </button>
          </li>
        ))}
      </ol>
      {current ? (
        <p className="au-steps-tip">
          <strong>In plain words:</strong> {current.tip}
        </p>
      ) : null}
    </nav>
  );
}
