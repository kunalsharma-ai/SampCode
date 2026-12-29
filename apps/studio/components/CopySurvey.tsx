'use client';
/**
 * Copy survey (Kunal, 2026-12-26): one button on every survey that copies its design only (pages, questions,
 * logic, quotas, welcome page, languages and theme) into a new draft. No sample, vendors, data, launch type
 * (phone app / CAPI) or publishing comes along. The server does the copy: POST /surveys/:id/duplicate.
 */
import { useEffect, useId, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { CopyPlus } from 'lucide-react';
import { api } from '@/lib/api';
import { ErrorNote } from './Shell';
import { InfoTip } from './neon/InfoTip';

export function CopySurveyButton({
  survey,
  className,
  beforeCopy,
  iconOnly,
}: {
  survey: { id: string; name: string };
  className?: string;
  /** Runs before the copy, e.g. saving unsaved builder edits so the copy has them. */
  beforeCopy?: () => Promise<unknown>;
  /** Icon only, with the hint shown on mouse hover (survey top bar, Kunal 2026-12-28). */
  iconOnly?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const hint = 'Copy survey (design only, no sample or launch type)';
  return (
    <>
      <button
        type="button"
        className={iconOnly ? `icon ${className ?? ''}`.trim() : className}
        title={iconOnly ? undefined : hint}
        data-tip={iconOnly ? 'Copy survey (design only)' : undefined}
        aria-label={`Copy survey ${survey.name}`}
        data-testid="copy-survey"
        onClick={() => setOpen(true)}
      >
        <CopyPlus size={iconOnly ? 15 : 14} aria-hidden="true" />
        {iconOnly ? null : ' Copy'}
      </button>
      {open ? <CopySurveyDialog survey={survey} beforeCopy={beforeCopy} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

export function CopySurveyDialog({
  survey,
  beforeCopy,
  onClose,
}: {
  survey: { id: string; name: string };
  beforeCopy?: () => Promise<unknown>;
  onClose: () => void;
}) {
  const router = useRouter();
  const titleId = useId();
  const [name, setName] = useState(`${survey.name} (copy)`.slice(0, 200));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    input.current?.select();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function copy() {
    setBusy(true);
    setError(null);
    try {
      await beforeCopy?.();
      const c = await api<{ id: string }>(`/surveys/${survey.id}/duplicate`, { body: { name: name.trim() || undefined } });
      router.push(`/surveys/${c.id}`);
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  }

  return (
    <div className="nx-modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="nx-modal panel stack"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid="copy-survey-dialog"
        onSubmit={(e) => {
          e.preventDefault();
          void copy();
        }}
      >
        <h2 id={titleId}>
          <CopyPlus size={18} aria-hidden="true" /> Copy survey
          <InfoTip k="section.copySurvey" />
        </h2>
        <label className="field">
          Name of the copy
          <input ref={input} value={name} maxLength={200} onChange={(e) => setName(e.target.value)} required />
        </label>
        <div className="sc-copy-lists">
          <div>
            <strong className="small">Copied (survey design)</strong>
            <ul className="small">
              <li>All pages (sections) and questions</li>
              <li>Logic, quotas, variables and terminations</li>
              <li>Welcome page and thank-you text</li>
              <li>Languages, theme and survey settings</li>
            </ul>
          </div>
          <div>
            <strong className="small">Left out (sample and launch)</strong>
            <ul className="small muted">
              <li>Respondents and data</li>
              <li>Vendors, end links and completes target</li>
              <li>Launch type: phone app and CAPI settings</li>
              <li>Password, schedule and publishing (starts as a draft)</li>
            </ul>
          </div>
        </div>
        <ErrorNote error={error} />
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={busy || !name.trim()}>
            {busy ? 'Copying…' : 'Copy survey'}
          </button>
        </div>
      </form>
    </div>
  );
}
