'use client';
/** Console roles in plain words, and the form part that picks one. The rules are in the API (console-permissions.ts). */
import type { ConsoleAdmin, ConsolePermission } from '@/lib/console';

export type Role = ConsoleAdmin['role'];

export const ROLE_LABEL: Record<Role, string> = {
  OWNER: 'Owner',
  ADMIN: 'Administrator',
  SUPPORT: 'Support',
  VIEWER: 'Viewer',
  CUSTOM: 'Custom',
};

export const ROLE_HINT: Record<Role, string> = {
  OWNER: 'Everything, including Console admins and sign-in rules.',
  ADMIN: 'Everything except Console admins and sign-in rules.',
  SUPPORT: 'Sees clients and users, and answers the support inbox.',
  VIEWER: 'Sees everything an administrator sees, and changes nothing.',
  CUSTOM: 'Only what you tick below.',
};

const AREAS: Array<{ key: 'clients' | 'users' | 'plans' | 'support' | 'settings'; label: string; manage: string }> = [
  { key: 'clients', label: 'Organizations', manage: 'Register, change, suspend' },
  { key: 'users', label: 'Users', manage: 'Add, disable, reset passwords' },
  { key: 'plans', label: 'Plans and billing', manage: 'Change plans' },
  { key: 'support', label: 'Support inbox', manage: 'Answer and close' },
  { key: 'settings', label: 'Email, integrations, website, automation', manage: 'Change settings' },
];

export function RolePicker({
  role,
  permissions,
  onChange,
  disabled,
}: {
  role: Role;
  permissions: ConsolePermission[];
  onChange: (role: Role, permissions: ConsolePermission[]) => void;
  disabled?: boolean;
}) {
  const has = (p: ConsolePermission) => permissions.includes(p);
  const toggle = (p: ConsolePermission, on: boolean) => {
    const next = new Set(permissions);
    if (on) next.add(p);
    else next.delete(p);
    // Changing something needs seeing it.
    if (on && p.endsWith('.manage')) next.add(p.replace('.manage', '.view') as ConsolePermission);
    if (!on && p.endsWith('.view')) next.delete(p.replace('.view', '.manage') as ConsolePermission);
    onChange(role, [...next]);
  };
  return (
    <fieldset className="cs-roles" disabled={disabled}>
      <legend>Role</legend>
      <div className="cs-role-grid">
        {(Object.keys(ROLE_LABEL) as Role[]).map((r) => (
          <label key={r} className={`cs-role${role === r ? ' on' : ''}`}>
            <input type="radio" name="console-role" checked={role === r} onChange={() => onChange(r, permissions)} />
            <span>
              <strong>{ROLE_LABEL[r]}</strong>
              <span className="muted small">{ROLE_HINT[r]}</span>
            </span>
          </label>
        ))}
      </div>
      {role === 'CUSTOM' ? (
        <div className="scroll-x">
          <table className="data small" data-testid="custom-permissions">
            <thead>
              <tr>
                <th>Area</th>
                <th>Look</th>
                <th>Change</th>
              </tr>
            </thead>
            <tbody>
              {AREAS.map((a) => (
                <tr key={a.key}>
                  <td>
                    {a.label}
                    <div className="muted">{a.manage}</div>
                  </td>
                  {(['view', 'manage'] as const).map((k) => (
                    <td key={k}>
                      <input
                        type="checkbox"
                        aria-label={`${a.label}: ${k === 'view' ? 'look' : 'change'}`}
                        checked={has(`${a.key}.${k}`)}
                        onChange={(e) => toggle(`${a.key}.${k}`, e.target.checked)}
                      />
                    </td>
                  ))}
                </tr>
              ))}
              <tr>
                <td>Audit log</td>
                <td>
                  <input
                    type="checkbox"
                    aria-label="Audit log: look"
                    checked={has('audit.view')}
                    onChange={(e) => toggle('audit.view', e.target.checked)}
                  />
                </td>
                <td />
              </tr>
            </tbody>
          </table>
          {has('settings.manage') ? (
            <p className="muted small">
              Give &ldquo;change settings&rdquo; only to people you trust fully: password links are sent through the mail server set there.
            </p>
          ) : null}
        </div>
      ) : null}
    </fieldset>
  );
}
