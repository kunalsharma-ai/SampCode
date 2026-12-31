import type { Prisma } from '@zapx/db';
import type { AuthUser } from '../auth/auth.types';

/**
 * Viewer members (ADR 0080) only ever see the surveys picked for them, whatever their stored scope says. A read-only
 * API key (VIEWER) keeps the scope of the member who made it.
 */
export const isScoped = (user: Pick<AuthUser, 'role' | 'projectScope' | 'apiKeyId'>) =>
  (user.role === 'VIEWER' && !user.apiKeyId) || (user.role !== 'ADMIN' && user.projectScope === 'ASSIGNED');

/** A viewer member signed in themselves (not a read-only API key, which acts as VIEWER too). */
export const isViewerMember = (user: Pick<AuthUser, 'role' | 'apiKeyId'>) => user.role === 'VIEWER' && !user.apiKeyId;

/** The only survey statuses a viewer member ever sees (Kunal 2026-12-31): never Draft or Invoicing. */
export const VIEWER_STATUSES = ['LIVE', 'PAUSED', 'CLOSED'] as const;

export class AccessService {
  projects(user: AuthUser): Prisma.ProjectWhereInput {
    // Viewer members never see projects (ADR 0082): only the status of surveys ticked for them.
    if (isViewerMember(user)) return { tenantId: user.tenantId, id: { in: [] } };
    return { tenantId: user.tenantId, deletedAt: null, ...(isScoped(user) ? { members: { some: { userId: user.id } } } : {}) };
  }

  surveys(user: AuthUser): Prisma.SurveyWhereInput {
    // ADR 0082: a viewer sees exactly the surveys ticked for them, and only while Live, On hold or Closed. Other
    // surveys of the same project stay hidden.
    if (isViewerMember(user))
      return {
        tenantId: user.tenantId,
        deletedAt: null,
        status: { in: [...VIEWER_STATUSES] },
        viewers: { some: { userId: user.id } },
      };
    return { tenantId: user.tenantId, deletedAt: null, ...(isScoped(user) ? { project: { members: { some: { userId: user.id } } } } : {}) };
  }

  vendors(user: AuthUser): Prisma.VendorWhereInput {
    if (isViewerMember(user)) return { tenantId: user.tenantId, id: { in: [] } };
    return { tenantId: user.tenantId, deletedAt: null, ...(isScoped(user) ? { project: { members: { some: { userId: user.id } } } } : {}) };
  }
}
