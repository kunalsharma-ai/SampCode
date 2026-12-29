/**
 * Design import (2026-12 revamp): turn an external design (a CSS or HTML file, a ZIP of a web design
 * with its images, or a SampCode survey/design JSON file) into a survey theme.
 *
 * Security: nothing in the file is executed or rendered. HTML and CSS are only read as text to pick
 * out colours, fonts, corner radius and images; scripts, event handlers, external URLs and fonts are
 * ignored. The result is validated by the same theme schema as a hand-made design, so it can only
 * contain hex colours, enum values and size-capped data: images (PNG, JPEG, WebP).
 */
import JSZip from 'jszip';
import { BACKGROUND_MAX_BYTES, LOGO_MAX_BYTES, THEME_FONTS, themeSchema, type Theme } from '@zapx/survey-schema';
import { BadRequestException } from '../http/errors';

/** Largest file accepted (before base64), and the most a ZIP may unpack to. */
export const DESIGN_IMPORT_MAX_BYTES = 3_000_000;
const ZIP_MAX_ENTRIES = 300;
const ZIP_MAX_TEXT_BYTES = 1_000_000;
const ZIP_MAX_TOTAL_BYTES = 12_000_000;

export interface DesignImportResult {
  theme: Theme;
  /** What was found and used, in plain words, for the person to check. */
  found: string[];
  /** What was ignored (scripts, external fonts or images), in plain words. */
  ignored: string[];
}

type Partial = { [K in keyof Theme]?: Theme[K] };

const IMAGE_TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };

/** #rgb, #rrggbb, rgb()/rgba() to #rrggbb (alpha ignored); null for anything else. */
export function toHex(value: string): string | null {
  const v = value.trim().toLowerCase();
  let m = /^#([0-9a-f]{3})$/.exec(v);
  if (m) return `#${[...m[1]!].map((c) => c + c).join('')}`;
  m = /^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/.exec(v);
  if (m) return `#${m[1]}`;
  m = /^rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})/.exec(v);
  if (m) {
    const parts = [m[1], m[2], m[3]].map((n) => Math.min(255, Number(n)));
    return `#${parts.map((n) => n.toString(16).padStart(2, '0')).join('')}`;
  }
  const named: Record<string, string> = { white: '#ffffff', black: '#000000' };
  return named[v] ?? null;
}

/** Named survey fonts (ADR 0068) by the lower-case family name a CSS file uses. */
const NAMED_FONTS: Record<string, Theme['font']> = {
  arial: 'arial',
  helvetica: 'helvetica',
  'helvetica neue': 'helvetica',
  verdana: 'verdana',
  tahoma: 'tahoma',
  'trebuchet ms': 'trebuchet',
  georgia: 'georgia',
  'times new roman': 'times',
  times: 'times',
  garamond: 'garamond',
  'eb garamond': 'garamond',
  'courier new': 'courier',
  inter: 'inter',
  roboto: 'roboto',
  'open sans': 'open-sans',
  lato: 'lato',
  montserrat: 'montserrat',
  poppins: 'poppins',
  nunito: 'nunito',
  'source sans 3': 'source-sans',
  'source sans pro': 'source-sans',
  merriweather: 'merriweather',
  'playfair display': 'playfair',
};

/**
 * The survey font for a CSS font-family list: the same named font when SampCode offers it (Arial, Inter,
 * Roboto…), else the closest built-in style family.
 */
