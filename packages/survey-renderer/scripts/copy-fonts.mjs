// Copies the hosted survey fonts (ADR 0068) into an app's public folder, so the app serves them from its own
// origin at /survey-fonts/ (no Google Fonts or other CDN; the pages' CSP allows font-src 'self' only).
//   node ../../packages/survey-renderer/scripts/copy-fonts.mjs public/survey-fonts
// The list of files comes from src/fonts.ts (SURVEY_FONTS); the files from the @fontsource packages.
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const pkgRoot = join(here, '..');
const out = resolve(process.argv[2] ?? 'public/survey-fonts');

// Read the file names from fonts.ts (no build step needed): every '<name>-latin…normal.woff2' it can produce.
const src = readFileSync(join(pkgRoot, 'src', 'fonts.ts'), 'utf8');
const files = [];
for (const m of src.matchAll(/(variable|statics)\('[^']+', '([a-z0-9-]+)'/g)) {
  const [, kind, base] = m;
  const weights = kind === 'variable' ? ['wght'] : ['400', '700'];
  for (const w of weights) for (const subset of ['latin', 'latin-ext']) files.push(`${base}-${subset}-${w}-normal.woff2`);
}
if (!files.length) throw new Error('No hosted fonts found in src/fonts.ts');

const deps = Object.keys(JSON.parse(readFileSync(join(pkgRoot, 'package.json'), 'utf8')).dependencies ?? {}).filter((d) =>
  d.startsWith('@fontsource'),
);
const dirs = deps.map((d) => join(pkgRoot, 'node_modules', d, 'files'));

mkdirSync(out, { recursive: true });
for (const file of files) {
  const from = dirs.map((d) => join(d, file)).find((p) => existsSync(p));
  if (!from) throw new Error(`Font file ${file} not found in ${deps.join(', ')}`);
  copyFileSync(from, join(out, file));
}
writeFileSync(
  join(out, 'LICENSE.txt'),
  'These fonts are licensed under the SIL Open Font License 1.1 (https://openfontlicense.org), from the @fontsource packages.\n',
);
process.stdout.write(`Copied ${files.length} survey font files to ${out}\n`);

// Panel logos (brand-assets/README.md) go next to the fonts, at /survey-brands/, for branded respondent pages and emails.
const brandsOut = join(dirname(out), 'survey-brands');
mkdirSync(brandsOut, { recursive: true });
const brandFiles = readdirSync(join(pkgRoot, 'brand-assets')).filter((f) => /\.(png|webp)$/.test(f));
for (const f of brandFiles) copyFileSync(join(pkgRoot, 'brand-assets', f), join(brandsOut, f));
process.stdout.write(`Copied ${brandFiles.length} panel logo files to ${brandsOut}\n`);
