import { createPublicKey } from 'node:crypto';
import { Prisma } from '@zapx/db';
import { type PrismaService } from '../common/prisma.service';
import { ForbiddenException, NotFoundException, UnauthorizedException } from '../http/errors';
import { Logger } from '../http/logger';
import type { ApiRequest, RequestGuard } from '../http/routes';
import { MASTER_APP_KEY } from './manifest';
import { createVerifier, MasterAuthError, type MasterClaims } from './contract';

/**
 * MASTER_CONSOLE_KEYS: "<key id>=<public key>", comma-separated (two while a key is being replaced). The public key is
 * the line between BEGIN and END of the key the Master Console shows. Nothing set means the connection is off.
 */
export function masterKeys(setting: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const entry of (setting ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)) {
    const [, id, key] = /^([\w-]+)=([A-Za-z0-9+/]+=*)$/.exec(entry) ?? [];
    if (!id || !key) throw new Error('each entry must look like k_1a2b3c=MCowBQYDK2VwAyEA...');
    const pem = `-----BEGIN PUBLIC KEY-----\n${key}\n-----END PUBLIC KEY-----\n`;
    if (createPublicKey(pem).asymmetricKeyType !== 'ed25519') throw new Error(`${id} is not an Ed25519 public key`);
    out[id] = pem;
  }
  return out;
}

export type MasterRequest = ApiRequest & { rawBody?: Buffer; masterClaims?: MasterClaims };

/**
 * Lets in only requests the Master Samp Console signed for SampCode, this exact address and this minute, each once.
 * While the connection is off every route answers 404, as if it did not exist.
 */
export class MasterGuard {
  private readonly verify: ReturnType<typeof createVerifier> | null = null;
  private readonly keyIds: string[] = [];
  private nextPrune = 0;

  constructor(private readonly prisma: PrismaService) {
    try {
      const publicKeys = masterKeys(process.env.MASTER_CONSOLE_KEYS);
      this.keyIds = Object.keys(publicKeys);
      if (this.keyIds.length)
        this.verify = createVerifier({ app: MASTER_APP_KEY, publicKeys, rememberOnce: (jti, until) => this.once(jti, until) });
    } catch (e) {
      // A mistake here must not stop SampCode itself: the connection stays off.
      this.keyIds = [];
      new Logger('MasterConsole').error(`MASTER_CONSOLE_KEYS is not valid, so the connection is off: ${(e as Error).message}`);
    }
  }

  status() {
    return { on: !!this.verify, keyIds: this.keyIds };
  }

  /** `scope` is null for commands: each command has its own, checked where the command is known. */
  needs(scope: string | null): RequestGuard {
    return {
      canActivate: async (req: MasterRequest) => {
        if (!this.verify) throw new NotFoundException();
        const signed = { authorization: req.headers.authorization, method: req.method, path: req.originalUrl, body: req.rawBody ?? '' };
        const claims = await this.verify(signed).catch((e: unknown) => {
          throw e instanceof MasterAuthError ? new UnauthorizedException(e.message) : e;
        });
        if (scope !== null && claims.scope !== scope) throw new ForbiddenException('The request was signed for another scope');
        req.masterClaims = claims;
        return true;
      },
    };
  }

  /** Kept in the database, so a request cannot be repeated against another API process either. */
  private async once(id: string, expiresAt: Date) {
    try {
      await this.prisma.masterRequest.create({ data: { id, expiresAt } });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return false;
      throw e;
    }
    if (Date.now() > this.nextPrune) {
      this.nextPrune = Date.now() + 3_600_000;
      await this.prisma.masterRequest.deleteMany({ where: { expiresAt: { lt: new Date() } } });
      await this.prisma.masterCommand.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 30 * 86_400_000) } } });
    }
    return true;
  }
}
