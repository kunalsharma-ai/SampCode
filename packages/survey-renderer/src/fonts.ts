/**
 * Survey fonts (ADR 0068). Three kinds, all chosen in Design > Customize > Text:
 *
 * - style: font stacks of fonts already on the respondent's device (used by the design library);
 * - web-safe: one named font found on almost every computer and phone, with a close fallback;
 * - hosted: open-licence (SIL OFL) fonts that SampCode serves from its own site at /survey-fonts/. The files
 *   come from the @fontsource packages and are copied into each app's public folder at build time
 *   (scripts/copy-fonts.mjs), so respondents' browsers never contact Google or any other third party and the
 *   Content-Security-Policy (font-src 'self') holds. Only the chosen font is downloaded, and text shows in the
 *   fallback font until it arrives (font-display: swap).
 */
import type { Theme } from '@zapx/survey-schema';

export type SurveyFontKind = 'style' | 'web-safe' | 'hosted';

export interface SurveyFont {
  label: string;
  kind: SurveyFontKind;
  /** CSS font-family value. Hosted fonts start with their own family name, served from /survey-fonts/. */
  stack: string;
  /** Hosted fonts: the woff2 files (latin and latin-ext) and the weights they cover. */
  files?: { family: string; weight: string; latin: string; latinExt: string }[];
}

/** Folder (on the app's own origin) that holds the hosted font files. */
export const SURVEY_FONT_PATH = '/survey-fonts/';

const SANS = 'system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif';
const SERIF = 'Georgia,"Times New Roman",serif';

/** A variable font: one file per subset covers every weight. */
function variable(family: string, file: string, fallback: string): Pick<SurveyFont, 'stack' | 'files'> {
  return {
    stack: `"SC ${family}",${fallback}`,
    files: [{ family, weight: '100 900', latin: `${file}-latin-wght-normal.woff2`, latinExt: `${file}-latin-ext-wght-normal.woff2` }],
  };
}

/** A static font: regular and bold files. */
function statics(family: string, file: string, fallback: string): Pick<SurveyFont, 'stack' | 'files'> {
  return {
    stack: `"SC ${family}",${fallback}`,
    files: ['400', '700'].map((weight) => ({
      family,
      weight,
      latin: `${file}-latin-${weight}-normal.woff2`,
      latinExt: `${file}-latin-ext-${weight}-normal.woff2`,
    })),
  };
}

