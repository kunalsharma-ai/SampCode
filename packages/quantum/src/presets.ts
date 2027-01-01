/**
 * The Quantum theme presets: 19 families (Neon AI, the default, the original ten, five from the
 * SampCode blueprint's Theme Studio, and three clean light themes from the 2026-12 revamp). Each preset is a colour family with a dark and a light scheme, so
 * the person's light/dark/system choice works with every preset. Only key colours are listed here:
 * the theme engine derives the remaining tokens and corrects anything that would miss WCAG contrast.
 */

export const PRESET_IDS = [
  'sampcode-pro',
  'neon-ai',
  'quantum-midnight',
  'aurora-intelligence',
  'obsidian-elite',
  'cyber-pulse',
  'arctic-glass',
  'royal-amethyst',
  'solar-titanium',
  'oceanic-intelligence',
  'minimal-executive',
  'adaptive-dynamic',
  'holographic-glass',
  'forest-intelligence',
  'sunset-fusion',
  'obsidian-gold',
  'crimson-carbon',
  'classic-blue',
  'lavender-white',
  'corporate-slate',
  // 2026-12-31 UI redesign: the eight signature multicolour themes.
  'midnight-aurora',
  'oceanic-glass',
  'emerald-luxe',
  'cyber-neon',
  'royal-purple',
  'arctic-minimal',
  'cosmic-dark',
] as const;

export type PresetId = (typeof PRESET_IDS)[number];

export interface SchemeSeed {
  bg: string;
  surface: string;
  text: string;
  /** Primary accent for this scheme (fills, links, focus). Falls back to the preset accent. */
  accent?: string;
}

export interface ThemePreset {
  id: PresetId;
  name: string;
  description: string;
  /** The scheme the preset was designed around; used for its gallery card. */
  native: 'dark' | 'light';
  /** Primary, secondary and tertiary accents. The last two are decorative (gradients, mesh light). */
  accents: [string, string, string];
  dark: SchemeSeed;
  light: SchemeSeed;
  /** True when the person's custom accent drives the theme (Adaptive Dynamic). */
  usesCustomAccent?: boolean;
  /**
   * Signature themes (2026-12-31 redesign): a fourth colour for the multicolour aurora backdrop and
   * gradient highlights. Decorative only; text never sits on it without a solid panel.
   */
  glow?: string;
}

