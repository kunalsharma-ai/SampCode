/**
 * Google Cloud Translation (Basic, v2) for the Languages tab's "Translate with Google" (2026-12-16).
 * The API key comes only from Settings > Integrations > Google Translate (ADR 0043); the address is
 * fixed (GOOGLE_TRANSLATE_API_BASE only changes it for tests).
 *
 * Piping placeholders ({{Q1}}, {n}) must reach the respondent unchanged, so each text is sent as HTML
 * with every placeholder wrapped in <span translate="no">; Google leaves those spans alone. The answer
 * is turned back into plain text (spans removed, entities decoded).
 */
import { HttpException } from '../http/errors';

export interface GoogleItem {
  key: string;
  text: string;
}

/** Texts per request (Google allows 128) and characters per request (Google recommends under 30K). */
const MAX_ITEMS = 100;
const MAX_CHARS = 25_000;
const TIMEOUT_MS = 30_000;

/** {{Q1}}, {{Q1.label}}, {n}, {max}: never translated. */
const PLACEHOLDER = /\{\{[^{}]*\}\}|\{[A-Za-z_][A-Za-z0-9_]*\}/g;

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };

export function decodeHtml(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+[0-9]*);/gi, (m, e: string) => {
    const lower = e.toLowerCase();
    if (lower in ENTITIES) return ENTITIES[lower]!;
    if (lower.startsWith('#x')) return String.fromCodePoint(parseInt(lower.slice(2), 16));
    if (lower.startsWith('#')) return String.fromCodePoint(parseInt(lower.slice(1), 10));
    return m;
  });
}

/** Plain text to the HTML sent to Google, with placeholders protected. Line breaks survive as <br>. */
export function protect(text: string): string {
  let out = '';
  let last = 0;
  for (const m of text.matchAll(PLACEHOLDER)) {
    out += escapeHtml(text.slice(last, m.index));
    out += `<span translate="no">${escapeHtml(m[0])}</span>`;
    last = m.index! + m[0].length;
  }
  out += escapeHtml(text.slice(last));
  return out.replace(/\r?\n/g, '<br>');
}

/** Google's HTML answer back to plain text. */
export function unprotect(html: string): string {
  return decodeHtml(
    html
      .replace(/\s*<br\s*\/?>\s*/gi, '\n')
      .replace(/<span translate="no">([\s\S]*?)<\/span>/gi, '$1')
      .replace(/<\/?[a-z][^>]*>/gi, ''),
  );
}

/**
 * Survey language tags (BCP 47) to Google's codes. Google uses zh-CN / zh-TW for Chinese scripts,
 * "iw" and "jw" are its old codes; most regional tags translate as their base language.
 */
const GOOGLE_CODES: Record<string, string> = {
  'zh-hans': 'zh-CN',
  'zh-cn': 'zh-CN',
  'zh-sg': 'zh-CN',
  zh: 'zh-CN',
  'zh-hant': 'zh-TW',
  'zh-tw': 'zh-TW',
  'zh-hk': 'zh-TW',
  'pt-pt': 'pt-PT',
  'pt-br': 'pt',
  'fr-ca': 'fr-CA',
  'mni-mtei': 'mni-Mtei',
  'fa-af': 'fa-AF',
  'pa-arab': 'pa-Arab',
  'ms-arab': 'ms-Arab',
  he: 'iw',
  jv: 'jw',
  nb: 'no',
  fil: 'tl',
};

export function googleLanguage(tag: string): string {
  const t = tag.toLowerCase();
  if (GOOGLE_CODES[t]) return GOOGLE_CODES[t]!;
  const parts = t.split('-');
  for (let n = parts.length - 1; n >= 1; n--) {
    const prefix = parts.slice(0, n).join('-');
    if (GOOGLE_CODES[prefix]) return GOOGLE_CODES[prefix]!;
  }
  return parts[0]!;
}

function batches(items: GoogleItem[]): GoogleItem[][] {
  const out: GoogleItem[][] = [];
  let cur: GoogleItem[] = [];
  let chars = 0;
  for (const it of items) {
    const size = protect(it.text).length;
    if (cur.length && (cur.length >= MAX_ITEMS || chars + size > MAX_CHARS)) {
      out.push(cur);
      cur = [];
      chars = 0;
    }
    cur.push(it);
    chars += size;
  }
  if (cur.length) out.push(cur);
  return out;
}

/** Translates every item; returns key -> translated plain text. Throws an HttpException Google's way. */
export async function googleTranslate(
  apiKey: string,
  apiBase: string,
  input: { from: string; to: string; items: GoogleItem[] },
): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  const source = googleLanguage(input.from);
  const target = googleLanguage(input.to);
  for (const batch of batches(input.items)) {
    let res: Response;
    try {
      res = await fetch(`${apiBase.replace(/\/$/, '')}/language/translate/v2`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': apiKey },
        body: JSON.stringify({ q: batch.map((i) => protect(i.text)), source, target, format: 'html' }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (e) {
      throw new HttpException(`Could not reach Google Translate (${(e as Error).message}).`, 502);
    }
    const body = (await res.json().catch(() => ({}))) as {
      data?: { translations?: Array<{ translatedText?: string }> };
      error?: { message?: string };
    };
    if (!res.ok) {
      const why = body.error?.message ?? `HTTP ${res.status}`;
      const status = res.status === 400 ? 422 : res.status === 429 ? 429 : 502;
      throw new HttpException(
        res.status === 400 && /language/i.test(why)
          ? `Google Translate does not support this language (${input.to}): ${why}`
          : res.status === 401 || res.status === 403
            ? `Google Translate refused the API key (${why}). Check it in Settings > Integrations > Google Translate.`
            : `Google Translate failed: ${why}`,
        status,
      );
    }
    const list = body.data?.translations ?? [];
    batch.forEach((it, i) => {
      const t = list[i]?.translatedText;
      if (typeof t === 'string' && t.trim()) result[it.key] = unprotect(t).slice(0, 10_000);
    });
  }
  return result;
}
