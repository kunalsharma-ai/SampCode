import { useState } from 'react';
import { View } from 'react-native';
import { Stack } from 'expo-router';
import { Gate } from '@/components/gate';
import { Async, Button, Card, ErrorNote, Field, H2, List, Pill, Row, Screen, Segmented, T } from '@/components/ui';
import { useAction, useApi } from '@/lib/use-api';
import { useSession } from '@/lib/session';

type Role = 'ADMIN' | 'PROGRAMMER' | 'VIEWER' | 'INTERVIEWER';
interface Member {
  id: string;
  name: string;
  email: string;
  role: Role;
  /** ADR 0089/0090: a programmer marked as sales person shows as the "Sales person" role. */
  salesPerson?: boolean;
  disabledAt: string | null;
}
/** ADR 0091: the role as picked here; SALES = a programmer marked as sales person (as on the studio's Users & permissions). */
type Pick = Role | 'SALES';
const ROLES: Array<{ key: Pick; label: string }> = [
  { key: 'ADMIN', label: 'Admin' },
  { key: 'PROGRAMMER', label: 'Programmer' },
  { key: 'SALES', label: 'Sales person' },
  { key: 'VIEWER', label: 'Viewer' },
  { key: 'INTERVIEWER', label: 'Interviewer' },
];
const LABEL = Object.fromEntries(ROLES.map((r) => [r.key, r.label.toLowerCase()])) as Record<Pick, string>;
const pickOf = (m: Member): Pick => (m.salesPerson && m.role === 'PROGRAMMER' ? 'SALES' : m.role);
const roleOf = (p: Pick): Role => (p === 'SALES' ? 'PROGRAMMER' : p);
/**
 * The sales person pages a new sales person starts with (same as the studio's "Sales person pages"): dashboard,
 * surveys and analysis to look at, clients on Companies, invoices and Reports. Change them in the studio.
 */
const SALES_ACCESS = {
  dashboard: ['view'],
  surveys: ['view'],
  launch: [],
  vendors: [],
  phone: [],
  fieldwork: [],
  analysis: ['view'],
  exports: [],
  reportal: [],
  invoices: ['view'],
  companies: ['view', 'edit'],
  library: [],
  automation: [],
  reports: ['view'],
  api_keys: [],
};
/** The PATCH or POST body for a pick: a sales person is a programmer marked as sales person. */
const roleBody = (p: Pick, from?: Pick) => ({
  role: roleOf(p),
  salesPerson: p === 'SALES',
  ...(p === 'SALES' && from !== 'SALES' ? { access: SALES_ACCESS } : {}),
});

export default function Team() {
  return (
    <>
      <Stack.Screen options={{ title: 'Team' }} />
      <Gate feature="team">
        <TeamBody />
      </Gate>
    </>
  );
}

function TeamBody() {
  const { api, member: me } = useSession();
  const q = useApi<Member[]>('/users');
  const [open, setOpen] = useState<string | null>(null);
  const [form, setForm] = useState({ name: '', email: '', password: '', role: 'VIEWER' as Pick });
  const a = useAction();
  // ADR 0076: a role change waits until the admin confirms it with their own password.
  const [pending, setPending] = useState<{ id: string; role: Pick } | null>(null);
  const [pw, setPw] = useState('');
  const confirmRole = (m: Member, role: Pick) =>
    a.run(async () => {
      await api.patch(`/users/${m.id}`, { ...roleBody(role, pickOf(m)), currentPassword: pw });
      setPending(null);
      setPw('');
      await q.reload();
    });
  const update = (m: Member, body: Record<string, unknown>) =>
    a.run(async () => (await api.patch(`/users/${m.id}`, body), await q.reload()));
  const add = () =>
    a.run(async () => {
      const { role, ...rest } = form;
      await api.post('/users', { ...rest, ...roleBody(role) });
      setForm({ name: '', email: '', password: '', role: 'VIEWER' });
      await q.reload();
    });
  if (me?.role !== 'ADMIN')
    return (
      <Screen>
        <T muted>Only organization admins manage the team.</T>
      </Screen>
    );
  return (
    <Screen refreshing={q.loading} onRefresh={q.reload}>
      {a.error ? <ErrorNote message={a.error} /> : null}
      <Async q={q}>
        {(list) => (
          <List
            items={list}
            empty="No members."
            render={(m) => (
              <View>
                <Row
                  title={m.name}
                  subtitle={m.email}
                  right={<Pill label={m.disabledAt ? 'disabled' : LABEL[pickOf(m)]} tone={m.disabledAt ? 'danger' : undefined} />}
                  onPress={m.id === me.id ? undefined : () => setOpen(open === m.id ? null : m.id)}
                />
                {open === m.id ? (
                  <View style={{ gap: 8, paddingBottom: 12 }}>
                    <Segmented
                      value={pending?.id === m.id ? pending.role : pickOf(m)}
                      onChange={(role) => {
                        setPw('');
                        setPending(role === pickOf(m) ? null : { id: m.id, role });
                      }}
                      options={ROLES}
                    />
                    {pending?.id === m.id ? (
                      <Card>
                        <T>
                          Change {m.name} from {LABEL[pickOf(m)]} to {LABEL[pending.role]}?
                          {pending.role === 'SALES' ? ' Their permissions are set to the sales person pages.' : ''} Enter your own password
                          to confirm.
                        </T>
                        <Field label="Your current password" value={pw} onChangeText={setPw} secureTextEntry autoCapitalize="none" />
                        <View style={{ flexDirection: 'row', gap: 8 }}>
                          <Button small kind="secondary" title="Cancel" onPress={() => (setPending(null), setPw(''))} />
                          <Button small title="Change role" disabled={!pw} onPress={() => void confirmRole(m, pending.role)} />
                        </View>
                      </Card>
                    ) : null}
                    <Button
                      small
                      kind={m.disabledAt ? 'secondary' : 'danger'}
                      title={m.disabledAt ? 'Enable sign-in' : 'Disable sign-in'}
                      onPress={() => void update(m, { disabled: !m.disabledAt })}
                    />
                  </View>
                ) : null}
              </View>
            )}
          />
        )}
      </Async>
      <H2 help="h.addMember">Add a member</H2>
      <Card>
        <Field label="Name" value={form.name} onChangeText={(name) => setForm({ ...form, name })} />
        <Field
          label="Email"
          value={form.email}
          onChangeText={(email) => setForm({ ...form, email })}
          autoCapitalize="none"
          keyboardType="email-address"
        />
        <Field
          label="First password (10+ characters)"
          value={form.password}
          onChangeText={(password) => setForm({ ...form, password })}
          secureTextEntry
        />
        <Segmented value={form.role} onChange={(role) => setForm({ ...form, role })} options={ROLES} />
        <Button
          title="Add member"
          icon="person-add-outline"
          onPress={() => void add()}
          busy={a.busy}
          disabled={!form.name || !form.email || form.password.length < 10}
        />
      </Card>
    </Screen>
  );
}
