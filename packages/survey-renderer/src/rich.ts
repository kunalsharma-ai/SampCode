/**
 * Rich content of the Welcome and Thank you pages (issue #264). Authors write it in the studio's visual editor
 * or as HTML with inline CSS; respondents see it through this allow-list. Like the footer (footer.ts), the
 * parser needs no DOM, so the browser, server rendering and tests get the same result, and the result is
 * rendered as React elements, never set as raw HTML: nothing the author writes can run as script, load outside
 * content or send data anywhere.
 *
 * Kept: text formatting (b, strong, i, em, u, s, mark, small, sub, sup, span, font), blocks (p, div, h1-h4,
 * blockquote, ul, ol, li, hr, br), links (http, https, mailto; always a new tab) and pictures embedded in the
 * page itself (data:image/png, jpeg, webp or gif; never an outside address). Inline CSS keeps only
 * presentation properties (colour, size, weight, alignment, spacing, borders) with plain values: no url(),
 * expressions, positioning or imports. Everything else is removed and reported, so the studio can warn the
 * author before it is lost.
 */
import { decodeEntities, safeFooterHref } from './footer';

export type RichTag =
  | 'p'
  | 'div'
  | 'span'
  | 'br'
  | 'hr'
  | 'b'
  | 'strong'
  | 'i'
  | 'em'
  | 'u'
  | 's'
  | 'mark'
  | 'small'
  | 'sub'
  | 'sup'
  | 'h1'
  | 'h2'
  | 'h3'
  | 'h4'
  | 'blockquote'
  | 'ul'
  | 'ol'
  | 'li'
  | 'a'
  | 'img';

export type RichNode =
  | { type: 'text'; text: string }
  | {
      type: 'el';
      tag: RichTag;
      href?: string;
      src?: string;
      alt?: string;
      width?: number;
      style?: Record<string, string>;
      children: RichNode[];
    };

export interface RichParse {
  nodes: RichNode[];
  /** What was removed, in words ("<script>", "style url()", "link to javascript:…"), each once. */
  removed: string[];
}

