/**
 * Survey footer (small print under the survey). Plain text works as before; when the footer holds HTML
 * tags, a short allow-list of formatting tags and links is kept (ADR 0065). The parser needs no DOM, so
 * it gives the same result in the browser, in server rendering and in tests, and the result is turned
 * into React elements (never set as raw HTML), so nothing the author types can run as script.
 *
 * Kept: a, b, strong, i, em, u, s, small, br, p, span. Links keep only http, https and mailto addresses
 * (a bare www. address becomes https) and always open in a new tab with rel="noopener noreferrer".
 * Every other attribute (style, class, on* handlers, target) is dropped. Other tags are removed but keep
 * their text; script, style and similar tags are removed with everything inside them.
 */

export type FooterTag = 'a' | 'b' | 'strong' | 'i' | 'em' | 'u' | 's' | 'small' | 'br' | 'p' | 'span';
export type FooterNode = { type: 'text'; text: string } | { type: 'el'; tag: FooterTag; href?: string; children: FooterNode[] };

const ALLOWED = new Set<string>(['a', 'b', 'strong', 'i', 'em', 'u', 's', 'small', 'br', 'p', 'span']);
/** Tags removed together with their content. */
const DROP_WITH_CONTENT = new Set([
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'template',
  'noscript',
  'textarea',
  'title',
  'svg',
  'math',
  'select',
  'option',
  'xmp',
  'noembed',
  'noframes',
  'frameset',
  'head',
]);
const VOID = new Set(['br', 'img', 'hr', 'input', 'meta', 'link', 'source', 'wbr', 'col', 'area', 'base', 'param', 'track', 'embed']);
const MAX_DEPTH = 16;

/** True when the footer has HTML tags or character entities (otherwise it is shown as plain text). */
export function footerHasHtml(text: string): boolean {
  return /<\/?[a-z][^>]*>|<!--|&(?:#\d+|#x[0-9a-f]+|[a-z]+);/i.test(text);
}

const NAMED: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00a0',
  copy: '©',
  reg: '®',
  trade: '™',
  ndash: '–',
  mdash: '—',
  middot: '·',
  bull: '•',
  hellip: '…',
};

/** Decode character entities (&amp;, &#169;, &#xA9; and a few common names); unknown ones stay as typed. */
export function decodeEntities(text: string): string {
  return text.replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] === '#') {
      const n = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      if (!Number.isFinite(n) || n <= 0 || n > 0x10ffff || (n >= 0xd800 && n <= 0xdfff)) return '';
      return String.fromCodePoint(n);
    }
    return NAMED[code.toLowerCase()] ?? whole;
  });
}

/** A safe link address, or undefined: http, https and mailto only; "www.x.com" becomes https://www.x.com. */
export function safeFooterHref(raw: string): string | undefined {
  // Browsers ignore control characters and whitespace inside a scheme ("java\nscript:"), so remove them first.
  // eslint-disable-next-line no-control-regex
  const href = decodeEntities(raw).replace(/[\u0000-\u0020\u007f-\u009f\u200b-\u200f\u2028\u2029\ufeff]/g, '');
  if (!href) return undefined;
  if (/^https?:\/\/[^/\s]/i.test(href)) return href;
  if (/^mailto:[^\s@]+@[^\s@]+$/i.test(href)) return href;
  if (/^www\.[^\s/]+\.[^\s/]+/i.test(href)) return `https://${href}`;
  return undefined;
}

function readAttrs(src: string): Map<string, string> {
  const attrs = new Map<string, string>();
  const re = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    const name = (m[1] ?? '').toLowerCase();
    if (!attrs.has(name)) attrs.set(name, m[2] ?? m[3] ?? m[4] ?? '');
  }
  return attrs;
}