export const PRESETS: Record<PresetId, ThemePreset> = {
  // Kunal 2027-01-01: one calm, professional look for the whole platform (the default).
  'sampcode-pro': {
    id: 'sampcode-pro',
    name: 'SampCode Professional',
    description: 'Soft off-white, slate text and one calm blue: the standard SampCode look.',
    native: 'light',
    accents: ['#3f5bd8', '#5b7cfa', '#12a27a'],
    glow: '#c7d2fe',
    dark: { bg: '#0f1420', surface: '#171d2b', text: '#e6e9f0', accent: '#7b93fb' },
    light: { bg: '#f5f6f9', surface: '#ffffff', text: '#1c2434', accent: '#3f5bd8' },
  },
  'neon-ai': {
    id: 'neon-ai',
    name: 'Neon AI',
    description: 'Deep indigo glass with violet, magenta and cyan neon light.',
    native: 'dark',
    accents: ['#7c5cff', '#e046f0', '#22d3ee'],
    dark: { bg: '#090620', surface: '#140f3a', text: '#efeaff' },
    light: { bg: '#f5f2ff', surface: '#ffffff', text: '#1a1240', accent: '#6d28d9' },
  },
  'quantum-midnight': {
    id: 'quantum-midnight',
    name: 'Quantum Midnight',
    description: 'Deep navy with electric blue and violet light.',
    native: 'dark',
    accents: ['#4f7dff', '#8b5cf6', '#38bdf8'],
    dark: { bg: '#070b1a', surface: '#0e1530', text: '#e8ecfb' },
    light: { bg: '#f3f5fd', surface: '#ffffff', text: '#0f1530', accent: '#2f5bea' },
  },
  'aurora-intelligence': {
    id: 'aurora-intelligence',
    name: 'Aurora Intelligence',
    description: 'Teal and emerald gradients over a cool blue base.',
    native: 'dark',
    accents: ['#14b8a6', '#10b981', '#3b82f6'],
    dark: { bg: '#03141a', surface: '#0a2028', text: '#e3f6f3' },
    light: { bg: '#f0f9f7', surface: '#ffffff', text: '#0b2422', accent: '#0f766e' },
  },
  'obsidian-elite': {
    id: 'obsidian-elite',
    name: 'Obsidian Elite',
    description: 'Charcoal and graphite with platinum detail.',
    native: 'dark',
    accents: ['#cfd5df', '#8a93a3', '#eef1f5'],
    dark: { bg: '#0b0c0f', surface: '#15171c', text: '#eceef2' },
    light: { bg: '#f4f5f7', surface: '#ffffff', text: '#15171c', accent: '#383e4a' },
  },
  'cyber-pulse': {
    id: 'cyber-pulse',
    name: 'Cyber Pulse',
    description: 'Midnight black with cyan and magenta energy.',
    native: 'dark',
    accents: ['#22d3ee', '#e040fb', '#7c3aed'],
    dark: { bg: '#05050a', surface: '#0e0e18', text: '#eef0fb' },
    light: { bg: '#f6f6fb', surface: '#ffffff', text: '#11111c', accent: '#0e7490' },
  },
  'arctic-glass': {
    id: 'arctic-glass',
    name: 'Arctic Glass',
    description: 'White, ice blue and silver. Bright and calm.',
    native: 'light',
    accents: ['#2b8ad6', '#94a3b8', '#7dd3fc'],
    dark: { bg: '#0a1119', surface: '#111b26', text: '#e6eef6', accent: '#5fb2f0' },
    light: { bg: '#eef4f9', surface: '#ffffff', text: '#0e1b28' },
  },
  'royal-amethyst': {
    id: 'royal-amethyst',
    name: 'Royal Amethyst',
    description: 'Dark purple and lavender with gold accents.',
    native: 'dark',
    accents: ['#a78bfa', '#f2c14e', '#7c3aed'],
    dark: { bg: '#110a1d', surface: '#1b122d', text: '#f1ecfb' },
    light: { bg: '#f7f4fc', surface: '#ffffff', text: '#1e1530', accent: '#6d28d9' },
  },
  'solar-titanium': {
    id: 'solar-titanium',
    name: 'Solar Titanium',
    description: 'Graphite and warm gray lit by amber.',
    native: 'dark',
    accents: ['#f59e0b', '#fbbf24', '#a8a29e'],
    dark: { bg: '#11100f', surface: '#1b1917', text: '#f3efe9' },
    light: { bg: '#f8f6f2', surface: '#ffffff', text: '#1f1b16', accent: '#b45309' },
  },
  'oceanic-intelligence': {
    id: 'oceanic-intelligence',
    name: 'Oceanic Intelligence',
    description: 'Deep ocean blue with turquoise currents.',
    native: 'dark',
    accents: ['#0ea5e9', '#2dd4bf', '#1d4ed8'],
    dark: { bg: '#03111f', surface: '#081d33', text: '#e4f1fb' },
    light: { bg: '#f0f7fb', surface: '#ffffff', text: '#082033', accent: '#0369a1' },
  },
  'minimal-executive': {
    id: 'minimal-executive',
    name: 'Minimal Executive',
    description: 'White and slate with understated accents.',
    native: 'light',
    accents: ['#3d5a80', '#64748b', '#94a3b8'],
    dark: { bg: '#0f1115', surface: '#171a20', text: '#e8eaee', accent: '#8aa4c8' },
    light: { bg: '#f8fafc', surface: '#ffffff', text: '#111827' },
  },
  'adaptive-dynamic': {
    id: 'adaptive-dynamic',
    name: 'Adaptive Dynamic',
    description: 'Built around the accent colour you choose.',
    native: 'dark',
    accents: ['#6366f1', '#ec4899', '#22d3ee'],
    dark: { bg: '#0a0b10', surface: '#14151d', text: '#ebecf3' },
    light: { bg: '#f6f6f9', surface: '#ffffff', text: '#14151d' },
    usesCustomAccent: true,
  },
  'holographic-glass': {
    id: 'holographic-glass',
    name: 'Holographic Glass',
    description: 'Frosted pearl glass with iridescent pink, cyan and lilac light.',
    native: 'light',
    accents: ['#8b5cf6', '#ec4899', '#06b6d4'],
    dark: { bg: '#0d0b18', surface: '#191628', text: '#f1effa', accent: '#b69cff' },
    light: { bg: '#f4f2fb', surface: '#ffffff', text: '#1b1730', accent: '#6d28d9' },
  },
  'forest-intelligence': {
    id: 'forest-intelligence',
    name: 'Forest Intelligence',
    description: 'Deep pine green with moss and fresh lime highlights.',
    native: 'dark',
    accents: ['#22c55e', '#84cc16', '#14b8a6'],
    dark: { bg: '#06120c', surface: '#0d1f16', text: '#e6f4ea' },
    light: { bg: '#f1f8f3', surface: '#ffffff', text: '#0e2016', accent: '#15803d' },
  },
  'sunset-fusion': {
    id: 'sunset-fusion',
    name: 'Sunset Fusion',
    description: 'Dusky plum fading into coral, orange, pink and purple.',
    native: 'dark',
    accents: ['#fb7185', '#f97316', '#c026d3'],
    glow: '#f472b6',
    dark: { bg: '#170a14', surface: '#24111f', text: '#fbecef' },
    light: { bg: '#fdf4f3', surface: '#ffffff', text: '#2a1220', accent: '#be123c' },
  },
  'obsidian-gold': {
    id: 'obsidian-gold',
    name: 'Obsidian Gold',
    description: 'Black volcanic glass with polished gold.',
    native: 'dark',
    accents: ['#d4a72c', '#f5d061', '#8a6d1f'],
    dark: { bg: '#080706', surface: '#14120e', text: '#f5efe2' },
    light: { bg: '#faf7f0', surface: '#ffffff', text: '#1d1a12', accent: '#8a6410' },
  },
  'crimson-carbon': {
    id: 'crimson-carbon',
    name: 'Crimson Carbon',
    description: 'Carbon black weave with crimson and steel.',
    native: 'dark',
    accents: ['#ef4444', '#f43f5e', '#94a3b8'],
    dark: { bg: '#0b0a0b', surface: '#171415', text: '#f3eded' },
    light: { bg: '#f8f5f5', surface: '#ffffff', text: '#1f1416', accent: '#b91c1c' },
  },
  // ---- 2026-12 revamp: clean light themes ----
  'classic-blue': {
    id: 'classic-blue',
    name: 'Classic Blue',
    description: 'Crisp white with a confident blue: bright, simple and familiar.',
    native: 'light',
    accents: ['#2563eb', '#0ea5e9', '#6366f1'],
    dark: { bg: '#0a1020', surface: '#111a2e', text: '#e7edf9', accent: '#60a5fa' },
    light: { bg: '#f5f8fd', surface: '#ffffff', text: '#0f1a2e', accent: '#1d4ed8' },
  },
  'lavender-white': {
    id: 'lavender-white',
    name: 'Lavender White',
    description: 'Soft white and lilac with a rich purple accent.',
    native: 'light',
    accents: ['#7c3aed', '#a855f7', '#ec4899'],
    dark: { bg: '#110c1d', surface: '#1b142c', text: '#f1ecfb', accent: '#c4b5fd' },
    light: { bg: '#f8f6fd', surface: '#ffffff', text: '#1d1530', accent: '#6d28d9' },
  },
  'corporate-slate': {
    id: 'corporate-slate',
    name: 'Corporate Slate',
    description: 'Neutral greys and a navy accent for a formal, businesslike look.',
    native: 'light',
    accents: ['#1e3a8a', '#0f766e', '#64748b'],
    dark: { bg: '#0d1117', surface: '#161b22', text: '#e6edf3', accent: '#7aa2f7' },
    light: { bg: '#f3f4f6', surface: '#ffffff', text: '#111827', accent: '#1e3a8a' },
  },

  // ---- 2026-12-31 UI redesign: signature multicolour themes ----
  'midnight-aurora': {
    id: 'midnight-aurora',
    name: 'Midnight Aurora',
    description: 'Deep navy lit by violet, purple and cyan aurora light.',
    native: 'dark',
    accents: ['#7b6bff', '#22d3ee', '#c084fc'],
    glow: '#3b82f6',
    dark: { bg: '#050a1c', surface: '#0c1431', text: '#eaf0ff' },
    light: { bg: '#f1f3ff', surface: '#ffffff', text: '#101634', accent: '#4f46e5' },
  },
  'oceanic-glass': {
    id: 'oceanic-glass',
    name: 'Oceanic Glass',
    description: 'Blue, turquoise and teal behind translucent glass panels.',
    native: 'dark',
    accents: ['#0ea5e9', '#2dd4bf', '#6366f1'],
    glow: '#14b8a6',
    dark: { bg: '#03131f', surface: '#0a2132', text: '#e3f4fb' },
    light: { bg: '#edf8fb', surface: '#ffffff', text: '#06202e', accent: '#0369a1' },
  },
  'emerald-luxe': {
    id: 'emerald-luxe',
    name: 'Emerald Luxe',
    description: 'Emerald and forest green with polished gold highlights.',
    native: 'dark',
    accents: ['#10b981', '#e0b23c', '#0d9488'],
    glow: '#84cc16',
    dark: { bg: '#03110c', surface: '#0a2018', text: '#e8f6ee' },
    light: { bg: '#f1f8f3', surface: '#ffffff', text: '#0b2118', accent: '#047857' },
  },
  'cyber-neon': {
    id: 'cyber-neon',
    name: 'Cyber Neon',
    description: 'Electric blue, violet and magenta on a near-black stage.',
    native: 'dark',
    accents: ['#3b82f6', '#e040fb', '#8b5cf6'],
    glow: '#22d3ee',
    dark: { bg: '#04030d', surface: '#0f0b22', text: '#eeeaff' },
    light: { bg: '#f5f4ff', surface: '#ffffff', text: '#130f2a', accent: '#4338ca' },
  },
  'royal-purple': {
    id: 'royal-purple',
    name: 'Royal Purple',
    description: 'Lavender, violet and indigo in soft, rich gradients.',
    native: 'light',
    accents: ['#8b5cf6', '#6366f1', '#d8b4fe'],
    glow: '#f0abfc',
    dark: { bg: '#100a22', surface: '#1b1338', text: '#f1edff', accent: '#a78bfa' },
    light: { bg: '#f6f3ff', surface: '#ffffff', text: '#1c1438', accent: '#6d28d9' },
  },
  'arctic-minimal': {
    id: 'arctic-minimal',
    name: 'Arctic Minimal',
    description: 'White, icy blue and silver with soft, quiet shadows.',
    native: 'light',
    accents: ['#2f80ed', '#94a3b8', '#7dd3fc'],
    glow: '#c7d2fe',
    dark: { bg: '#0a111b', surface: '#121b28', text: '#e8eef6', accent: '#6cb4f5' },
    light: { bg: '#f6f9fc', surface: '#ffffff', text: '#0f1a2a', accent: '#1d6fd8' },
  },
  'cosmic-dark': {
    id: 'cosmic-dark',
    name: 'Cosmic Dark',
    description: 'Deep black space with indigo and purple ambient light.',
    native: 'dark',
    accents: ['#6366f1', '#a855f7', '#4338ca'],
    glow: '#ec4899',
    dark: { bg: '#020207', surface: '#0b0a17', text: '#ecebff' },
    light: { bg: '#f4f4fb', surface: '#ffffff', text: '#12112a', accent: '#4338ca' },
  },
};

export const PRESET_LIST: ThemePreset[] = PRESET_IDS.map((id) => PRESETS[id]);

/** The eight signature themes, shown first in theme pickers (Sunset Fusion is an existing preset). */
export const SIGNATURE_PRESET_IDS: readonly PresetId[] = [
  'sampcode-pro',
  'midnight-aurora',
  'oceanic-glass',
  'sunset-fusion',
  'emerald-luxe',
  'cyber-neon',
  'royal-purple',
  'arctic-minimal',
  'cosmic-dark',
];
