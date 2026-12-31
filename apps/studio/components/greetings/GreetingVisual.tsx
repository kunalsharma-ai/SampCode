'use client';
/**
 * Greetings (ADR 0094): the moving background of each greeting style. Decorative only (aria-hidden), CSS-animated
 * (greetings.css), and the same markup serves the full-screen welcome, the corner card and the inline strip; the
 * container's size decides how big things are. Reduced motion and Animation "off" freeze it (greetings.css).
 *
 * The motifs come from what SampCode is: survey JSON, Programmer XML, skip logic, question cards and fieldwork.
 */
import type { CSSProperties } from 'react';
import type { GreetingStyle, OccasionTheme, PartOfDay } from '@/lib/greetings/types';

const CODE = [
  '{ "type": "single", "id": "Q1" }',
  '<question id="Q2" type="grid">',
  'if Q1 == 2 → skip to Q5',
  'quota.female.target = 250',
  'status: LIVE ✓',
  '"randomize": true',
  'respondents.complete++',
  '<page id="P3" />',
  'pipe {Q1} into Q4',
  'terminate if Q3 == 9',
];

/** Per-item CSS variables: index, a spread-out position (0-96 / 0-69) and small cycles, so CSS needs no mod(). */
const v = (n: number) =>
  ({
    ['--i' as string]: n,
    ['--x' as string]: (n * 37) % 97,
    ['--y' as string]: (n * 23) % 70,
    ['--m3' as string]: n % 3,
    ['--m4' as string]: n % 4,
    ['--m5' as string]: n % 5,
  }) as CSSProperties;

function Sparks({ n = 14 }: { n?: number }) {
  return (
    <>
      {Array.from({ length: n }, (_, i) => (
        <span key={i} className="gv-spark" style={v(i)} />
      ))}
    </>
  );
}

function FloatingCode({ n = 6, offset = 0 }: { n?: number; offset?: number }) {
  return (
    <div className="gv-code">
      {Array.from({ length: n }, (_, i) => (
        <span key={i} style={v(i)}>
          {CODE[(i + offset) % CODE.length]}
        </span>
      ))}
    </div>
  );
}

function Aurora() {
  return (
    <>
      <span className="gv-aurora a1" />
      <span className="gv-aurora a2" />
      <span className="gv-aurora a3" />
      <span className="gv-grid" />
      <FloatingCode n={5} />
      <Sparks />
    </>
  );
}

function Sky({ part }: { part: PartOfDay }) {
  return (
    <>
      <span className="gv-sky-glow" />
      <span className={`gv-orb ${part === 'night' ? 'moon' : 'sun'}`} />
      {part === 'night' || part === 'evening' ? (
        <div className="gv-stars">
          {Array.from({ length: 24 }, (_, i) => (
            <span key={i} style={v(i)} />
          ))}
        </div>
      ) : (
        <>
          <span className="gv-cloud c1" />
          <span className="gv-cloud c2" />
        </>
      )}
      <div className="gv-glyphs">
        {['◉', '☐', '★', '?', '{ }', '%', '◎', '✓'].map((g, i) => (
          <span key={i} style={v(i)}>
            {g}
          </span>
        ))}
      </div>
      <span className="gv-horizon" />
    </>
  );
}

function Terminal() {
  // The typed lines themselves are part of the greeting's text (GreetingLines), so they never sit under it.
  return (
    <>
      <span className="gv-term-glow" />
      <span className="gv-scan" />
      <FloatingCode n={6} offset={3} />
      <span className="gv-prompt">&gt;_</span>
    </>
  );
}

function Blueprint() {
  return (
    <>
      <span className="gv-bp-grid" />
      <svg className="gv-bp-draw" viewBox="0 0 240 160" preserveAspectRatio="xMidYMid meet">
        <rect x="20" y="16" width="200" height="34" rx="6" pathLength="100" />
        <rect x="20" y="62" width="200" height="34" rx="6" pathLength="100" />
        <rect x="20" y="108" width="120" height="34" rx="6" pathLength="100" />
        <circle cx="38" cy="33" r="6" pathLength="100" />
        <circle cx="38" cy="79" r="6" pathLength="100" />
        <line x1="54" y1="33" x2="170" y2="33" pathLength="100" />
        <line x1="54" y1="79" x2="150" y2="79" pathLength="100" />
        <line x1="36" y1="125" x2="110" y2="125" pathLength="100" />
        <path d="M222 33 C 236 33, 236 79, 222 79" pathLength="100" />
      </svg>
      <FloatingCode n={5} offset={1} />
    </>
  );
}

