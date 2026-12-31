import { router } from 'expo-router';
import { Async, Card, Empty, H2, Hero, Pill, Row, Screen, T } from '@/components/ui';
import { useApi } from '@/lib/use-api';
import { useSession } from '@/lib/session';
import { useEntitlements } from '@/lib/entitlements-context';
import type { InterviewerSurvey } from '@/lib/types';

/**
 * The interviewer's dashboard (ADR 0082): after signing in, an interviewer sees the surveys an
 * administrator or programmer assigned to them, and starts one with a tap.
 */
export function InterviewerHome() {
  const { member } = useSession();
  const { has } = useEntitlements();
  const q = useApi<InterviewerSurvey[]>(has('capi') ? '/capi/mobile/surveys' : null);
  const first = member?.name?.split(' ')[0];
  return (
    <Screen refreshing={q.loading} onRefresh={q.reload}>
      <Hero title={`Welcome${first ? `, ${first}` : ''}`} subtitle="Your assigned surveys. Pick one to start an interview on this phone." />
      {!has('capi') ? (
        <Card>
          <T muted>Face-to-face interviewing is not in your organization&apos;s mobile plan. Ask your administrator.</T>
        </Card>
      ) : (
        <>
          <H2 help="h.mySurveys">My surveys</H2>
          <Async q={q}>
            {(list) =>
              list.length ? (
                <Card style={{ paddingVertical: 4, gap: 0 }}>
                  {list.map((s) => (
                    <Row
                      key={s.id}
                      testID={`my-survey-${s.id}`}
                      title={s.name}
                      subtitle={`${s.projectName !== s.name ? `${s.projectName} · ` : ''}${s.completes} completes${s.target ? ` of ${s.target}` : ''} · ${s.today} today`}
                      icon={s.launch === 'phone' ? 'call-outline' : 'document-text-outline'}
                      right={
                        <Pill
                          label={s.live ? 'Live' : s.status === 'PAUSED' ? 'Hold' : s.status.toLowerCase()}
                          tone={s.live ? 'success' : 'warning'}
                        />
                      }
                      onPress={() => router.push({ pathname: '/interview/[id]', params: { id: s.id } })}
                    />
                  ))}
                </Card>
              ) : (
                <Empty
                  text="No surveys are assigned to you yet. Your administrator or programmer assigns surveys to interviewers."
                  icon="clipboard-outline"
                />
              )
            }
          </Async>
        </>
      )}
    </Screen>
  );
}
