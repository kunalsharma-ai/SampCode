import { useEffect, useState } from 'react';
import { Linking, Platform, View } from 'react-native';
import { Stack } from 'expo-router';
import { WebView } from 'react-native-webview';
import * as WebBrowser from 'expo-web-browser';
import { Gate } from '@/components/gate';
import { Async, Button, Card, Empty, ErrorNote, Field, H2, KV, List, Pill, Row, Screen, Segmented, T, when } from '@/components/ui';
import { useAction, useApi } from '@/lib/use-api';
import { useSession } from '@/lib/session';
import { usePalette } from '@/lib/theme';
import { CALLBACK, type CallbackKey } from '@/lib/callbacks';

interface PhoneSurvey {
  id: string;
  name: string;
  status: string;
  live: boolean;
  myCallsToday: number;
  myCallbacks: number;
  recordCalls: boolean;
}
interface MyCall {
  id: string;
  name: string | null;
  code: string;
  phoneHint: string;
  state: 'in_call' | 'interviewed' | 'callback' | 'retry' | 'closed';
  lastDisposition: string | null;
  nextCallAt: string | null;
  updatedAt: string;
  recording: { status: string; url: string | null } | null;
}
interface OpenCall {
  id: string;
  code: string;
  name: string | null;
  phone: string | null;
  phoneHint: string;
  data: Record<string, string>;
  dialer: { record: boolean } | null;
}
interface Dial {
  id: string;
  status: string;
  respondentStatus: string | null;
  record: boolean;
  recordingStatus: string;
  error: string | null;
}
const LIVE = ['queued', 'initiated', 'ringing', 'in-progress'];
const STATE: Record<MyCall['state'], string> = {
  in_call: 'On a call',
  interviewed: 'Interviewed',
  callback: 'Call back',
  retry: 'Try again',
  closed: 'Closed',
};
const DIAL: Record<string, string> = {
  queued: 'Ringing your phone…',
  initiated: 'Ringing your phone…',
  ringing: 'Ringing your phone…',
  'in-progress': 'Connected: the respondent is being called',
  completed: 'Call ended',
  busy: 'Your phone was busy',
  'no-answer': 'You did not answer',
  failed: 'The call failed',
  canceled: 'Cancelled',
};

/**
 * The phone app (ADR 0059): run phone surveys from Android. Pick a survey your team added to the
 * phone app, type in the respondent's details, call, run the survey on screen and save the outcome.
 * Recorded surveys call through SampCode's dialer, which records both sides on the server (Android
 * does not let apps record ordinary phone calls); each recording is kept with its response.
 */
export default function Phone() {
  return (
    <>
      <Stack.Screen options={{ title: 'Phone surveys' }} />
      <Gate feature="cati">
        <PhoneDesk />
      </Gate>
    </>
  );
}

function PhoneDesk() {
  const surveys = useApi<PhoneSurvey[]>('/phone/surveys');
  const [survey, setSurvey] = useState<PhoneSurvey | null>(null);
  if (survey) return <SurveyCalls survey={survey} onBack={() => (setSurvey(null), void surveys.reload())} />;
  return (
    <Screen refreshing={surveys.loading} onRefresh={surveys.reload}>
      <H2 help="h.phoneSurveys">Phone surveys</H2>
      <Async q={surveys}>
        {(list) =>
          list.length ? (
            <Card style={{ paddingVertical: 4, gap: 0 }}>
              {list.map((s) => (
                <Row
                  key={s.id}
                  testID={`phone-survey-${s.id}`}
                  title={s.name}
                  subtitle={`${s.myCallsToday} calls today · ${s.myCallbacks} call backs${s.recordCalls ? ' · recorded' : ''}`}
                  icon={s.recordCalls ? 'mic-outline' : 'call-outline'}
                  right={
                    <Pill
                      label={s.live ? 'Live' : s.status === 'PAUSED' ? 'Hold' : s.status.toLowerCase()}
                      tone={s.live ? 'success' : 'warning'}
                    />
                  }
                  onPress={() => setSurvey(s)}
                />
              ))}
            </Card>
          ) : (
            <Empty
              text="No phone surveys yet. Your team adds published surveys to the phone app in the studio (Fieldwork calls)."
              icon="call-outline"
            />
          )
        }
      </Async>
    </Screen>
  );
}

