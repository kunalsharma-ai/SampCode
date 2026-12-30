/**
 * Support ticket attachments (ADR 0077): which files are accepted and how big. The type comes from the
 * file's first bytes (and, for Office files and plain text, its extension); the browser's claimed type is
 * never trusted. Scripts, executables, HTML and SVG are refused.
 */

/** At most this many files per ticket. */
export const MAX_FILES = 5;
/** Largest file, in MB. */
export const MAX_FILE_MB = 5;
/** All files of one ticket together, in MB (mail servers usually refuse emails above 20 to 25 MB). */
export const MAX_TOTAL_MB = 15;

export const ACCEPTED_TEXT = 'PNG, JPEG, GIF or WebP images, PDF, Word, Excel or PowerPoint files, and TXT, CSV or LOG text files';

const OFFICE: Record<string, string> = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

const TEXT: Record<string, string> = { txt: 'text/plain', csv: 'text/csv', log: 'text/plain' };

const extensionOf = (name: string) => /\.([A-Za-z0-9]{1,8})$/.exec(name)?.[1]?.toLowerCase() ?? '';

/** A safe file name: letters, digits, spaces and . _ ( ) - only, at most 120 characters, extension kept. */
export function safeFileName(name: string): string {
  const cleaned = name
    .normalize('NFC')
    .replace(/\.{2,}/g, '_')
    .replace(/[^\p{L}\p{N} ._()-]+/gu, '_')
    .replace(/_{2,}/g, '_')
    .replace(/^[.\s]+/, '')
    .trim();
  if (!cleaned) return 'file';
  if (cleaned.length <= 120) return cleaned;
  const ext = extensionOf(cleaned);
  return ext ? `${cleaned.slice(0, 119 - ext.length)}.${ext}` : cleaned.slice(0, 120);
}

/** The content type of an accepted attachment, or null when the file is not accepted. */
export function sniffAttachment(name: string, b: Buffer): string | null {
  const at = (i: number, ...bytes: number[]) => bytes.every((x, k) => b[i + k] === x);
  const ascii = (i: number, s: string) => b.subarray(i, i + s.length).toString('latin1') === s;
  const ext = extensionOf(name);
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  if (at(0, 0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (ascii(0, 'GIF87a') || ascii(0, 'GIF89a')) return 'image/gif';
  if (ascii(0, 'RIFF') && ascii(8, 'WEBP')) return 'image/webp';
  if (ascii(0, '%PDF-')) return 'application/pdf';
  // Office Open XML files are ZIP archives with a [Content_Types].xml entry; other ZIP files are refused.
  if (at(0, 0x50, 0x4b, 0x03, 0x04) && OFFICE[ext] && b.includes('[Content_Types].xml', 0, 'latin1')) return OFFICE[ext];
  if (TEXT[ext] && isPlainText(b)) return TEXT[ext];
  return null;
}

/** UTF-8 text without NUL bytes or other binary control characters (tabs and line breaks are fine). */
function isPlainText(b: Buffer): boolean {
  if (!b.length) return false;
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(b);
  } catch {
    return false;
  }
  // eslint-disable-next-line no-control-regex
  return !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(text);
}