export const SURVEY_FONTS: Record<Theme['font'], SurveyFont> = {
  // Style families (design library).
  system: { label: 'System (default)', kind: 'style', stack: 'system-ui,-apple-system,"Segoe UI",Roboto,sans-serif' },
  humanist: { label: 'Humanist sans', kind: 'style', stack: '"Segoe UI","Gill Sans","Trebuchet MS",Candara,Optima,sans-serif' },
  rounded: {
    label: 'Rounded',
    kind: 'style',
    stack: 'ui-rounded,"SF Pro Rounded","Nunito","Varela Round","Arial Rounded MT Bold",system-ui,sans-serif',
  },
  serif: { label: 'Serif', kind: 'style', stack: 'Charter,"Bitstream Charter","Sitka Text",Cambria,Georgia,serif' },
  geometric: {
    label: 'Geometric sans',
    kind: 'style',
    stack: '"Avenir Next","Avenir","Montserrat","Century Gothic","Futura",system-ui,sans-serif',
  },
  slab: { label: 'Slab serif', kind: 'style', stack: '"Roboto Slab","Rockwell","Zilla Slab","Courier New",Georgia,serif' },
  mono: { label: 'Monospace', kind: 'style', stack: 'ui-monospace,"SF Mono","JetBrains Mono","Cascadia Code",Menlo,Consolas,monospace' },
  condensed: {
    label: 'Condensed',
    kind: 'style',
    stack: '"Bahnschrift","Roboto Condensed","Arial Narrow","Helvetica Neue",system-ui,sans-serif',
  },
  elegant: {
    label: 'Elegant serif',
    kind: 'style',
    stack: '"Didot","Bodoni MT","Playfair Display","Iowan Old Style","Palatino Linotype",Georgia,serif',
  },
  // Web-safe named fonts.
  arial: { label: 'Arial', kind: 'web-safe', stack: 'Arial,"Helvetica Neue",Helvetica,"Liberation Sans",sans-serif' },
  helvetica: { label: 'Helvetica', kind: 'web-safe', stack: '"Helvetica Neue",Helvetica,Arial,"Liberation Sans",sans-serif' },
  verdana: { label: 'Verdana', kind: 'web-safe', stack: 'Verdana,Geneva,"DejaVu Sans",sans-serif' },
  tahoma: { label: 'Tahoma', kind: 'web-safe', stack: 'Tahoma,Verdana,Geneva,"DejaVu Sans",sans-serif' },
  trebuchet: { label: 'Trebuchet MS', kind: 'web-safe', stack: '"Trebuchet MS","Lucida Grande","Lucida Sans Unicode",sans-serif' },
  georgia: { label: 'Georgia', kind: 'web-safe', stack: 'Georgia,"Times New Roman","DejaVu Serif",serif' },
  times: { label: 'Times New Roman', kind: 'web-safe', stack: '"Times New Roman",Times,"Liberation Serif",serif' },
  garamond: { label: 'Garamond', kind: 'web-safe', stack: 'Garamond,"EB Garamond","Apple Garamond",Baskerville,Georgia,serif' },
  courier: { label: 'Courier New', kind: 'web-safe', stack: '"Courier New",Courier,"Liberation Mono",monospace' },
  // Fonts served by SampCode.
  inter: { label: 'Inter', kind: 'hosted', ...variable('Inter', 'inter', SANS) },
  roboto: { label: 'Roboto', kind: 'hosted', ...variable('Roboto', 'roboto', SANS) },
  'open-sans': { label: 'Open Sans', kind: 'hosted', ...variable('Open Sans', 'open-sans', SANS) },
  lato: { label: 'Lato', kind: 'hosted', ...statics('Lato', 'lato', SANS) },
  montserrat: { label: 'Montserrat', kind: 'hosted', ...variable('Montserrat', 'montserrat', SANS) },
  poppins: { label: 'Poppins', kind: 'hosted', ...statics('Poppins', 'poppins', SANS) },
  nunito: { label: 'Nunito', kind: 'hosted', ...variable('Nunito', 'nunito', SANS) },
  'source-sans': { label: 'Source Sans 3', kind: 'hosted', ...variable('Source Sans 3', 'source-sans-3', SANS) },
  merriweather: { label: 'Merriweather', kind: 'hosted', ...variable('Merriweather', 'merriweather', SERIF) },
  playfair: { label: 'Playfair Display', kind: 'hosted', ...variable('Playfair Display', 'playfair-display', SERIF) },
};

export const SURVEY_FONT_KIND_NAMES: Record<SurveyFontKind, string> = {
  style: 'Style families',
  'web-safe': 'Standard fonts (on every device)',
  hosted: 'Web fonts (served by SampCode)',
};

/** Every hosted font file name, for the build-time copy script and tests. */
export function hostedFontFiles(): string[] {
  return Object.values(SURVEY_FONTS).flatMap((f) => (f.files ?? []).flatMap((x) => [x.latin, x.latinExt]));
}

const LATIN =
  'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';
const LATIN_EXT =
  'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF';

/**
 * @font-face rules for a hosted font ('' for any other). Built only from the fixed catalogue above, never from
 * survey text, so it cannot inject CSS. Browsers download a file only when text on the page needs it.
 */
export function fontFaceCss(font: Theme['font'] | undefined): string {
  const f = font ? SURVEY_FONTS[font] : undefined;
  if (!f?.files) return '';
  return f.files
    .flatMap((x) =>
      [
        [x.latin, LATIN],
        [x.latinExt, LATIN_EXT],
      ].map(
        ([file, range]) =>
          `@font-face{font-family:"SC ${x.family}";font-style:normal;font-weight:${x.weight};font-display:swap;src:url("${SURVEY_FONT_PATH}${file}") format("woff2");unicode-range:${range}}`,
      ),
    )
    .join('');
}

/** The CSS font-family value of a theme font (the system stack for unknown values). */
export function fontStack(font: Theme['font'] | undefined): string {
  return (font && SURVEY_FONTS[font]?.stack) || SURVEY_FONTS.system.stack;
}
