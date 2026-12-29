import { describe, expect, it } from 'vitest';
import { footerHasHtml, footerPlainText, footerWarnings, parseFooter, safeFooterHref, type FooterNode } from './footer';

/** Serialize parsed nodes back to HTML so expectations stay readable. */
const html = (nodes: FooterNode[]): string =>
  nodes
    .map((n) => {
      if (n.type === 'text') return n.text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      if (n.tag === 'br') return '<br>';
      const href = n.tag === 'a' && n.href ? ` href="${n.href}"` : '';
      return `<${n.tag}${href}>${html(n.children)}</${n.tag}>`;
    })
    .join('');
const clean = (s: string) => html(parseFooter(s));

describe('survey footer HTML', () => {
  it('keeps plain text footers exactly as typed', () => {
    for (const s of ['Your answers are confidential.', 'Privacy: acme.com/privacy', 'Ages 5 < 18 > 3 & more', 'Tom & Jerry <3']) {
      expect(footerHasHtml(s)).toBe(false);
      expect(parseFooter(s)).toEqual([{ type: 'text', text: s }]);
    }
    expect(parseFooter('')).toEqual([]);
  });

  it('keeps allowed formatting and links', () => {
    expect(clean('<b>Bold</b> <strong>s</strong> <i>i</i> <em>e</em> <u>u</u><br/>next')).toBe(
      '<b>Bold</b> <strong>s</strong> <i>i</i> <em>e</em> <u>u</u><br>next',
    );
    expect(clean('See <a href="https://acme.com/privacy">privacy</a>')).toBe('See <a href="https://acme.com/privacy">privacy</a>');
    expect(clean("<A HREF='http://acme.com'>x</A>")).toBe('<a href="http://acme.com">x</a>');
    expect(clean('<a href=mailto:help@acme.com>mail</a>')).toBe('<a href="mailto:help@acme.com">mail</a>');
    expect(clean('<a href="www.acme.com">site</a>')).toBe('<a href="https://www.acme.com">site</a>');
    expect(clean('<p>One</p><p>Two</p>')).toBe('<p>One</p><p>Two</p>');
  });

  it('drops unsafe link addresses', () => {
    for (const href of [
      'javascript:alert(1)',
      'JaVaScRiPt:alert(1)',
      'java\tscript:alert(1)',
      '&#106;avascript:alert(1)',
      ' javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'vbscript:x',
      '//evil.com',
      '/relative',
      '',
    ]) {
      expect(safeFooterHref(href), href).toBeUndefined();
    }
    expect(clean('<a href="javascript:alert(1)">x</a>')).toBe('<a>x</a>');
    expect(footerWarnings('<a href="javascript:alert(1)">x</a> <a>y</a>')[0]).toMatch(/^2 links/);
    expect(footerWarnings('<a href="https://a.com">ok</a>')).toEqual([]);
    expect(footerWarnings('plain')).toEqual([]);
  });

  it('removes scripts, handlers, styles and unknown tags', () => {
    expect(clean('<script>alert(1)</script>Hi')).toBe('Hi');
    expect(clean('<style>body{display:none}</style>Hi')).toBe('Hi');
    expect(clean('<img src=x onerror=alert(1)>Hi')).toBe('Hi');
    expect(clean('<iframe src="https://evil.com"></iframe>Hi')).toBe('Hi');
    expect(clean('<svg><script>alert(1)</script></svg>Hi')).toBe('Hi');
    expect(clean('<b onclick="alert(1)" style="color:red" class="x">B</b>')).toBe('<b>B</b>');
    expect(clean('<a href="https://a.com" target="_self" onmouseover="x()">A</a>')).toBe('<a href="https://a.com">A</a>');
    expect(clean('<div><h1>Big</h1></div>')).toBe('Big');
    expect(clean('<!-- note -->Hi<!-- open')).toBe('Hi');
    expect(clean('<a href="https://a.com" title="x>y">A</a>')).toBe('<a href="https://a.com">A</a>');
  });

  it('decodes entities as text (never as markup)', () => {
    expect(clean('&lt;script&gt;alert(1)&lt;/script&gt; &copy; 2027')).toBe('&lt;script&gt;alert(1)&lt;/script&gt; © 2027');
    expect(parseFooter('&lt;b&gt;x')).toEqual([{ type: 'text', text: '<b>x' }]);
  });

  it('closes unclosed tags and ignores stray end tags', () => {
    expect(clean('<b>open <i>both')).toBe('<b>open <i>both</i></b>');
    expect(clean('text</b></a> more')).toBe('text more');
    expect(clean('<p>a<p>b')).toBe('<p>a</p><p>b</p>');
  });

  it('limits nesting depth', () => {
    const deep = '<span>'.repeat(50) + 'x' + '</span>'.repeat(50);
    let depth = 0;
    let nodes = parseFooter(deep);
    while (nodes[0]?.type === 'el') {
      depth++;
      nodes = nodes[0].children;
    }
    expect(depth).toBeLessThanOrEqual(16);
    expect(footerPlainText(deep)).toBe('x');
  });

  it('gives the plain text of an HTML footer', () => {
    expect(footerPlainText('<p>Line <b>one</b></p><p>Line two<br>three</p>')).toBe('Line one\nLine two\nthree');
  });
});