export function fontFor(family: string): Theme['font'] | null {
  const f = family.toLowerCase();
  const named = NAMED_FONTS[(f.split(',')[0] ?? '').replace(/["']/g, '').trim()];
  if (named) return named;
  if (/mono|courier|consolas|menlo/.test(f)) return 'mono';
  if (/playfair|didot|bodoni|cormorant|garamond/.test(f)) return 'elegant';
  if (/rockwell|roboto slab|slab|arvo|zilla/.test(f)) return 'slab';
  if (/condensed|oswald|bebas|narrow/.test(f)) return 'condensed';
  const first = (f.split(',')[0] ?? '').replace(/["']/g, '').trim();
  if (/georgia|times|merriweather|lora|pt serif|^serif$/.test(first)) return 'serif';
  if (/nunito|quicksand|varela|rounded|comfortaa/.test(f)) return 'rounded';
  if (/montserrat|poppins|futura|avenir|manrope|outfit|geometric|gilroy/.test(f)) return 'geometric';
  if (/open sans|source sans|lato|segoe|frutiger|myriad|humanist|noto sans|fira sans/.test(f)) return 'humanist';
  if (/inter|helvetica|arial|system-ui|-apple-system|roboto/.test(f)) return 'system';
  return null;
}

/** Declarations of the CSS rules whose selector matches `test`. */
function rules(css: string, test: (selector: string) => boolean): Map<string, string> {
  const out = new Map<string, string>();
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const m of clean.matchAll(/([^{}@]+)\{([^{}]*)\}/g)) {
    const selector = m[1]!.trim().toLowerCase();
    if (!selector.split(',').some((s) => test(s.trim()))) continue;
    for (const decl of m[2]!.split(';')) {
      const i = decl.indexOf(':');
      if (i < 0) continue;
      const prop = decl.slice(0, i).trim().toLowerCase();
      const value = decl
        .slice(i + 1)
        .replace(/!important/i, '')
        .trim();
      if (prop && value && !out.has(prop)) out.set(prop, value);
    }
  }
  return out;
}

/** Pull theme values out of CSS text. */
export function themeFromCss(css: string, found: string[]): Partial {
  const t: Partial = {};
  const vars = rules(css, (s) => s === ':root' || s === 'html' || s === 'body');
  const varColor = (re: RegExp) => {
    for (const [k, v] of vars)
      if (k.startsWith('--') && re.test(k)) {
        const hex = toHex(v);
        if (hex) return hex;
      }
    return null;
  };
  const body = rules(css, (s) => s === 'body' || s === 'html');
  const button = rules(
    css,
    (s) => /(^|[\s.#>])(button|\.btn|\.button|\[type=.?submit.?\]|input\[type=.?submit.?\])/.test(s) || /\bbtn\b|button|cta/.test(s),
  );
  const card = rules(css, (s) => /card|panel|container|\.box|form|main/.test(s));

  const accent = varColor(/primary|accent|brand|main|theme/) ?? toHex(button.get('background-color') ?? button.get('background') ?? '');
  if (accent) {
    t.accent = accent;
    found.push(`Accent colour ${accent}`);
  }
  const accent2 = varColor(/secondary|accent-?2|highlight/);
  if (accent2) {
    t.accent2 = accent2;
    found.push(`Second colour ${accent2}`);
  }
  const bg = varColor(/^--(bg|background|page)/) ?? toHex(body.get('background-color') ?? body.get('background') ?? '');
  if (bg) {
    t.background = bg;
    found.push(`Page colour ${bg}`);
  }
  const text = varColor(/^--(text|fg|foreground|body-color|ink)/) ?? toHex(body.get('color') ?? '');
  if (text) {
    t.text = text;
    found.push(`Text colour ${text}`);
  }
  const surface = varColor(/surface|card|panel/) ?? toHex(card.get('background-color') ?? card.get('background') ?? '');
  if (surface) {
    t.surface = surface;
    found.push(`Card colour ${surface}`);
  }

  const gradient = /linear-gradient\(([^)]*)\)/i.exec(body.get('background') ?? body.get('background-image') ?? '');
  if (gradient) {
    const colors = [...gradient[1]!.matchAll(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)/gi)].map((c) => toHex(c[0])).filter((c): c is string => !!c);
    if (colors.length >= 2) {
      t.backgroundStyle = 'gradient';
      t.background = colors[0]!;
      t.background2 = colors[colors.length - 1]!;
      found.push(`Gradient background ${colors[0]} → ${colors[colors.length - 1]}`);
    }
  }
  const family = body.get('font-family') ?? vars.get('--font-family') ?? vars.get('--font');
  const font = family ? fontFor(family) : null;
  if (font) {
    t.font = font;
    found.push(`Font: ${font} (from ${family!.split(',')[0]!.replace(/["']/g, '').trim()})`);
  }
  const radiusValue = vars.get('--radius') ?? vars.get('--border-radius') ?? card.get('border-radius') ?? button.get('border-radius');
  const radius = radiusValue ? /^(\d+(?:\.\d+)?)(px|rem|em)?/.exec(radiusValue) : null;
  if (radius) {
    const px = Math.round(Number(radius[1]) * (radius[2] === 'rem' || radius[2] === 'em' ? 16 : 1));
    if (px >= 999 && button.get('border-radius')) t.buttonShape = 'pill';
    t.radius = Math.max(0, Math.min(28, px));
    found.push(`Corner radius ${t.radius}px`);
  }
  if (/backdrop-filter\s*:\s*blur/i.test(css)) {
    t.cardStyle = 'glass';
    found.push('Frosted glass cards');
  } else if (card.get('box-shadow') && card.get('box-shadow') !== 'none') t.cardStyle = 'elevated';
  return t;
}

const imageDataUrl = (name: string, bytes: Uint8Array): string | null => {
  const ext = name.toLowerCase().split('.').pop() ?? '';
  const type = IMAGE_TYPES[ext];
  return type ? `data:${type};base64,${Buffer.from(bytes).toString('base64')}` : null;
};

/** Notes about content that is never used: scripts, event handlers, external resources. */
function scanIgnored(text: string, ignored: Set<string>) {
  if (/<script\b/i.test(text)) ignored.add('Scripts (never run)');
  if (/\son[a-z]+\s*=/i.test(text)) ignored.add('Event handlers in HTML (never run)');
  if (/@import|<link\b[^>]*stylesheet/i.test(text)) ignored.add('External style sheets (not fetched)');
  if (/@font-face|fonts\.googleapis/i.test(text)) ignored.add('Web fonts (the closest built-in font is used instead)');
  if (/url\(\s*['"]?https?:/i.test(text) || /<img\b[^>]*src=["']?https?:/i.test(text))
    ignored.add('Images on other websites (not fetched)');
}

/** CSS found in an HTML page: <style> blocks and style="" attributes, as rules. */
export function cssFromHtml(html: string): string {
  const blocks = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]);
  const bodyStyle = /<body\b[^>]*\sstyle\s*=\s*"([^"]*)"/i.exec(html)?.[1];
  return [...blocks, bodyStyle ? `body{${bodyStyle}}` : ''].join('\n');
}

/** A SampCode survey file, a design (theme) or a presentation, as JSON. */
function themeFromJson(text: string, found: string[]): Partial {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new BadRequestException('The JSON file could not be read.');
  }
  const o = (data ?? {}) as Record<string, unknown>;
  const candidate =
    (o.presentation as Record<string, unknown> | undefined)?.theme ??
    (o.format === 'sampcode-design' ? o.theme : undefined) ??
    o.theme ??
    o;
  const parsed = themeSchema.safeParse(candidate);
  if (!parsed.success) throw new BadRequestException('The JSON file does not contain a SampCode design.');
  found.push(o.format === 'sampcode-survey' ? 'The design of a SampCode survey file' : 'A SampCode design');
  return parsed.data;
}

