import { Logger } from '../http/logger';
import { createHash } from 'node:crypto';
import { isIP } from 'node:net';
import { config } from '../config';
import { integration } from '../platform/integrations';
import { type PrismaService } from '../common/prisma.service';

export const NETWORK_KINDS = ['vpn', 'proxy', 'tor', 'relay', 'hosting'] as const;
export type NetworkKind = (typeof NETWORK_KINDS)[number];

export interface NetworkReputationProvider {
  readonly name: string;
  /** The kinds that apply to this address (empty: an ordinary network). Throws on failure. */
  lookup(ip: string, signal: AbortSignal): Promise<NetworkKind[]>;
  /** Two-letter country of the address, or null when unknown. Throws on failure. Optional. */
  country?(ip: string, signal: AbortSignal): Promise<string | null>;
}

/** IPinfo privacy detection: {vpn, proxy, tor, relay, hosting: boolean, service?: string}. */
export class IpinfoProvider implements NetworkReputationProvider {
  readonly name = 'ipinfo';
  constructor(
    private readonly token: string,
    private readonly base: string,
  ) {}

  async lookup(ip: string, signal: AbortSignal): Promise<NetworkKind[]> {
    const res = await fetch(`${this.base.replace(/\/$/, '')}/${encodeURIComponent(ip)}/privacy`, {
      headers: { Authorization: `Bearer ${this.token}`, Accept: 'application/json' },
      signal,
    });
    if (!res.ok) throw new Error(`IPinfo answered ${res.status}`);
    const body = (await res.json()) as Partial<Record<NetworkKind, unknown>>;
    return NETWORK_KINDS.filter((k) => body[k] === true);
  }

  async country(ip: string, signal: AbortSignal): Promise<string | null> {
    const res = await fetch(`${this.base.replace(/\/$/, '')}/${encodeURIComponent(ip)}/country`, {
      headers: { Authorization: `Bearer ${this.token}` },
      signal,
    });
    if (!res.ok) throw new Error(`IPinfo answered ${res.status}`);
    const cc = (await res.text()).trim().toUpperCase();
    return /^[A-Z]{2}$/.test(cc) ? cc : null;
  }
}

/** True for addresses that are not on the public internet (never worth sending anywhere). */
export function isPrivateAddress(ip: string): boolean {
  const v = ip.replace(/^::ffff:/i, '');
  if (isIP(v) === 4) {
    const [a, b] = v.split('.').map(Number) as [number, number];
    return (
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 169 && b === 254) ||
      (a === 100 && b >= 64 && b <= 127)
    );
  }
  if (isIP(v) === 6) {
    const l = v.toLowerCase();
    return l === '::1' || l === '::' || l.startsWith('fe80:') || l.startsWith('fc') || l.startsWith('fd');
  }
  return true;
}

const SETTLED_KEEP_MS = 10 * 60_000;
const CACHE_TTL_MS = 60 * 60 * 1000;
const CACHE_MAX = 10_000;

export class NetworkReputationService {
  private readonly log = new Logger('NetworkReputation');
  private readonly cache = new Map<string, { kinds: NetworkKind[]; at: number }>();
  private provider: NetworkReputationProvider | null | undefined;
  /** Lookups still running, by interview, so completion can wait for them. */
  private readonly pending = new Map<string, Promise<NetworkKind[] | null>>();

  constructor(private readonly prisma: PrismaService) {}

  /** For tests: use this provider instead of the configured one. */
  useProvider(p: NetworkReputationProvider | null) {
    this.provider = p;
    this.cache.clear();
    this.countries.clear();
  }

  /** Built from Settings > Integrations, rebuilt when it changes. */
  private built?: { fingerprint: string; provider: NetworkReputationProvider | null };

  private current(): NetworkReputationProvider | null {
    if (this.provider !== undefined) return this.provider;
    const s = integration('ipinfo');
    if (this.built?.fingerprint !== s.fingerprint) {
      this.built = {
        fingerprint: s.fingerprint,
        provider: s.enabled ? new IpinfoProvider(s.values.token!, config().IPINFO_API_BASE) : null,
      };
      this.cache.clear();
      this.countries.clear();
    }
    return this.built.provider;
  }

  enabled() {
    return !!this.current();
  }

  /** Look the address up and store the answer on the interview. Never throws. */
  check(responseId: string, ip: string | undefined): Promise<NetworkKind[] | null> {
    // The result is kept for a while after the lookup lands, so a finish that reads the interview
    // before the flags were stored still gets them from settle().
    const p = this.lookupAndStore(responseId, ip).finally(() => {
      setTimeout(() => this.pending.get(responseId) === p && this.pending.delete(responseId), SETTLED_KEEP_MS).unref();
    });
    this.pending.set(responseId, p);
    return p;
  }

