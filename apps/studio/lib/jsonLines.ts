/**
 * Line numbers for the JSON editor (Kunal, 2026-12-31): a small JSON reader that keeps track of where
 * every value starts, so a syntax error and every schema problem can be shown as "Line 12: …", like a
 * code editor does. It reads data only; nothing in the text runs.
 */

export interface JsonSyntaxError {
  line: number;
  column: number;
  message: string;
}

export type JsonLinesResult = { ok: true; value: unknown; lines: Map<string, number> } | { ok: false; error: JsonSyntaxError };

class Fail extends Error {
  constructor(
    message: string,
    readonly at: number,
  ) {
    super(message);
  }
}

/** Parse `text` as JSON. On success `lines` maps each value's path (keys joined with ".") to its line. */
export function parseJsonWithLines(text: string): JsonLinesResult {
  const lines = new Map<string, number>();
  // Line starts, to turn an offset into a line number.
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) starts.push(i + 1);
  const lineOf = (at: number) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid]! <= at) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
  let i = 0;
  const ws = () => {
    while (i < text.length && ' \t\n\r'.includes(text[i]!)) i++;
  };
  const show = (c: string | undefined) => (c === undefined ? 'the end of the text' : `"${c}"`);
  const expect = (c: string, what: string) => {
    ws();
    if (text[i] !== c) throw new Fail(`Expected ${what}, found ${show(text[i])}`, i);
    i++;
  };
  const str = (): string => {
    const start = i;
    i++; // opening quote
    let out = '';
    while (i < text.length) {
      const c = text[i]!;
      if (c === '"') {
        i++;
        return out;
      }
      if (c === '\n') throw new Fail('A text value is not closed with " before the line ends', start);
      if (c === '\\') {
        const e = text[i + 1];
        const map: Record<string, string> = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' };
        if (e === 'u') {
          const hex = text.slice(i + 2, i + 6);
          if (!/^[0-9a-fA-F]{4}$/.test(hex)) throw new Fail('Bad \\u escape in a text value', i);
          out += String.fromCharCode(parseInt(hex, 16));
          i += 6;
          continue;
        }
        if (e === undefined || !(e in map)) throw new Fail(`Bad escape "\\${e ?? ''}" in a text value`, i);
        out += map[e];
        i += 2;
        continue;
      }
      out += c;
      i++;
    }
    throw new Fail('A text value is not closed with "', start);
  };
  const value = (path: string): unknown => {
    ws();
    lines.set(path, lineOf(i));
    const c = text[i];
    if (c === '{') {
      i++;
      const obj: Record<string, unknown> = {};
      ws();
      if (text[i] === '}') {
        i++;
        return obj;
      }
      for (;;) {
        ws();
        if (text[i] !== '"') {
          throw new Fail(
            text[i] === '}'
              ? 'Remove the comma before "}" (a trailing comma is not allowed in JSON)'
              : `Expected a "quoted" property name, found ${show(text[i])}`,
            i,
          );
        }
        const keyAt = i;
        const key = str();
        const child = path ? `${path}.${key}` : key;
        expect(':', '":" after the property name');
        obj[key] = value(child);
        lines.set(child, lineOf(keyAt));
        ws();
        if (text[i] === ',') {
          i++;
          continue;
        }
        if (text[i] === '}') {
          i++;
          return obj;
        }
        throw new Fail(`Expected "," or "}" after a property value, found ${show(text[i])}`, i);
      }
    }
    if (c === '[') {
      i++;
      const arr: unknown[] = [];
      ws();
      if (text[i] === ']') {
        i++;
        return arr;
      }
      for (;;) {
        ws();
        if (text[i] === ']') throw new Fail('Remove the comma before "]" (a trailing comma is not allowed in JSON)', i);
        arr.push(value(path ? `${path}.${arr.length}` : String(arr.length)));
        ws();
        if (text[i] === ',') {
          i++;
          continue;
        }
        if (text[i] === ']') {
          i++;
          return arr;
        }
        throw new Fail(`Expected "," or "]" in a list, found ${show(text[i])}`, i);
      }
    }
    if (c === '"') return str();
    const lit = /^(-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)/.exec(text.slice(i, i + 400));
    if (lit) {
      i += lit[0].length;
      return JSON.parse(lit[0]);
    }
    if (c === "'") throw new Fail('Use double quotes ("), not single quotes, in JSON', i);
    throw new Fail(`Unexpected ${show(c)}: expected a value (text, number, true, false, null, { } or [ ])`, i);
  };
  try {
    const v = value('');
    ws();
    if (i < text.length) throw new Fail(`Unexpected ${show(text[i])} after the end of the JSON`, i);
    return { ok: true, value: v, lines };
  } catch (e) {
    if (!(e instanceof Fail)) throw e;
    const line = lineOf(e.at);
    return { ok: false, error: { line, column: e.at - starts[line - 1]! + 1, message: e.message } };
  }
}

/** The line of `path` in the text, or of its nearest parent that is there (a missing property points at its object). */
export function lineOfPath(lines: Map<string, number>, path: string): number {
  const parts = path ? path.split('.') : [];
  while (parts.length) {
    const hit = lines.get(parts.join('.'));
    if (hit !== undefined) return hit;
    parts.pop();
  }
  return lines.get('') ?? 1;
}