function SurveyCalls({ survey, onBack }: { survey: PhoneSurvey; onBack: () => void }) {
  const { api } = useSession();
  const mine = useApi<MyCall[]>(`/phone/surveys/${survey.id}/calls`);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [note, setNote] = useState('');
  const [call, setCall] = useState<OpenCall | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const a = useAction();

  const start = () =>
    a.run(async () => {
      setMessage(null);
      setCall(
        await api.post<OpenCall>(`/phone/surveys/${survey.id}/calls`, { name, phone, ...(note.trim() ? { note: note.trim() } : {}) }),
      );
    });
  const again = (id: string) => a.run(async () => setCall(await api.post<OpenCall>(`/phone/calls/${id}/again`)));

  if (call)
    return (
      <CallScreen
        call={call}
        surveyName={survey.name}
        onDone={(text) => {
          setCall(null);
          setMessage(text);
          setName('');
          setPhone('');
          setNote('');
          void mine.reload();
        }}
      />
    );

  return (
    <Screen refreshing={mine.loading} onRefresh={mine.reload}>
      <Card glow>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <T bold size={18}>
            {survey.name}
          </T>
          {survey.recordCalls ? <Pill label="Recorded" tone="accent3" /> : null}
        </View>
        {survey.recordCalls ? (
          <T muted>Calls on this survey are recorded through the SampCode dialer and kept with each response.</T>
        ) : null}
        {!survey.live ? <T muted>This survey is not live (it may be on hold), so no calls can start.</T> : null}
      </Card>
      {message ? <T>{message}</T> : null}
      <H2>New call</H2>
      <Card>
        <Field label="Respondent name" value={name} onChangeText={setName} autoComplete="name" testID="phone-name" />
        <Field
          label="Phone number"
          value={phone}
          onChangeText={setPhone}
          keyboardType="phone-pad"
          autoComplete="tel"
          placeholder="+91 98765 43210"
          testID="phone-number"
        />
        <Field label="Note (optional)" value={note} onChangeText={setNote} />
        {a.error ? <ErrorNote message={a.error} /> : null}
        <Button
          title="Start call"
          icon="call"
          disabled={!survey.live || !name.trim() || phone.replace(/\D/g, '').length < 6}
          onPress={() => void start()}
          busy={a.busy}
          testID="phone-start"
        />
        <Button title="Back to surveys" kind="ghost" onPress={onBack} />
      </Card>
      <H2>My calls</H2>
      <Async q={mine}>
        {(list) => (
          <List
            items={list}
            empty="No calls yet."
            render={(c) => (
              <Row
                testID={`my-call-${c.id}`}
                title={c.name ?? c.code}
                subtitle={`${STATE[c.state]}${c.lastDisposition ? ` · ${c.lastDisposition.replace(/_/g, ' ')}` : ''} · ${when(c.nextCallAt ?? c.updatedAt)}${
                  c.recording?.status === 'stored' ? ' · recording saved' : ''
                }`}
                icon={c.state === 'interviewed' ? 'checkmark-circle-outline' : c.state === 'callback' ? 'time-outline' : 'call-outline'}
                onPress={c.state === 'callback' || c.state === 'retry' || c.state === 'in_call' ? () => void again(c.id) : undefined}
              />
            )}
          />
        )}
      </Async>
    </Screen>
  );
}

