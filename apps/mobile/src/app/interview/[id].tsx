import { useCallback, useEffect, useRef, useState } from 'react';
import { Dimensions, Platform, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { WebView } from 'react-native-webview';
import * as WebBrowser from 'expo-web-browser';
import * as Device from 'expo-device';
import Constants from 'expo-constants';
import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import { Gate } from '@/components/gate';
import { Async, Button, Card, ErrorNote, Field, H2, List, Pill, Row, Screen, Segmented, T, when } from '@/components/ui';
import { useAction, useApi } from '@/lib/use-api';
import { useSession } from '@/lib/session';
import { usePalette } from '@/lib/theme';
import type { InterviewerSurvey, MyInterview } from '@/lib/types';

interface Started {
  responseId: string;
  uid: string;
  record: boolean;
  runtimeUrl: string;
}

const STATUS: Record<string, string> = {
  IN_PROGRESS: 'Not finished',
  COMPLETE: 'Complete',
  TERMINATED: 'Terminated',
  QUOTA_FULL: 'Quota full',
};

/** What this phone is, for the response's device telemetry (no hardware ids). */
function deviceInfo() {
  const { width, height } = Dimensions.get('screen');
  const app = `SampCode ${Constants.expoConfig?.version ?? ''}`.trim();
  return {
    app,
    os: Device.osName ?? Platform.OS,
    osVersion: Device.osVersion ?? String(Platform.Version ?? ''),
    model: [Device.manufacturer, Device.modelName].filter(Boolean).join(' ').slice(0, 60) || undefined,
    screen: `${Math.round(width)}x${Math.round(height)}`,
    pixelRatio: Dimensions.get('screen').scale,
    tablet: Device.deviceType === Device.DeviceType.TABLET,
    languages: (Intl.DateTimeFormat().resolvedOptions().locale ?? '').slice(0, 100) || undefined,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  };
}

const clock = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/**
 * One assigned survey on the interviewer's phone (ADR 0081): choose whether to record the voice of the
 * interview, start, and the survey runs inside the app exactly as the online survey does while the
 * microphone records. Finish stops the recording and uploads it with the response.
 */
export default function InterviewScreen() {
  return (
    <>
      <Stack.Screen options={{ title: 'Interview' }} />
      <Gate feature="capi">
        <Interview />
      </Gate>
    </>
  );
}

function Interview() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { api } = useSession();
  const p = usePalette();
  const surveys = useApi<InterviewerSurvey[]>('/capi/mobile/surveys');
  const mine = useApi<MyInterview[]>(`/capi/mobile/surveys/${id}/interviews`);
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const rec = useAudioRecorderState(recorder, 1000);
  const [record, setRecord] = useState<'yes' | 'no'>('yes');
  const [respondent, setRespondent] = useState('');
  const [started, setStarted] = useState<Started | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  /** A recording that could not be uploaded yet: kept on the phone so Finish can retry. */
  const [pending, setPending] = useState<{ responseId: string; uri: string } | null>(null);
  const recording = useRef(false);
  const a = useAction();

  // Leaving the screen stops the microphone.
  useEffect(
    () => () => {
      if (recording.current) void recorder.stop().catch(() => undefined);
    },
    [recorder],
  );

  const survey = surveys.data?.find((s) => s.id === id);

  const startRecording = async () => {
    const perm = await requestRecordingPermissionsAsync();
    if (!perm.granted) return false;
    await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
    await recorder.prepareToRecordAsync();
    recorder.record();
    recording.current = true;
    return true;
  };

  const start = () =>
    a.run(async () => {
      setMessage(null);
      let wantRecord = record === 'yes';
      // Ask for the microphone before the interview starts, so a refusal is known up front.
      if (wantRecord) {
        const perm = await requestRecordingPermissionsAsync();
        if (!perm.granted) {
          wantRecord = false;
          setMessage('The microphone permission was refused, so this interview is not recorded. Allow it in the phone settings.');
        }
      }
      const s = await api.post<Started>(`/capi/mobile/surveys/${id}/interviews`, {
        record: wantRecord,
        ...(respondent.trim() ? { respondent: respondent.trim() } : {}),
        device: deviceInfo(),
      });
      if (wantRecord && !(await startRecording().catch(() => false))) {
        setMessage('The microphone could not start, so this interview is not recorded. Carry on with the questions.');
      }
      setStarted(s);
      if (Platform.OS === 'web') await WebBrowser.openBrowserAsync(s.runtimeUrl);
    });

  const upload = useCallback(
    async (responseId: string, uri: string) => {
      const name = `interview-${responseId}.m4a`;
      const part = Platform.OS === 'web' ? await (await fetch(uri)).blob() : { uri, name, type: 'audio/mp4' };
      await api.upload(`/capi/mobile/interviews/${responseId}/recording`, part, name);
    },
    [api],
  );

  const finish = () =>
    a.run(async () => {
      if (!started) return;
      let uri: string | null = null;
      if (recording.current) {
        await recorder.stop();
        recording.current = false;
        uri = recorder.uri;
        await setAudioModeAsync({ allowsRecording: false }).catch(() => undefined);
      }
      const done = started;
      setStarted(null);
      setRespondent('');
      if (uri) {
        try {
          await upload(done.responseId, uri);
          setMessage(`Interview ${done.uid} finished. The recording was uploaded.`);
        } catch (e) {
          setPending({ responseId: done.responseId, uri });
          setMessage(`Interview ${done.uid} finished, but the recording could not be uploaded yet (${(e as Error).message}).`);
        }
      } else setMessage(`Interview ${done.uid} finished.`);
      await Promise.all([mine.reload(), surveys.reload()]);
    });

  const retry = () =>
    a.run(async () => {
      if (!pending) return;
      await upload(pending.responseId, pending.uri);
      setPending(null);
      setMessage('The recording was uploaded.');
      await mine.reload();
    });

  // The survey runs in the app, the same as online; the bar on top shows the recording and Finish.
  if (started && Platform.OS !== 'web') {
    const origin = new URL(started.runtimeUrl).origin;
    return (
      <View style={{ flex: 1, backgroundColor: p.bg }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10 }}>
          <View style={{ flex: 1 }}>
            <T bold>{survey?.name ?? 'Interview'}</T>
            <T muted size={12} testID="interview-recording-state">
              {rec.isRecording ? `● Recording ${clock(rec.durationMillis)}` : 'Not recorded'} · {started.uid}
            </T>
          </View>
          <Button title="Finish" small icon="checkmark" onPress={() => void finish()} busy={a.busy} testID="interview-finish" />
        </View>
        <WebView
          source={{ uri: started.runtimeUrl }}
          style={{ flex: 1, backgroundColor: p.bg }}
          originWhitelist={[origin + '*']}
          // The end page may send the browser to another site after the last question: that means the survey is over.
          onShouldStartLoadWithRequest={(r) => {
            if (r.url.startsWith(origin) || r.url === 'about:blank') return true;
            void finish();
            return false;
          }}
          applicationNameForUserAgent={`SampCode-Interviewer/${Constants.expoConfig?.version ?? '1'}`}
          mediaCapturePermissionGrantType="grantIfSameHostElsePrompt"
          allowsInlineMediaPlayback
          geolocationEnabled
          domStorageEnabled
          javaScriptEnabled
        />
      </View>
    );
  }

  return (
    <Screen refreshing={mine.loading} onRefresh={() => void Promise.all([mine.reload(), surveys.reload()])}>
      <Async q={surveys}>
        {() =>
          !survey ? (
            <Card>
              <T muted>This survey is no longer assigned to you.</T>
            </Card>
          ) : (
            <>
              <Card glow>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <T bold size={18}>
                    {survey.name}
                  </T>
                  <Pill
                    label={survey.live ? 'Live' : survey.status === 'PAUSED' ? 'Hold' : survey.status.toLowerCase()}
                    tone={survey.live ? 'success' : 'warning'}
                  />
                </View>
                <T muted>
                  {survey.projectName !== survey.name ? `${survey.projectName} · ` : ''}
                  {survey.completes} completes{survey.target ? ` of ${survey.target}` : ''} · {survey.today} today
                </T>
                {!survey.live ? <T muted>This survey is not live (it may be on hold), so no interview can start.</T> : null}
              </Card>
              {message ? <T testID="interview-message">{message}</T> : null}
              {pending ? (
                <Button
                  title="Upload the recording again"
                  kind="secondary"
                  icon="cloud-upload-outline"
                  onPress={() => void retry()}
                  busy={a.busy}
                />
              ) : null}
              {started && Platform.OS === 'web' ? (
                <Card>
                  <T>
                    The survey opened in a new tab{rec.isRecording ? ' and the microphone is recording' : ''}. Press Finish when it ends.
                  </T>
                  <Button title="Finish" icon="checkmark" onPress={() => void finish()} busy={a.busy} testID="interview-finish" />
                </Card>
              ) : (
                <>
                  <H2 help="h.recordVoice">Before you start</H2>
                  <Card>
                    <T bold>Record the voice of this interview?</T>
                    <Segmented
                      value={record}
                      onChange={setRecord}
                      options={[
                        { key: 'yes', label: 'Record voice' },
                        { key: 'no', label: 'Don’t record' },
                      ]}
                    />
                    {record === 'yes' ? (
                      <>
                        <T muted size={12}>
                          Read this to the respondent and record only if they agree:
                        </T>
                        <T testID="interview-consent">“{survey.consentText}”</T>
                      </>
                    ) : null}
                    <Field
                      label="Respondent name or id (optional)"
                      value={respondent}
                      onChangeText={setRespondent}
                      testID="interview-respondent"
                    />
                    {a.error ? <ErrorNote message={a.error} /> : null}
                    <Button
                      title={record === 'yes' ? 'Start survey and record' : 'Start survey'}
                      icon={record === 'yes' ? 'mic' : 'play'}
                      disabled={!survey.live}
                      onPress={() => void start()}
                      busy={a.busy}
                      testID="interview-start"
                    />
                  </Card>
                </>
              )}
              <H2>My interviews</H2>
              <Async q={mine}>
                {(list) => (
                  <List
                    items={list}
                    empty="No interviews yet."
                    render={(r) => (
                      <Row
                        testID={`my-interview-${r.id}`}
                        title={r.respondent ?? r.uid}
                        subtitle={`${STATUS[r.status] ?? r.status.toLowerCase()} · ${when(r.completedAt ?? r.startedAt)}${
                          r.recording === 'saved' ? ' · recording saved' : r.recording === 'missing' ? ' · recording not uploaded' : ''
                        }`}
                        icon={
                          r.status === 'COMPLETE'
                            ? 'checkmark-circle-outline'
                            : r.recording === 'saved'
                              ? 'mic-outline'
                              : 'document-text-outline'
                        }
                      />
                    )}
                  />
                )}
              </Async>
            </>
          )
        }
      </Async>
    </Screen>
  );
}