const TAGS = new Set<string>([
  'p',
  'div',
  'span',
  'br',
  'hr',
  'b',
  'strong',
  'i',
  'em',
  'u',
  's',
  'mark',
  'small',
  'sub',
  'sup',
  'h1',
  'h2',
  'h3',
  'h4',
  'blockquote',
  'ul',
  'ol',
  'li',
  'a',
  'img',
]);
/** Tags read as another allowed tag. */
const ALIAS: Record<string, RichTag> = {
  strike: 's',
  del: 's',
  ins: 'u',
  h5: 'h4',
  h6: 'h4',
  center: 'div',
  font: 'span',
  section: 'div',
  article: 'div',
  header: 'div',
  footer: 'div',
};
/** Tags removed with everything inside them. */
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
  'form',
  'button',
  'video',
  'audio',
]);
const VOID = new Set(['br', 'hr', 'img', 'input', 'meta', 'link', 'source', 'wbr', 'col', 'area', 'base', 'param', 'track', 'embed']);
const MAX_DEPTH = 24;
/** Inline CSS properties an author may set. */
const CSS_PROPS = new Set([
  'color',
  'background-color',
  'font-size',
  'font-weight',
  'font-style',
  'font-family',
  'text-decoration',
  'text-decoration-line',
  'text-align',
  'text-transform',
  'letter-spacing',
  'line-height',
  'margin',
  'margin-top',
  'margin-bottom',
  'margin-left',
  'margin-right',
  'padding',
  'padding-top',
  'padding-bottom',
  'padding-left',
  'padding-right',
  'border',
  'border-top',
  'border-bottom',
  'border-left',
  'border-right',
  'border-color',
  'border-width',
  'border-style',
  'border-radius',
  'width',
  'max-width',
  'height',
  'vertical-align',
  'list-style-type',
]);
/** A CSS value made of plain words, numbers, units, colours and commas: nothing that can load or run anything. */
const SAFE_CSS_VALUE = /^[#(),.%'"\w\s/-]{1,200}$/;
const UNSAFE_CSS = /url\s*\(|expression|javascript|@import|\\|behavior|-moz-binding|var\s*\(/i;
const FONT_SIZES: Record<string, string> = {
  '1': '0.75em',
  '2': '0.875em',
  '3': '1em',
  '4': '1.15em',
  '5': '1.5em',
  '6': '2em',
  '7': '2.6em',
};
/** A picture embedded in the page: PNG, JPEG, WebP or GIF as base64. */
const DATA_IMAGE = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+=*$/;

function readAttrs(src: string): Map<string, string> {
  const attrs = new Map<string, string>();
  const re = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    const name = (m[1] ?? '').toLowerCase();
    if (!attrs.has(name)) attrs.set(name, decodeEntities(m[2] ?? m[3] ?? m[4] ?? ''));
  }
  return attrs;
}

/** The safe part of an inline style, and whether anything was dropped. */
export function safeStyle(raw: string): { style: Record<string, string>; dropped: boolean } {
  const style: Record<string, string> = {};
  let dropped = false;
  for (const part of raw.split(';')) {
    if (!part.trim()) continue;
    const i = part.indexOf(':');
    if (i < 0) {
      dropped = true;
      continue;
    }
    const prop = part.slice(0, i).trim().toLowerCase();
    const value = part
      .slice(i + 1)
      .trim()
      .replace(/\s*!important$/i, '');
    if (!CSS_PROPS.has(prop) || !SAFE_CSS_VALUE.test(value) || UNSAFE_CSS.test(value)) {
      dropped = true;
      continue;
    }
    style[prop] = value;
  }
  return { style, dropped };
}

/** Parse rich page content into safe nodes, and list what was removed. */
export function parseRich(input: string): RichParse {
  const removed = new Set<string>();
  const root: RichNode & { type: 'el' } = { type: 'el', tag: 'div', children: [] };
  if (!input) return { nodes: [], removed: [] };
  const stack: (RichNode & { type: 'el' })[] = [root];
  let skipping: string | null = null;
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
    if (!m[2]) continue;
    const attrSrc = m[3] ?? '';
    const closing = m[1] === '/';
    const raw = m[2].toLowerCase();
    if (skipping) {
      if (closing && raw === skipping) skipping = null;
      continue;
    }
    if (!closing && DROP_WITH_CONTENT.has(raw)) {
      removed.add(`<${raw}>`);
      if (!/\/\s*$/.test(attrSrc) && !VOID.has(raw)) skipping = raw;
      continue;
    }
    const name: string = ALIAS[raw] ?? raw;
    if (!TAGS.has(name)) {
      if (!closing && !['html', 'body'].includes(raw)) removed.add(`<${raw}>`);
      continue;
    }
    if (closing) {
      if (VOID.has(name)) continue;
      const ig = ignored.lastIndexOf(name);
      if (ig !== -1) {
        ignored.splice(ig, 1);
        continue;
      }
      for (let i = stack.length - 1; i > 0; i--) {
        if (stack[i]!.tag === name) {
          stack.length = i;
          break;
        }
      }
      continue;
    }
    const parent = stack[stack.length - 1] ?? root;
    const attrs = readAttrs(attrSrc);
    for (const a of attrs.keys()) if (a.startsWith('on')) removed.add('event handlers (on…)');
    const el: RichNode & { type: 'el' } = { type: 'el', tag: name as RichTag, children: [] };
    let style: Record<string, string> = {};
    if (attrs.has('style')) {
      const s = safeStyle(attrs.get('style') ?? '');
      style = s.style;
      if (s.dropped) removed.add('some inline CSS (only colours, sizes, spacing and alignment are kept)');
    }
    // Old-style attributes the visual editor or pasted HTML may use.
    const align = attrs.get('align');
    if (align && /^(left|right|center|justify)$/i.test(align)) style['text-align'] = align.toLowerCase();
    if (raw === 'center') style['text-align'] = 'center';
    if (raw === 'font') {
      const color = attrs.get('color');
      if (color && /^#?[0-9a-z]{3,20}$/i.test(color)) style.color = color;
      const size = FONT_SIZES[attrs.get('size') ?? ''];
      if (size) style['font-size'] = size;
    }
    if (Object.keys(style).length) el.style = style;
    if (name === 'a') {
      const rawHref = attrs.get('href') ?? '';
      const href = safeFooterHref(rawHref);
      if (href) el.href = href;
      else if (rawHref) removed.add(`link to "${rawHref.slice(0, 40)}" (only https, http and mailto links are kept)`);
    }
    if (name === 'img') {
      const src = (attrs.get('src') ?? '').trim();
      if (!DATA_IMAGE.test(src)) {
        removed.add('pictures from outside addresses (upload the picture in the editor instead)');
        continue;
      }
      el.src = src;
      el.alt = (attrs.get('alt') ?? '').slice(0, 200);
      const w = Number(attrs.get('width'));
      if (Number.isFinite(w) && w > 0 && w <= 2000) el.width = Math.round(w);
      parent.children.push(el);
      continue;
    }
    if (name === 'br' || name === 'hr') {
      parent.children.push(el);
      continue;
    }
    if (stack.length > MAX_DEPTH) {
      ignored.push(name);
      continue;
    }
    if (name === 'p') {
      const open = stack.findIndex((n, i) => i > 0 && n.tag === 'p');
      if (open !== -1) stack.length = open;
    }
    parent.children.push(el);
    stack.push(el);
  }
  pushText(input.slice(pos));
  return { nodes: root.children, removed: [...removed] };
}

const escText = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = (s: string) => escText(s).replace(/"/g, '&quot;');
const styleText = (style?: Record<string, string>) =>
  style && Object.keys(style).length
    ? ` style="${escAttr(
        Object.entries(style)
          .map(([k, v]) => `${k}: ${v}`)
          .join('; '),
      )}"`
    : '';

/** Safe nodes back to HTML (what the studio saves, and shows in HTML mode). */
export function richNodesToHtml(nodes: RichNode[]): string {
  return nodes
    .map((n) => {
      if (n.type === 'text') return escText(n.text);
      const st = styleText(n.style);
      if (n.tag === 'br' || n.tag === 'hr') return `<${n.tag}${st}>`;
      if (n.tag === 'img')
        return `<img src="${escAttr(n.src ?? '')}" alt="${escAttr(n.alt ?? '')}"${n.width ? ` width="${n.width}"` : ''}${st}>`;
      const href = n.tag === 'a' && n.href ? ` href="${escAttr(n.href)}"` : '';
      return `<${n.tag}${href}${st}>${richNodesToHtml(n.children)}</${n.tag}>`;
    })
    .join('');
}

/** Content with everything unsafe removed, as HTML. */
export function sanitizeRichHtml(input: string): { html: string; removed: string[] } {
  const r = parseRich(input);
  return { html: richNodesToHtml(r.nodes), removed: r.removed };
}

/** True when the content shows nothing (empty, or only empty tags and spaces). */
export function richIsEmpty(input: string | undefined): boolean {
  if (!input) return true;
  const walk = (nodes: RichNode[]): boolean =>
    nodes.every((n) => (n.type === 'text' ? !n.text.trim() : n.tag !== 'img' && n.tag !== 'hr' && walk(n.children)));
  return walk(parseRich(input).nodes);
}

/** The words of the content without tags (for translators and places that show only text). */
export function richPlainText(input: string): string {
  const block = new Set(['p', 'div', 'h1', 'h2', 'h3', 'h4', 'li', 'blockquote']);
  const walk = (nodes: RichNode[]): string =>
    nodes.map((n) => (n.type === 'text' ? n.text : n.tag === 'br' ? '\n' : walk(n.children) + (block.has(n.tag) ? '\n' : ''))).join('');
  return walk(parseRich(input).nodes)
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