function Trophy() {
  return (
    <>
      <span className="gv-rays" />
      <span className="gv-halo" />
      <Sparks n={18} />
      <div className="gv-confetti soft">
        {Array.from({ length: 16 }, (_, i) => (
          <span key={i} style={v(i)} />
        ))}
      </div>
    </>
  );
}

function Festival({ theme = 'fireworks' }: { theme?: OccasionTheme }) {
  if (theme === 'aurora') return <Aurora />;
  if (theme === 'lanterns')
    return (
      <>
        <span className="gv-dusk" />
        <div className="gv-lanterns">
          {Array.from({ length: 12 }, (_, i) => (
            <span key={i} style={v(i)} />
          ))}
        </div>
      </>
    );
  if (theme === 'confetti')
    return (
      <>
        <span className="gv-halo" />
        <div className="gv-confetti">
          {Array.from({ length: 28 }, (_, i) => (
            <span key={i} style={v(i)} />
          ))}
        </div>
      </>
    );
  return (
    <>
      <span className="gv-night" />
      <div className="gv-fireworks">
        {Array.from({ length: 7 }, (_, b) => (
          <span key={b} className="gv-burst" style={v(b)}>
            {Array.from({ length: 12 }, (_, i) => (
              <i key={i} style={v(i)} />
            ))}
          </span>
        ))}
      </div>
      <Sparks n={10} />
    </>
  );
}

function Launch() {
  return (
    <>
      <span className="gv-night" />
      <div className="gv-stars">
        {Array.from({ length: 22 }, (_, i) => (
          <span key={i} style={v(i)} />
        ))}
      </div>
      <span className="gv-orbit" />
      <svg className="gv-rocket" viewBox="0 0 40 80">
        <defs>
          <linearGradient id="gv-flame" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#fde68a" />
            <stop offset="1" stopColor="#f97316" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path className="gv-rocket-flame" d="M14 54 Q20 80 26 54 Z" fill="url(#gv-flame)" />
        <path d="M20 2 C31 14 31 38 27 54 L13 54 C9 38 9 14 20 2 Z" fill="#f8fafc" />
        <circle cx="20" cy="24" r="5" fill="var(--q-accent, #6366f1)" />
        <path d="M13 40 L5 54 L13 52 Z M27 40 L35 54 L27 52 Z" fill="var(--q-accent-2, #a855f7)" />
      </svg>
      <span className="gv-trail" />
    </>
  );
}

function Constellation() {
  const pts: Array<[number, number]> = [
    [12, 30],
    [28, 18],
    [44, 34],
    [58, 16],
    [74, 28],
    [88, 14],
    [66, 52],
    [36, 60],
    [20, 74],
    [82, 70],
  ];
  const links: Array<[number, number]> = [
    [0, 1],
    [1, 2],
    [2, 3],
    [3, 4],
    [4, 5],
    [2, 7],
    [7, 8],
    [4, 6],
    [6, 9],
  ];
  return (
    <>
      <span className="gv-night" />
      <svg className="gv-constellation" viewBox="0 0 100 90" preserveAspectRatio="xMidYMid slice">
        {links.map(([a, b], i) => {
          const [x1, y1] = pts[a]!;
          const [x2, y2] = pts[b]!;
          return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} pathLength="100" style={v(i)} />;
        })}
        {pts.map(([x, y], i) => (
          <circle key={i} cx={x} cy={y} r="0.5" style={v(i)} />
        ))}
      </svg>
      <Sparks n={8} />
    </>
  );
}

export function GreetingVisual({ style, part, theme }: { style: GreetingStyle; part: PartOfDay; theme?: OccasionTheme }) {
  return (
    <div className={`gv gv-${style} gv-part-${part}${theme ? ` gv-theme-${theme}` : ''}`} aria-hidden="true">
      {style === 'aurora' ? <Aurora /> : null}
      {style === 'sky' ? <Sky part={part} /> : null}
      {style === 'terminal' ? <Terminal /> : null}
      {style === 'blueprint' ? <Blueprint /> : null}
      {style === 'trophy' ? <Trophy /> : null}
      {style === 'festival' ? <Festival theme={theme} /> : null}
      {style === 'launch' ? <Launch /> : null}
      {style === 'constellation' ? <Constellation /> : null}
      <span className="gv-vignette" />
    </div>
  );
}
