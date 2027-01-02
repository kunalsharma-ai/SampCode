/** Authenticator app codes (RFC 6238: SHA-1, 6 digits, 30 seconds), with Node's own crypto. */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export const newTotpSecret = () => [...randomBytes(32)].map((b) => ALPHABET[b % 32]).join('');
export const totpStep = (now = Date.now()) => Math.floor(now / 30_000);

function base32(secret: string) {
  const out: number[] = [];
  let bits = 0;
  let value = 0;
  for (const c of secret) {
    value = (value << 5) | ALPHABET.indexOf(c);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((value >>> bits) & 255);
      value &= (1 << bits) - 1;
    }
  }
  return Buffer.from(out);
}

export function totpAt(secret: string, step: number) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', base32(secret)).update(counter).digest();
  const at = mac[mac.length - 1]! & 15;
  return String((mac.readUInt32BE(at) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

/** The time step a code belongs to (now, or one step either side), newer than `after`; null when it is wrong or used. */
export function checkTotp(secret: string, code: string, after: number): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const now = totpStep();
  for (const step of [now, now - 1, now + 1])
    if (step > after && timingSafeEqual(Buffer.from(totpAt(secret, step)), Buffer.from(code))) return step;
  return null;
}

export const otpauthUrl = (secret: string, email: string) =>
  `otpauth://totp/${encodeURIComponent(`SampCode Console:${email}`)}?secret=${secret}&issuer=${encodeURIComponent('SampCode Console')}`;
