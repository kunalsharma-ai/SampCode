/**
 * SPSS Statistics data file (.sav) writer (Kunal, 2026-12-17). Writes the uncompressed SPSS system
 * file format: a dictionary (variables with labels, value labels and measurement levels) followed by
 * the cases. Text is UTF-8 (character encoding record), so SPSS 16+ and PSPP open it as Unicode.
 *
 * Format reference: the PSPP manual, "System File Format" (records 1, 2, 3/4, 7 subtypes 3, 4, 11, 13,
 * 20 and 999). Strings are kept to 255 bytes (longer text is cut), which avoids very long string
 * records; open-ended answers longer than that belong in the Excel or CSV export.
 */

export interface SavVariable {
  /** Variable name as in the data export (made safe for SPSS here). */
  name: string;
  /** Variable label (question text). */
  label: string;
  /** Value labels for numeric variables. */
  values?: Array<{ code: number; label: string }>;
  measure?: 'nominal' | 'ordinal' | 'scale';
}

export type SavCell = string | number | null | undefined;

const SYSMIS = -Number.MAX_VALUE;
const MAX_STRING = 255;
const MAX_LABEL = 255;
const MAX_VALUE_LABEL = 120;

/** Cuts a string to at most `max` UTF-8 bytes without splitting a character. */
export function cutUtf8(s: string, max: number): Buffer {
  const b = Buffer.from(s, 'utf8');
  if (b.length <= max) return b;
  let end = max;
  // Step back over continuation bytes (10xxxxxx) so a multi-byte character is not split.
  while (end > 0 && (b[end]! & 0xc0) === 0x80) end--;
  return b.subarray(0, end);
}

/**
 * SPSS variable names: start with a letter, then letters, digits, `.`, `_`, `$`, `#`, `@`; at most 64
 * bytes; not a reserved word; unique ignoring case.
 */