function CallScreen({ call, surveyName, onDone }: { call: OpenCall; surveyName: string; onDone: (message: string) => void }) {
  const { api } = useSession();
  const p = usePalette();
  const dispositions = useApi<Array<{ code: string; label: string }>>('/cati/dispositions');
  const me = useApi<{ dialerAvailable: boolean; phoneHint: string | null }>(call.dialer ? '/cati/me' : null);
  const [myPhone, setMyPhone] = useState('');
  const [dial, setDial] = useState<Dial | null>(null);
  const [runtimeUrl, setRuntimeUrl] = useState<string | null>(null);
  const [showSurvey, setShowSurvey] = useState(false);
  const [openedAt] = useState(() => new Date().toISOString());
  const [disposition, setDisposition] = useState('no_answer');
  const [callback, setCallback] = useState<CallbackKey>('1');
  const [note, setNote] = useState('');
  const a = useAction();

  useEffect(() => {
    if (!dial || !LIVE.includes(dial.status)) return;
    const t = setInterval(
      () => void api.get<{ dial: Dial | null }>(`/cati/cases/${call.id}/dial`).then((r) => r.dial && setDial(r.dial)),
      2000,
    );
    return () => clearInterval(t);
  }, [api, call.id, dial]);

  const saveMyPhone = () =>
    a.run(async () => {
      await api.put('/cati/me/phone', { phone: myPhone });
      setMyPhone('');
      await me.reload();
    });
  const placeDial = () => a.run(async () => setDial(await api.post<Dial>(`/cati/cases/${call.id}/dial`)));
  const hangUp = () => a.run(async () => dial && setDial(await api.post<Dial>(`/cati/dials/${dial.id}/hangup`)));
  const openSurvey = () =>
    a.run(async () => {
      const r = await api.post<{ runtimeUrl: string }>(`/cati/cases/${call.id}/interview`);
      setDisposition('interviewed');
      if (Platform.OS === 'web') {
        await WebBrowser.openBrowserAsync(r.runtimeUrl);
        setRuntimeUrl(r.runtimeUrl);
      } else {
        setRuntimeUrl(r.runtimeUrl);
        setShowSurvey(true);
      }
    });
  const save = () =>
    a.run(async () => {
      const body: Record<string, unknown> = { disposition, openedAt, ...(note.trim() ? { note: note.trim() } : {}) };
      if (disposition === 'callback')
        body.callbackAt = CALLBACK.find((c) => c.key === callback)!
          .at()
          .toISOString();
      const r = await api.post<{ status: string; lastDisposition: string }>(`/cati/cases/${call.id}/disposition`, body);
      onDone(`Saved ${call.name ?? call.code}: ${r.lastDisposition.replace(/_/g, ' ')}.`);
    });
  const later = () =>
    a.run(async () => {
      await api.post(`/cati/cases/${call.id}/release`);
      onDone('The call was put aside. Find it under My calls.');
    });

  // The survey runs inside the app while the call goes on; "Done" comes back to the outcome.
  if (showSurvey && runtimeUrl)
    return (
      <View style={{ flex: 1, backgroundColor: p.bg }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10 }}>
          <View style={{ flex: 1 }}>
            <T bold>{call.name ?? call.code}</T>
            <T muted size={12}>
              {call.dialer?.record ? 'Call recorded by the dialer · ' : ''}Read each question aloud
            </T>
          </View>
          <Button title="Done" small icon="checkmark" onPress={() => setShowSurvey(false)} testID="phone-survey-done" />
        </View>
        <WebView
          source={{ uri: runtimeUrl }}
          style={{ flex: 1, backgroundColor: p.bg }}
          originWhitelist={[new URL(runtimeUrl).origin + '*']}
          domStorageEnabled
          javaScriptEnabled
        />
      </View>
    );

  return (
    <Screen>
      <Card glow>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <T bold size={18}>
            {call.name ?? call.code}
          </T>
          {call.dialer?.record ? <Pill label="Recorded" tone="accent3" /> : null}
        </View>
        <T muted>{surveyName}</T>
        <KV k="Id" v={call.code} />
        {call.data.note ? <KV k="Note" v={call.data.note} /> : null}
        {call.dialer ? (
          <>
            <H2 help="h.phoneRecording">{call.dialer.record ? 'Recorded call' : 'Dialer call'}</H2>
            <T muted>
              SampCode rings your phone, then connects the respondent (number ending {call.phoneHint.replace('…', '')})
              {call.dialer.record ? '. They hear the recording notice first and the call is recorded' : ''}.
            </T>
            <Async q={me}>
              {(m) =>
                m.phoneHint ? (
                  dial && LIVE.includes(dial.status) ? (
                    <Button title="Hang up" kind="danger" icon="call" onPress={() => void hangUp()} busy={a.busy} />
                  ) : (
                    <Button
                      title={dial ? 'Call again' : 'Call through the dialer'}
                      icon="call"
                      onPress={() => void placeDial()}
                      busy={a.busy}
                      testID="phone-dial"
                    />
                  )
                ) : (
                  <>
                    <T muted>Add the phone the dialer should ring for you (international form).</T>
                    <Field
                      label="Your phone number"
                      value={myPhone}
                      onChangeText={setMyPhone}
                      keyboardType="phone-pad"
                      placeholder="+91 98765 43210"
                    />
                    <Button title="Save my number" kind="secondary" disabled={!myPhone.trim()} onPress={() => void saveMyPhone()} />
                  </>
                )
              }
            </Async>
            {dial ? (
              <T>
                {DIAL[dial.status] ?? dial.status}
                {dial.respondentStatus ? ` · respondent ${dial.respondentStatus.replace(/-/g, ' ')}` : ''}
                {dial.record && dial.recordingStatus === 'stored' ? ' · recording saved' : ''}
              </T>
            ) : null}
            {dial?.error ? <ErrorNote message={dial.error} /> : null}
          </>
        ) : call.phone ? (
          <Button title={`Call ${call.phone}`} icon="call" onPress={() => void Linking.openURL(`tel:${call.phone}`)} testID="phone-tel" />
        ) : null}
        <Button
          title={runtimeUrl ? 'Back to the survey' : 'Start the survey'}
          kind="secondary"
          icon="document-text-outline"
          onPress={() => (runtimeUrl && Platform.OS !== 'web' ? setShowSurvey(true) : void openSurvey())}
          testID="phone-open-survey"
        />
      </Card>
      <H2 help="h.outcome">Outcome</H2>
      <Card>
        <Async q={dispositions}>
          {(list) => (
            <Segmented value={disposition} onChange={setDisposition} options={list.map((d) => ({ key: d.code, label: d.label }))} />
          )}
        </Async>
        {disposition === 'callback' ? (
          <Segmented value={callback} onChange={setCallback} options={CALLBACK.map((c) => ({ key: c.key, label: c.label }))} />
        ) : null}
        <Field label="Note" value={note} onChangeText={setNote} />
        {a.error ? <ErrorNote message={a.error} /> : null}
        <Button title="Save outcome" icon="save-outline" onPress={() => void save()} busy={a.busy} testID="phone-save" />
        <Button title="Put aside for later" kind="ghost" onPress={() => void later()} />
      </Card>
    </Screen>
  );
}
