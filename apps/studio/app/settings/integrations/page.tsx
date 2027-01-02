'use client';
/**
 * Settings > Integrations: the platform operator's administrators paste keys, test the connection and
 * turn each provider on or off. This is the only place API keys are set (ADR 0043): they are stored
 * encrypted in the database, never in the server's environment. Secrets are never shown again (only
 * their last four characters). Every change and test is in the audit log. The SampCode Console shows the same cards.
 */
import Link from 'next/link';
import { Plug } from 'lucide-react';
import { useMe } from '@/lib/useMe';
import { Shell } from '@/components/Shell';
import { PageHeader } from '@/components/neon/PageHeader';
import { SettingsNav } from '@/components/SettingsNav';
import { IntegrationsSetup } from '@/components/super-admin/IntegrationsSetup';

export default function IntegrationsPage() {
  const me = useMe();

  if (me && !me.canManageIntegrations) {
    return (
      <Shell>
        <PageHeader icon={Plug} tone={2} title="Integrations" help="page.integrations" />
        <SettingsNav />
        <p className="muted">
          Integrations are managed by the administrators of the organization that runs this installation. Your organization&apos;s own
          single sign-on, SCIM, webhooks and API keys are on the <Link href="/settings">settings page</Link>.
        </p>
      </Shell>
    );
  }

  return (
    <Shell>
      <PageHeader icon={Plug} tone={2} title="Integrations" help="page.integrations">
        Connect the services SampCode uses for every organization on this installation. Paste a key, test the connection, then turn it on.
        Keys are stored encrypted in the database and are never shown again; every change and test is recorded in the{' '}
        <Link href="/settings/audit">operation log</Link>. No API key goes in a server file.
      </PageHeader>
      <SettingsNav />
      {me ? <IntegrationsSetup /> : null}
    </Shell>
  );
}
