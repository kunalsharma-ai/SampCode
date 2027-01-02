import type { Prisma } from '@zapx/db';
import { type PrismaService } from './prisma.service';
import type { AuthUser } from '../auth/auth.types';

/** Append-only audit trail. Every change to projects, surveys and vendors is recorded. */
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async record(
    actor: AuthUser | { tenantId: string; id?: string | null; consoleAdmin?: { name: string } },
    action: string,
    entityType: string,
    entityId: string,
    data: Record<string, unknown> = {},
    tx?: Prisma.TransactionClient,
  ) {
    await (tx ?? this.prisma).auditEvent.create({
      data: {
        tenantId: actor.tenantId,
        actorId: actor.id ?? null,
        action,
        entityType,
        entityId,
        // Changes made with an organization API key say which key, next to the member it acts for.
        // Changes made in the SampCode Console (ADR 0102) name its administrator, who is not in the members list.
        data: {
          ...data,
          ...('apiKeyId' in actor && actor.apiKeyId ? { viaApiKey: actor.apiKeyId } : {}),
          ...(actor.consoleAdmin ? { viaConsole: actor.consoleAdmin.name } : {}),
        } as Prisma.InputJsonValue,
      },
    });
  }
}