export function spssNames(names: string[]): string[] {
  const reserved = new Set(['ALL', 'AND', 'BY', 'EQ', 'GE', 'GT', 'LE', 'LT', 'NE', 'NOT', 'OR', 'TO', 'WITH']);
  const used = new Set<string>();
  return names.map((raw) => {
    let n = raw.replace(/[^A-Za-z0-9._$#@]/g, '_');
    if (!/^[A-Za-z@]/.test(n)) n = `V${n}`;
    n = n.replace(/[._]+$/, '') || 'V';
    if (reserved.has(n.toUpperCase())) n = `${n}_`;
    n = n.slice(0, 60);
    let out = n;
    for (let i = 2; used.has(out.toUpperCase()); i++) out = `${n.slice(0, 58)}_${i}`;
    used.add(out.toUpperCase());
    return out;
  });
}

/** Short (8 byte, upper case, unique) names for the dictionary; the long names go in record 7.13. */
function shortNames(names: string[]): string[] {
  const used = new Set<string>();
  return names.map((n, i) => {
    let s = n
      .toUpperCase()
      .replace(/[^A-Z0-9._$#@]/g, '')
      .slice(0, 8);
    if (!/^[A-Z@]/.test(s)) s = `V${s}`.slice(0, 8);
    if (used.has(s)) {
      for (let k = 1; ; k++) {
        const suffix = String(k);
        const t = `${s.slice(0, 8 - suffix.length)}${suffix}`;
        if (!used.has(t)) {
          s = t;
          break;
        }
        if (k > 99999) {
          s = `V${i}`.slice(0, 8);
          break;
        }
      }
    }
    used.add(s);
    return s;
  });
}

class Out {
  private parts: Buffer[] = [];
  int(v: number) {
    const b = Buffer.alloc(4);
    b.writeInt32LE(v);
    this.parts.push(b);
  }
  dbl(v: number) {
    const b = Buffer.alloc(8);
    b.writeDoubleLE(v);
    this.parts.push(b);
  }
  /** Bytes padded with spaces to exactly `len` bytes. */
  text(s: string | Buffer, len: number) {
    const b = Buffer.alloc(len, 0x20);
    (typeof s === 'string' ? Buffer.from(s, 'utf8') : s).copy(b, 0, 0, len);
    this.parts.push(b);
  }
  raw(b: Buffer) {
    this.parts.push(b);
  }
  done() {
    return Buffer.concat(this.parts);
  }
}

const pad = (n: number, to: number) => Math.ceil(n / to) * to;

/**
 * Builds a .sav file. A variable is numeric when every non-empty value in its column is a number,
 * otherwise a string as wide as its longest value (up to 255 bytes).
 */
export function writeSav(vars: SavVariable[], rows: SavCell[][], opts: { label?: string; now?: Date } = {}): Buffer {
  const names = spssNames(vars.map((v) => v.name));
  const shorts = shortNames(names);
  const widths = vars.map((_, c) => {
    let numeric = true;
    let width = 1;
    for (const r of rows) {
      const v = r[c];
      if (v === null || v === undefined || v === '') continue;
      if (typeof v !== 'number' || !Number.isFinite(v)) numeric = false;
      width = Math.max(width, Math.min(MAX_STRING, Buffer.byteLength(String(v), 'utf8')));
    }
    return numeric ? 0 : width;
  });
  // Dictionary slots: numeric = 1, string = one per 8 bytes.
  const slots = widths.map((w) => (w === 0 ? 1 : Math.ceil(w / 8)));
  const caseSize = slots.reduce((a, b) => a + b, 0);
  const now = opts.now ?? new Date();
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const two = (n: number) => String(n).padStart(2, '0');

  const o = new Out();
  // Record 1: file header.
  o.text('$FL2', 4);
  o.text('@(#) SPSS DATA FILE Sampledge SampCode', 60);
  o.int(2); // layout code
  o.int(caseSize);
  o.int(0); // not compressed
  o.int(0); // no weight variable
  o.int(rows.length);
  o.dbl(100); // compression bias
  o.text(`${two(now.getUTCDate())} ${MONTHS[now.getUTCMonth()]} ${two(now.getUTCFullYear() % 100)}`, 9);
  o.text(`${two(now.getUTCHours())}:${two(now.getUTCMinutes())}:${two(now.getUTCSeconds())}`, 8);
  o.text(cutUtf8(opts.label ?? '', 64), 64);
  o.raw(Buffer.alloc(3));

  // Record 2: one per variable, plus continuation records for strings wider than 8 bytes.
  vars.forEach((v, i) => {
    const w = widths[i]!;
    const fmt = w === 0 ? (5 << 16) | (8 << 8) | (v.values?.length || isWhole(rows, i) ? 0 : 2) : (1 << 16) | (w << 8);
    o.int(2);
    o.int(w);
    const label = cutUtf8(v.label, MAX_LABEL);
    o.int(label.length ? 1 : 0);
    o.int(0); // no missing values
    o.int(fmt); // print format
    o.int(fmt); // write format
    o.text(shorts[i]!, 8);
    if (label.length) {
      o.int(label.length);
      o.text(label, pad(label.length, 4));
    }
    for (let k = 1; k < slots[i]!; k++) {
      o.int(2);
      o.int(-1);
      o.int(0);
      o.int(0);
      o.int(0);
      o.int(0);
      o.text('', 8);
    }
  });

  // Records 3 + 4: value labels, one set per numeric variable that has them.
  let index = 1;
  vars.forEach((v, i) => {
    const at = index;
    index += slots[i]!;
    if (widths[i] !== 0 || !v.values?.length) return;
    o.int(3);
    o.int(v.values.length);
    for (const { code, label } of v.values) {
      o.dbl(code);
      const l = cutUtf8(label, MAX_VALUE_LABEL);
      const b = Buffer.alloc(pad(l.length + 1, 8), 0x20);
      b[0] = l.length;
      l.copy(b, 1);
      o.raw(b);
    }
    o.int(4);
    o.int(1);
    o.int(at);
  });

  // Record 7.3: machine integer info (little-endian IEEE, UTF-8 = code page 65001).
  o.int(7);
  o.int(3);
  o.int(4);
  o.int(8);
  for (const n of [20, 0, 0, -1, 1, 1, 2, 65001]) o.int(n);
  // Record 7.4: machine floating point info (system missing, highest, lowest).
  o.int(7);
  o.int(4);
  o.int(8);
  o.int(3);
  o.dbl(SYSMIS);
  o.dbl(Number.MAX_VALUE);
  const lowest = Buffer.from([0xfe, 0xff, 0xff, 0xff, 0xff, 0xff, 0xef, 0xff]);
  o.raw(lowest);
  // Record 7.11: display parameters (measure, width, alignment) per dictionary slot of each variable.
  o.int(7);
  o.int(11);
  o.int(4);
  o.int(vars.length * 3);
  vars.forEach((v, i) => {
    const measure = widths[i] !== 0 ? 1 : v.measure === 'scale' ? 3 : v.measure === 'ordinal' ? 2 : v.values?.length ? 1 : 3;
    o.int(measure);
    o.int(Math.min(40, Math.max(8, widths[i] || 8)));
    o.int(widths[i] === 0 ? 1 : 0); // numbers right, text left
  });
  // Record 7.13: long variable names.
  const longNames = Buffer.from(names.map((n, i) => `${shorts[i]}=${n}`).join('\t'), 'utf8');
  o.int(7);
  o.int(13);
  o.int(1);
  o.int(longNames.length);
  o.raw(longNames);
  // Record 7.20: character encoding.
  const enc = Buffer.from('UTF-8', 'ascii');
  o.int(7);
  o.int(20);
  o.int(1);
  o.int(enc.length);
  o.raw(enc);
  // Record 999: end of the dictionary.
  o.int(999);
  o.int(0);

  // The cases, uncompressed: 8 bytes per numeric value, strings padded with spaces.
  for (const r of rows) {
    vars.forEach((_, i) => {
      const v = r[i];
      if (widths[i] === 0) o.dbl(typeof v === 'number' && Number.isFinite(v) ? v : SYSMIS);
      else o.text(v === null || v === undefined ? '' : cutUtf8(String(v), widths[i]!), slots[i]! * 8);
    });
  }
  return o.done();
}

function isWhole(rows: SavCell[][], c: number) {
  return rows.every((r) => {
    const v = r[c];
    return typeof v !== 'number' || Number.isInteger(v);
  });
}