  /** The result of this interview's lookup, waiting if it is still running (null when there was none). */
  async settle(responseId: string): Promise<NetworkKind[] | null> {
    const p = this.pending.get(responseId);
    if (!p) return null;
    this.pending.delete(responseId);
    return p;
  }

  /** The organization keeps data inside the deployment: no outside lookups (Blueprint phase 5). */
  private async externalBlocked(tenantId: string): Promise<boolean> {
    const t = await this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { blockExternalProcessors: true } }).catch(() => null);
    return !!t?.blockExternalProcessors;
  }

  /**
   * Entry security checks (ADR 0075): the network kinds of an address right now, waiting at most the
   * lookup timeout. Null when there is no provider, the address is private, outside lookups are off for
   * the organization or the lookup failed: the caller then lets the respondent in.
   */
  async kindsNow(tenantId: string, ip: string | undefined): Promise<NetworkKind[] | null> {
    const provider = this.current();
    if (!provider || !ip || isPrivateAddress(ip) || (await this.externalBlocked(tenantId))) return null;
    const key = createHash('sha256').update(ip).digest('base64url');
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at <= CACHE_TTL_MS) return hit.kinds;
    try {
      const kinds = await provider.lookup(ip, AbortSignal.timeout(config().NETWORK_REPUTATION_TIMEOUT_MS));
      if (this.cache.size >= CACHE_MAX) this.cache.delete(this.cache.keys().next().value!);
      this.cache.set(key, { kinds, at: Date.now() });
      return kinds;
    } catch (e) {
      this.log.warn(`${provider.name} lookup failed: ${(e as Error).message}`);
      return null;
    }
  }

  private readonly countries = new Map<string, { cc: string | null; at: number }>();

  /** Country of an address from the provider (Geolocation check), or null when it cannot be told. */
  async countryNow(tenantId: string, ip: string | undefined): Promise<string | null> {
    const provider = this.current();
    if (!provider?.country || !ip || isPrivateAddress(ip) || (await this.externalBlocked(tenantId))) return null;
    const key = createHash('sha256').update(ip).digest('base64url');
    const hit = this.countries.get(key);
    if (hit && Date.now() - hit.at <= CACHE_TTL_MS) return hit.cc;
    try {
      const cc = await provider.country(ip, AbortSignal.timeout(config().NETWORK_REPUTATION_TIMEOUT_MS));
      if (this.countries.size >= CACHE_MAX) this.countries.delete(this.countries.keys().next().value!);
      this.countries.set(key, { cc, at: Date.now() });
      return cc;
    } catch (e) {
      this.log.warn(`${provider.name} country lookup failed: ${(e as Error).message}`);
      return null;
    }
  }

  private async lookupAndStore(responseId: string, ip: string | undefined): Promise<NetworkKind[] | null> {
    const provider = this.current();
    if (!provider || !ip || isPrivateAddress(ip)) return null;
    // Blueprint phase 5: an organization that keeps data inside the deployment gets no outside lookups.
    const r = await this.prisma.response.findUnique({ where: { id: responseId }, select: { tenantId: true } }).catch(() => null);
    if (
      r &&
      (await this.prisma.tenant.findUnique({ where: { id: r.tenantId }, select: { blockExternalProcessors: true } }))
        ?.blockExternalProcessors
    )
      return null;
    const key = createHash('sha256').update(ip).digest('base64url');
    const now = Date.now();
    let kinds = this.cache.get(key);
    if (!kinds || now - kinds.at > CACHE_TTL_MS) {
      try {
        const found = await provider.lookup(ip, AbortSignal.timeout(config().NETWORK_REPUTATION_TIMEOUT_MS));
        kinds = { kinds: found, at: now };
        if (this.cache.size >= CACHE_MAX) this.cache.delete(this.cache.keys().next().value!);
        this.cache.set(key, kinds);
      } catch (e) {
        this.log.warn(`${provider.name} lookup failed: ${(e as Error).message}`);
        return null;
      }
    }
    if (kinds.kinds.length) {
      await this.prisma.response.update({ where: { id: responseId }, data: { networkFlags: kinds.kinds } }).catch((e: Error) => {
        this.log.warn(`Could not store network flags: ${e.message}`);
      });
    }
    return kinds.kinds;
  }
}
