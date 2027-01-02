// Copied as it is from SampConsole (packages/contract/src). Change it there first.
/**
 * Signs and checks requests from the Master Samp Console. This file uses only Node's own crypto, so an application
 * can copy it as it is. The token is a standard EdDSA (Ed25519) JWT.
 */
import { createHash, createPublicKey, randomUUID, sign, timingSafeEqual, verify, type KeyObject } from 'node:crypto';

export const ISSUER = 'samp-master-console';
export const MAX_AGE_SECONDS = 60;
const CLOCK_SKEW_SECONDS = 10;

export interface MasterClaims {
  iss: string;
  /** The application's key. A token for one application is refused by every other. */
  aud: string;
  /** The master admin who asked, or "system" for health checks and refreshes. */
  sub: string;
  name: string;
  scope: string;
  method: string;
  /** Path with query string. */
  path: string;
  /** SHA-256 of the body, base64url. */
  body: string;
  jti: string;
  iat: number;
  exp: number;
}

const b64 = (v: string | Buffer) => Buffer.from(v).toString('base64url');
export const bodyHash = (body: string | Buffer) => createHash('sha256').update(body).digest('base64url');

export interface SignInput {
  privateKey: KeyObject;
  keyId: string;
  app: string;
  actor: { id: string; name: string };
  scope: string;
  method: string;
  path: string;
  body: string;
  now?: number;
}

export function signRequest(i: SignInput): string {
  const iat = Math.floor((i.now ?? Date.now()) / 1000);
  const claims: MasterClaims = {
    iss: ISSUER,
    aud: i.app,
    sub: i.actor.id,
    name: i.actor.name,
    scope: i.scope,
    method: i.method.toUpperCase(),
    path: i.path,
    body: bodyHash(i.body),
    jti: randomUUID(),
    iat,
    exp: iat + MAX_AGE_SECONDS,
  };
  const head = `${b64(JSON.stringify({ alg: 'EdDSA', typ: 'JWT', kid: i.keyId }))}.${b64(JSON.stringify(claims))}`;
  return `${head}.${sign(null, Buffer.from(head), i.privateKey).toString('base64url')}`;
}

export class MasterAuthError extends Error {}

export interface VerifierOptions {
  /** This application's own key, for example "sampcrew". */
  app: string;
  /** Public keys by key id. Two are allowed at once while a key is being changed. */
  publicKeys: Record<string, string>;
  /**
   * Remembers a token id until it expires, and answers false when it was seen before. With more than one server
   * process this must be a shared store, such as a collection with a unique index.
   */
  rememberOnce: (jti: string, expiresAt: Date) => boolean | Promise<boolean>;
}

export function createVerifier(o: VerifierOptions) {
  const keys = new Map(Object.entries(o.publicKeys).map(([id, pem]) => [id, createPublicKey(pem)]));
  return async (req: {
    authorization: string | undefined;
    method: string;
    path: string;
    body: string | Buffer;
    now?: number;
  }): Promise<MasterClaims> => {
    const token = /^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/.exec(req.authorization ?? '')?.[1];
    if (!token) throw new MasterAuthError('No signed request');
    const [h, p, s] = token.split('.') as [string, string, string];
    let header: { alg?: string; kid?: string };
    let claims: MasterClaims;
    try {
      header = JSON.parse(Buffer.from(h, 'base64url').toString());
      claims = JSON.parse(Buffer.from(p, 'base64url').toString());
    } catch {
      throw new MasterAuthError('Unreadable signature');
    }
    const key = header?.alg === 'EdDSA' && typeof header.kid === 'string' ? keys.get(header.kid) : undefined;
    if (!key) throw new MasterAuthError('Unknown signing key');
    if (!verify(null, Buffer.from(`${h}.${p}`), key, Buffer.from(s, 'base64url'))) throw new MasterAuthError('Wrong signature');
    const now = Math.floor((req.now ?? Date.now()) / 1000);
    if (claims.iss !== ISSUER || claims.aud !== o.app) throw new MasterAuthError('Signed for another application');
    if (typeof claims.exp !== 'number' || typeof claims.iat !== 'number' || claims.exp - claims.iat > MAX_AGE_SECONDS)
      throw new MasterAuthError('Wrong lifetime');
    if (now > claims.exp + CLOCK_SKEW_SECONDS || now < claims.iat - CLOCK_SKEW_SECONDS) throw new MasterAuthError('Signature expired');
    if (claims.method !== req.method.toUpperCase() || claims.path !== req.path) throw new MasterAuthError('Signed for another request');
    const sent = Buffer.from(String(claims.body));
    const real = Buffer.from(bodyHash(req.body));
    if (sent.length !== real.length || !timingSafeEqual(sent, real)) throw new MasterAuthError('The content was changed');
    if (!claims.jti || !(await o.rememberOnce(claims.jti, new Date((claims.exp + CLOCK_SKEW_SECONDS + 1) * 1000))))
      throw new MasterAuthError('This request was already used');
    return claims;
  };
}

/** For one server process only. */
export function memoryOnceStore() {
  const seen = new Map<string, number>();
  return (jti: string, expiresAt: Date) => {
    const now = Date.now();
    for (const [k, t] of seen) if (t < now) seen.delete(k);
    if (seen.has(jti)) return false;
    seen.set(jti, expiresAt.getTime());
    return true;
  };
}