/**
 * Read a design file. `data` is the file's bytes; the type comes from the file name. Throws a 400 for
 * files it cannot use.
 */
export async function importDesign(fileName: string, data: Buffer, base: Theme): Promise<DesignImportResult> {
  if (data.length > DESIGN_IMPORT_MAX_BYTES) throw new BadRequestException('The file must be 3 MB or smaller.');
  const ext = fileName.toLowerCase().split('.').pop() ?? '';
  const found: string[] = [];
  const ignored = new Set<string>();
  let patch: Partial = {};

  if (ext === 'json') patch = themeFromJson(data.toString('utf8'), found);
  else if (ext === 'css') {
    const css = data.toString('utf8');
    scanIgnored(css, ignored);
    patch = themeFromCss(css, found);
  } else if (ext === 'html' || ext === 'htm') {
    const html = data.toString('utf8');
    scanIgnored(html, ignored);
    patch = themeFromCss(cssFromHtml(html), found);
  } else if (ext === 'zip') {
    let zip: JSZip;
    try {
      zip = await JSZip.loadAsync(data);
    } catch {
      throw new BadRequestException('The ZIP file could not be opened.');
    }
    const entries = Object.values(zip.files).filter((f) => !f.dir && !/(^|\/)(__macosx|\.)/i.test(f.name));
    if (entries.length > ZIP_MAX_ENTRIES) throw new BadRequestException(`The ZIP file has more than ${ZIP_MAX_ENTRIES} files.`);
    // Sizes from the ZIP directory, checked before anything is unpacked (ZIP bombs).
    const size = (f: JSZip.JSZipObject) => (f as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? Infinity;
    const total = entries.reduce((n, f) => n + Math.min(size(f), ZIP_MAX_TOTAL_BYTES + 1), 0);
    if (total > ZIP_MAX_TOTAL_BYTES) throw new BadRequestException('The ZIP file unpacks to more than 12 MB.');
    let css = '';
    let jsonPatch: Partial | null = null;
    for (const f of entries) {
      const name = f.name.toLowerCase();
      if (/\.(js|mjs|exe|sh|bat|php|py)$/.test(name)) {
        ignored.add('Script and program files (never run)');
        continue;
      }
      if (/\.(css|html?|json)$/.test(name) && size(f) <= ZIP_MAX_TEXT_BYTES) {
        const text = await f.async('string');
        if (name.endsWith('.json')) {
          try {
            jsonPatch = themeFromJson(text, found);
          } catch {
            // Not a design: other JSON files in a web design (manifests, data) are ignored.
          }
        } else {
          scanIgnored(text, ignored);
          css += `\n${name.endsWith('.css') ? text : cssFromHtml(text)}`;
        }
      }
    }
    patch = { ...themeFromCss(css, found), ...(jsonPatch ?? {}) };
    // Images: a file called logo… becomes the logo, the largest other photo (bg, background, hero…) the background.
    const images = entries.filter((f) => /\.(png|jpe?g|webp)$/i.test(f.name));
    const logo = images.find((f) => /(^|\/)[^/]*logo[^/]*$/i.test(f.name) && size(f) <= LOGO_MAX_BYTES);
    if (logo) {
      const url = imageDataUrl(logo.name, await logo.async('uint8array'));
      if (url) {
        patch.logo = url;
        found.push(`Logo from ${logo.name}`);
      }
    }
    const bgImage = images.find((f) => /(^|\/)[^/]*(background|bg|hero|cover)[^/]*$/i.test(f.name) && size(f) <= BACKGROUND_MAX_BYTES);
    if (bgImage) {
      const url = imageDataUrl(bgImage.name, await bgImage.async('uint8array'));
      if (url) {
        patch.backgroundImage = url;
        patch.backgroundStyle = 'image';
        found.push(`Background picture from ${bgImage.name}`);
      }
    }
    const tooBig = images.filter((f) => f !== logo && f !== bgImage && /logo|background|bg|hero|cover/i.test(f.name));
    if (tooBig.length) ignored.add('Images over the size limit (logo 200 KB, background 600 KB) or not named logo/background');
  } else if (IMAGE_TYPES[ext]) {
    if (data.length > LOGO_MAX_BYTES) throw new BadRequestException('A logo must be 200 KB or smaller.');
    patch.logo = imageDataUrl(fileName, data) ?? undefined;
    found.push('Logo');
  } else {
    throw new BadRequestException('Use a CSS, HTML, ZIP, JSON or image (PNG, JPEG, WebP) file.');
  }

  if (!found.length) throw new BadRequestException('No colours, fonts or images could be found in this file.');
  // Keep only valid values: anything the schema refuses is dropped rather than failing the import.
  const theme: Record<string, unknown> = { ...base, preset: 'custom' };
  for (const [k, v] of Object.entries(patch)) {
    const trial = themeSchema.safeParse({ ...theme, [k]: v });
    if (trial.success) theme[k] = v;
  }
  if (theme.font && !(THEME_FONTS as readonly string[]).includes(String(theme.font))) theme.font = 'system';
  return { theme: themeSchema.parse(theme), found, ignored: [...ignored] };
}
