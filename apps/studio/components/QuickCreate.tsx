'use client';
/**
 * Kunal 2026-12-30: a + button in the top bar. It opens a small menu with "New survey"; that opens the same
 * Create survey dialog as All surveys › New survey, which makes the draft and takes you to its Build page.
 */
import { useEffect, useId, useRef, useState } from 'react';
import { ClipboardList, Plus } from 'lucide-react';
import type { Me } from '@/lib/api';
import { can } from '@/lib/permissions';
import { CreateSurveyDialog } from '@/components/neon/CreateSurvey';

export function QuickCreate({ me }: { me: Me }) {
  const [open, setOpen] = useState(false);
  const [dialog, setDialog] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (me.role === 'INTERVIEWER' || !can(me, 'survey.create')) return null;
  return (
    <div className="nx-quick-create" ref={root}>
      <button
        ref={trigger}
        type="button"
        className="nx-icon-btn nx-quick-create-btn"
        aria-label="Create new"
        aria-expanded={open}
        aria-controls={panelId}
        title="Create new"
        data-testid="quick-create"
        onClick={() => setOpen((v) => !v)}
      >
        <Plus size={18} aria-hidden="true" />
      </button>
      {open ? (
        <div id={panelId} className="q-theme-panel nx-quick-create-panel" role="menu" aria-label="Create new">
          <button
            type="button"
            role="menuitem"
            className="nx-text-btn nx-profile-item"
            data-testid="quick-new-survey"
            onClick={() => {
              setOpen(false);
              setDialog(true);
            }}
          >
            <ClipboardList size={15} aria-hidden="true" /> New survey
          </button>
        </div>
      ) : null}
      <CreateSurveyDialog open={dialog} mode="blank" onClose={() => setDialog(false)} />
    </div>
  );
}
