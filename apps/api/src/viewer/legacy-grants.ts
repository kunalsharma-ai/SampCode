import type { PrismaService } from '../common/prisma.service';

/**
 * ADR 0085: until 2026-12-31 a viewer's picked surveys were stored as membership of each survey's project, which let
 * the viewer also see every other survey of that project. Picks are now stored per survey (SurveyViewer). This turns
 * the old memberships of viewers who have no per-survey picks yet into picks, once: only for projects holding exactly
 * one survey, where the old pick is certain. For a project with several surveys nothing is granted (an administrator
 * ticks the right ones again), so no viewer keeps seeing surveys nobody picked for them. The memberships are removed.
 */
export async function adoptLegacyViewerGrants(prisma: PrismaService, tenantId: string, userId?: string) {
  const viewers = await prisma.user.findMany({
    where: { tenantId, role: 'VIEWER', ...(userId ? { id: userId } : {}) },
    select: { id: true, _count: { select: { viewerSurveys: true } }, projects: { select: { projectId: true } } },
  });
  for (const v of viewers) {
    if (v.projects.length === 0) continue;
    if (v._count.viewerSurveys === 0) {
      const surveys = await prisma.survey.findMany({
        where: { tenantId, deletedAt: null, projectId: { in: v.projects.map((p) => p.projectId) } },
        select: { id: true, projectId: true },
      });
      const perProject = new Map<string, string[]>();
      for (const s of surveys) perProject.set(s.projectId, [...(perProject.get(s.projectId) ?? []), s.id]);
      for (const ids of perProject.values()) {
        if (ids.length !== 1) continue;
        await prisma.surveyViewer.upsert({
          where: { surveyId_userId: { surveyId: ids[0]!, userId: v.id } },
          update: {},
          create: { surveyId: ids[0]!, userId: v.id, tenantId },
        });
      }
    }
    await prisma.projectMember.deleteMany({ where: { tenantId, userId: v.id } });
  }
}
