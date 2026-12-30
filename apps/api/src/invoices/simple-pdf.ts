/**
 * A very small PDF writer for invoices (ADR 0070): A4 pages, Helvetica text, lines and filled boxes.
 * No dependency and no fonts to ship: the 14 standard PDF fonts are in every reader. Text outside
 * Latin-1 prints as "?" (invoice text is short and mostly numbers and names).
 */
const A4 = { w: 595.28, h: 841.89 };

/** Average Helvetica glyph widths (per 1000 em) for right-aligning numbers; close enough for invoices. */
const WIDTH: Record<string, number> = { ' ': 278, '.': 278, ',': 278, '-': 333, ':': 278, '%': 889, '(': 333, ')': 333, '/': 278 };
const charWidth = (c: string, bold: boolean) => {
  if (WIDTH[c] !== undefined) return WIDTH[c]!;
  if (/[0-9]/.test(c)) return 556;
  if (/[A-Z]/.test(c)) return bold ? 700 : 667;
  if (/[il]/.test(c)) return 222;
  if (/[mw]/.test(c)) return 833;
  return bold ? 590 : 556;
};

export function textWidth(text: string, size: number, bold = false): number {
  let w = 0;
  for (const c of text) w += charWidth(c, bold);
  return (w * size) / 1000;
}

const esc = (s: string) =>
  [...s]
    .map((c) => {
      const code = c.codePointAt(0)!;
      if (code > 255 || code < 32) return '?';
      if (c === '(' || c === ')' || c === '\\') return `\\${c}`;
      return code > 126 ? `\\${code.toString(8).padStart(3, '0')}` : c;
    })
    .join('');

export class SimplePdf {
  private pages: string[][] = [[]];
  readonly width = A4.w;
  readonly height = A4.h;

  private get ops() {
    return this.pages[this.pages.length - 1]!;
  }

  addPage() {
    this.pages.push([]);
  }

  /** y is measured from the top of the page. */
  text(
    x: number,
    y: number,
    text: string,
    opts: { size?: number; bold?: boolean; align?: 'left' | 'right'; color?: [number, number, number] } = {},
  ) {
    const size = opts.size ?? 10;
    const left = opts.align === 'right' ? x - textWidth(text, size, opts.bold) : x;
    const [r, g, b] = opts.color ?? [0.1, 0.1, 0.12];
    this.ops.push(
      `BT ${r} ${g} ${b} rg /${opts.bold ? 'F2' : 'F1'} ${size} Tf ${left.toFixed(2)} ${(this.height - y).toFixed(2)} Td (${esc(text)}) Tj ET`,
    );
  }

  line(x1: number, y1: number, x2: number, y2: number, gray = 0.8) {
    this.ops.push(
      `${gray} G 0.6 w ${x1.toFixed(2)} ${(this.height - y1).toFixed(2)} m ${x2.toFixed(2)} ${(this.height - y2).toFixed(2)} l S`,
    );
  }

  box(x: number, y: number, w: number, h: number, rgb: [number, number, number]) {
    this.ops.push(`${rgb.join(' ')} rg ${x.toFixed(2)} ${(this.height - y - h).toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`);
  }

  /** Splits text into lines that fit `width` (words longer than a line are cut). */
  wrap(text: string, size: number, width: number, bold = false): string[] {
    const out: string[] = [];
    for (const para of text.split(/\r?\n/)) {
      let cur = '';
      for (const word of para.split(/\s+/).filter(Boolean)) {
        const next = cur ? `${cur} ${word}` : word;
        if (textWidth(next, size, bold) <= width) cur = next;
        else {
          if (cur) out.push(cur);
          cur = word;
        }
      }
      out.push(cur);
    }
    return out;
  }

  toBuffer(): Buffer {
    const objs: string[] = [];
    const add = (s: string) => objs.push(s) - 1 + 1; // object numbers start at 1
    const catalog = add('');
    const pagesObj = add('');
    const f1 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    const f2 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    const kids: number[] = [];
    for (const ops of this.pages) {
      const content = ops.join('\n');
      const stream = add(`<< /Length ${Buffer.byteLength(content, 'latin1')} >>\nstream\n${content}\nendstream`);
      kids.push(
        add(
          `<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 ${this.width} ${this.height}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> >> /Contents ${stream} 0 R >>`,
        ),
      );
    }
    objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`;
    objs[pagesObj - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;
    let out = '%PDF-1.4\n';
    const offsets: number[] = [];
    objs.forEach((o, i) => {
      offsets.push(Buffer.byteLength(out, 'latin1'));
      out += `${i + 1} 0 obj\n${o}\nendobj\n`;
    });
    const xref = Buffer.byteLength(out, 'latin1');
    out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
    out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    return Buffer.from(out, 'latin1');
  }
}
