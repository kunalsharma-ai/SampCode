'use client';
/** Console: paste keys, test and turn platform integrations on or off. The same cards as the studio's Settings. */
import { IntegrationsSetup } from '@/components/super-admin/IntegrationsSetup';
import { SuperAdminFrame } from '@/components/super-admin/SuperAdminFrame';
import { Allowed } from '@/lib/console';

export default function ConsoleIntegrationsSetup() {
  return (
    <SuperAdminFrame
      title="Set up integrations"
      help="page.integrations"
      intro="Keys are stored encrypted and never shown again. Every change and test is in the audit log."
    >
      <Allowed to="settings.manage">
        <IntegrationsSetup />
      </Allowed>
    </SuperAdminFrame>
  );
}
