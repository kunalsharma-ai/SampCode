import { describe, expect, it } from 'vitest';
import { WELCOME_TEMPLATES, THANK_YOU_TEMPLATES } from '@zapx/survey-schema';
import { parseRich, richIsEmpty, richPlainText, sanitizeRichHtml } from './rich';

/** Issue #264: Welcome and Thank you page content keeps formatting but never anything unsafe. */
describe('rich page content', () => {
  it('keeps formatting, lists, headings, alignment, colours and links', () => {
    const html =
      '<h2 style="text-align: center; color: #1d4ed8">Hello</h2><p><b>Bold</b> <i>it</i> <u>u</u> <span style="background-color: rgb(255, 245, 157); font-size: x-large">mark</span></p>' +
      '<ul><li>One</li></ul><ol><li>Two</li></ol><p><a href="https://www.sampledge.com">site</a></p>';
    const r = sanitizeRichHtml(html);
    expect(r.removed).toEqual([]);
    expect(r.html).toContain('<h2 style="text-align: center; color: #1d4ed8">Hello</h2>');
    expect(r.html).toContain('<b>Bold</b>');
    expect(r.html).toContain('background-color: rgb(255, 245, 157); font-size: x-large');
    expect(r.html).toContain('<a href="https://www.sampledge.com">site</a>');
    expect(r.html).toContain('<ul><li>One</li></ul><ol><li>Two</li></ol>');
  });

  it('removes scripts, handlers, unsafe CSS, javascript links and outside pictures, and says so', () => {
    const r = sanitizeRichHtml(
      '<p onclick="alert(1)">Hi<script>alert(2)</script></p><a href="javascript:alert(3)">x</a>' +
        '<div style="position: fixed; background-image: url(https://evil.example/x.png); color: red">y</div>' +
        '<img src="https://evil.example/track.gif"><iframe src="https://evil.example"></iframe><form><input></form>',
    );
    expect(r.html).not.toMatch(/script|onclick|javascript|position|url\(|iframe|evil|form|input/);
    expect(r.html).toContain('<p>Hi</p>');
    expect(r.html).toContain('<div style="color: red">y</div>');
    expect(r.removed.join(' ')).toMatch(/<script>/);
    expect(r.removed.join(' ')).toMatch(/event handlers/);
    expect(r.removed.join(' ')).toMatch(/javascript/);
    expect(r.removed.join(' ')).toMatch(/outside addresses/);
    expect(r.removed.join(' ')).toMatch(/<iframe>/);
  });

  it('keeps pictures embedded in the page', () => {
    const png = 'data:image/png;base64,iVBORw0KGgo=';
    const r = parseRich(`<p><img src="${png}" alt="Logo" width="120"></p>`);
    expect(r.removed).toEqual([]);
    expect(JSON.stringify(r.nodes)).toContain(png);
    expect(sanitizeRichHtml(`<img src="${png}" alt="Logo">`).html).toBe(`<img src="${png}" alt="Logo">`);
  });

  it('reads old editor markup (font, align, center) as styles', () => {
    expect(sanitizeRichHtml('<font color="#ff0000" size="5">Big</font><p align="right">R</p><center>C</center>').html).toBe(
      '<span style="color: #ff0000; font-size: 1.5em">Big</span><p style="text-align: right">R</p><div style="text-align: center">C</div>',
    );
  });

  it('is stable: sanitizing twice gives the same HTML', () => {
    for (const t of [...WELCOME_TEMPLATES, ...THANK_YOU_TEMPLATES]) {
      const once = sanitizeRichHtml(t.content);
      expect({ key: t.key, removed: once.removed }).toEqual({ key: t.key, removed: [] });
      expect(sanitizeRichHtml(once.html).html).toBe(once.html);
    }
  });

  it('knows empty content and plain text', () => {
    expect(richIsEmpty('<p> </p><br>')).toBe(true);
    expect(richIsEmpty('<p>Hi</p>')).toBe(false);
    expect(richPlainText('<h2>Hi</h2><p>there &amp; you</p>')).toBe('Hi\nthere & you');
  });
});