/** Parse a footer into safe nodes. Plain text (no tags) gives one text node, exactly as typed. */
export function parseFooter(input: string): FooterNode[] {
  if (!input) return [];
  if (!footerHasHtml(input)) return [{ type: 'text', text: input }];

  const root: FooterNode & { type: 'el' } = { type: 'el', tag: 'span', children: [] };
  const stack: (FooterNode & { type: 'el' })[] = [root];
  /** Name of a drop-with-content tag we are inside, if any. */
  let skipping: string | null = null;
  /** Allowed tags dropped because they were nested too deep; their end tags must be ignored too. */
  const ignored: string[] = [];
  const pushText = (text: string) => {
    if (!text || skipping) return;
    const parent = stack[stack.length - 1] ?? root;
    const last = parent.children[parent.children.length - 1];
    const decoded = decodeEntities(text);
    if (last && last.type === 'text') last.text += decoded;
    else parent.children.push({ type: 'text', text: decoded });
  };

  const tagRe = /<!--[\s\S]*?(?:-->|$)|<(\/?)([a-zA-Z][a-zA-Z0-9:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>|<![^>]*>|<\?[^>]*>/g;
  let pos = 0;
  let m: RegExpExecArray | null;
  while ((m = tagRe.exec(input))) {
    pushText(input.slice(pos, m.index));
    pos = tagRe.lastIndex;
    if (!m[2]) continue; // comment, doctype or processing instruction
    const attrSrc = m[3] ?? '';
    const closing = m[1] === '/';
    const name = m[2].toLowerCase();

    if (skipping) {
      if (closing && name === skipping) skipping = null;
      continue;
    }
    if (!closing && DROP_WITH_CONTENT.has(name)) {
      if (!/\/\s*$/.test(attrSrc)) skipping = name;
      continue;
    }
    if (!ALLOWED.has(name)) continue; // unknown tag: drop it, keep its text

    if (closing) {
      if (name === 'br') continue;
      const ig = ignored.lastIndexOf(name);
      if (ig !== -1) {
        ignored.splice(ig, 1);
        continue;
      }
      // Close the nearest open tag of this name (and anything left open inside it).
      for (let i = stack.length - 1; i > 0; i--) {
        if ((stack[i] as { tag: string }).tag === name) {
          stack.length = i;
          break;
        }
      }
      continue;
    }

    const parent = stack[stack.length - 1] ?? root;
    if (name === 'br') {
      parent.children.push({ type: 'el', tag: 'br', children: [] });
      continue;
    }
    if (VOID.has(name)) continue;
    if (stack.length > MAX_DEPTH) {
      ignored.push(name);
      continue;
    }
    // A paragraph cannot sit inside another paragraph: close the open one first (as browsers do).
    if (name === 'p') {
      const open = stack.findIndex((n, i) => i > 0 && n.tag === 'p');
      if (open !== -1) stack.length = open;
    }
    const el: FooterNode & { type: 'el' } = { type: 'el', tag: name as FooterTag, children: [] };
    if (name === 'a') {
      const href = safeFooterHref(readAttrs(attrSrc).get('href') ?? '');
      if (href) el.href = href;
    }
    (stack[stack.length - 1] ?? root).children.push(el);
    stack.push(el);
  }
  pushText(input.slice(pos));
  return root.children;
}

/** The footer's words without any tags (for places that can only show text). */
export function footerPlainText(input: string): string {
  const walk = (nodes: FooterNode[]): string =>
    nodes.map((n) => (n.type === 'text' ? n.text : n.tag === 'br' ? '\n' : walk(n.children) + (n.tag === 'p' ? '\n' : ''))).join('');
  return walk(parseFooter(input)).trim();
}

/** Problems to show the author while typing: links whose address was dropped as unsafe or missing. */
export function footerWarnings(input: string): string[] {
  if (!input || !footerHasHtml(input)) return [];
  let bad = 0;
  const walk = (nodes: FooterNode[]) => {
    for (const n of nodes) {
      if (n.type !== 'el') continue;
      if (n.tag === 'a' && !n.href) bad++;
      walk(n.children);
    }
  };
  walk(parseFooter(input));
  return bad
    ? [
        `${bad === 1 ? 'One link has' : `${bad} links have`} no usable address and will show as plain text. ` +
          'Use an address starting with https://, http://, www. or mailto:.',
      ]
    : [];
}
