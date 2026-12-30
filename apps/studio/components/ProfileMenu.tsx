'use client';
/**
 * Kunal 2026-12-30: the plan card, My account and the sign-out buttons live under the profile icon at the
 * top right (they used to fill the bottom of the left menu). Click the icon to open; click outside, press
 * Escape, pick an entry or change page to close.
 * Kunal 2026-12-30: "Settings" sits right under My account and opens the same page as the left menu's Settings.
 */
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, LogOut, MonitorSmartphone, Settings, Sparkles, UserRound } from 'lucide-react';
import { api, hasFeature, type Me } from '@/lib/api';
import { useConfirm } from '@/components/neon/ConfirmDialog';

interface PlanSummary {
  plan: { name: string };
  limits: { completesPerMonth: number | null };
  usage: { completesThisMonth: number };
}

/** The organization's plan and this month's completes, from GET /api/plan. */
function PlanCard({ me, onNavigate }: { me: Me; onNavigate: () => void }) {
  const [plan, setPlan] = useState<PlanSummary | null>(null);
  useEffect(() => {
    // Interviewers and viewers (ADR 0080) do not see the organization's plan.
    if (me.role === 'INTERVIEWER' || me.role === 'VIEWER') return;
    void api<PlanSummary>('/plan').then(setPlan, () => undefined);
  }, [me.role]);
  if (!plan) return null;
  const limit = plan.limits.completesPerMonth;
  const used = plan.usage.completesThisMonth;
  const pct = limit ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  return (
    <div className="nx-plan" data-testid="plan-card">
      <div className="nx-plan-title">
        <Sparkles size={15} aria-hidden="true" /> SampCode {plan.plan.name}
      </div>
      <div className="small muted">
        {used.toLocaleString()} completes this month{limit ? ` of ${limit.toLocaleString()}` : ' (unlimited)'}
      </div>
      {limit ? (
        <div className="nx-meter" role="progressbar" aria-label="Completes this month" aria-valuenow={pct}>
          <div style={{ width: `${pct}%` }} />
        </div>
      ) : null}
      {me.role === 'ADMIN' ? (
        <Link href="/settings#billing" className="nx-plan-link" onClick={onNavigate}>
          Manage plan
        </Link>
      ) : null}
    </div>
  );
}

/** Same target as the left menu's Settings entry (Shell.tsx navFor): organization settings for admins, else Application view settings. */
const settingsHref = (me: Me) => (me.role === 'ADMIN' && hasFeature(me, 'settings') ? '/settings' : '/settings/appearance');

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');

export function ProfileMenu({ me }: { me: Me }) {
  const confirm = useConfirm();
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const close = () => setOpen(false);

  useEffect(() => setOpen(false), [path]);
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

  return (
    <div className="nx-profile" ref={root}>
      <button
        ref={trigger}
        type="button"
        className="nx-user"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={`Profile and plan: ${me.name}`}
        title={`${me.name} · ${me.email}`}
        data-testid="profile-menu"
        onClick={() => setOpen((v) => !v)}
      >
        <span className="nx-avatar" aria-hidden="true">
          {initials(me.name)}
        </span>
        <span className="nx-user-text">
          <strong>
            {me.name} · {me.role.toLowerCase()}
          </strong>
          <span className="muted small">{me.tenant.name}</span>
        </span>
        <ChevronDown size={14} aria-hidden="true" className="nx-profile-chevron" />
      </button>
      {open ? (
        <div
          id={panelId}
          className="q-theme-panel nx-profile-panel"
          role="dialog"
          aria-label="Profile and plan"
          data-testid="profile-panel"
        >
          <div className="nx-profile-who">
            <strong>{me.name}</strong>
            <span className="muted small">{me.email}</span>
            <span className="muted small">
              {me.tenant.name} · {me.role.toLowerCase()}
            </span>
          </div>
          <PlanCard me={me} onNavigate={close} />
          <div className="nx-account">
            <Link href="/account" className="nx-text-btn nx-profile-item" data-testid="my-account" onClick={close}>
              <UserRound size={14} aria-hidden="true" /> My account
            </Link>
            <Link href={settingsHref(me)} className="nx-text-btn nx-profile-item" data-testid="profile-settings" onClick={close}>
              <Settings size={14} aria-hidden="true" /> Settings
            </Link>
            <button
              type="button"
              className="nx-text-btn nx-profile-item nx-sign-out"
              onClick={async () => {
                await api('/auth/logout', { method: 'POST' });
                window.location.href = '/login';
              }}
            >
              <LogOut size={14} aria-hidden="true" /> Sign out
            </button>
            <button
              type="button"
              className="nx-text-btn nx-profile-item"
              title="Ends your sessions on every computer and phone"
              data-testid="sign-out-everywhere"
              onClick={async () => {
                close();
                if (
                  !(await confirm({
                    title: 'Sign out on every device?',
                    message: 'This includes this one.',
                    confirmLabel: 'Sign out everywhere',
                    tone: 'danger',
                  }))
                )
                  return;
                await api('/auth/logout-all', { method: 'POST' });
                window.location.href = '/login';
              }}
            >
              <MonitorSmartphone size={14} aria-hidden="true" /> Sign out everywhere
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
