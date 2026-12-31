/**
 * 2026-12-31 redesign: 3D-style illustrations drawn as SVG (glossy orbs, glass panels, isometric blocks,
 * rings). Sharp at any size, a few KB each, coloured by the active theme (--q-accent, -2, -3, -4) so they
 * suit every preset in light and dark. Decorative only: hidden from assistive technology, no data.
 * Gentle floating comes from CSS (aurora.css `.au-float*`) and stops when motion is off.
 */
import { useId, type ReactNode } from 'react';

export type SceneKind = 'hero' | 'data' | 'shield' | 'support' | 'people' | 'library' | 'settings' | 'empty' | 'flow' | 'phone' | 'auth';

const A1 = 'var(--q-accent, #7b6bff)';
const A2 = 'var(--q-accent-2, #22d3ee)';
const A3 = 'var(--q-accent-3, #c084fc)';
const A4 = 'var(--q-accent-4, #3b82f6)';

function Defs({ id }: { id: string }) {
  return (
    <defs>
      {/* Glossy orb shading: light from the top left. */}
      {(
        [
          ['o1', A1],
          ['o2', A2],
          ['o3', A3],
          ['o4', A4],
        ] as const
      ).map(([k, c]) => (
        <radialGradient key={k} id={`${id}${k}`} cx="0.32" cy="0.28" r="0.85">
          <stop offset="0" stopColor="#fff" stopOpacity="0.95" />
          <stop offset="0.18" stopColor={c} stopOpacity="0.95" />
          <stop offset="0.75" stopColor={c} />
          <stop offset="1" stopColor="#000" stopOpacity="0.55" />
        </radialGradient>
      ))}
      <linearGradient id={`${id}glass`} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#fff" stopOpacity="0.55" />
        <stop offset="0.45" stopColor="#fff" stopOpacity="0.12" />
        <stop offset="1" stopColor="#fff" stopOpacity="0.04" />
      </linearGradient>
      <linearGradient id={`${id}edge`} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#fff" stopOpacity="0.9" />
        <stop offset="1" stopColor="#fff" stopOpacity="0.1" />
      </linearGradient>
      <linearGradient id={`${id}ring`} x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stopColor={A2} />
        <stop offset="0.5" stopColor={A1} />
        <stop offset="1" stopColor={A3} />
      </linearGradient>
      <linearGradient id={`${id}top`} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#fff" stopOpacity="0.7" />
        <stop offset="1" stopColor={A2} />
      </linearGradient>
      <linearGradient id={`${id}left`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor={A1} />
        <stop offset="1" stopColor={A1} stopOpacity="0.55" />
      </linearGradient>
      <linearGradient id={`${id}right`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor={A3} />
        <stop offset="1" stopColor={A4} stopOpacity="0.7" />
      </linearGradient>
      <radialGradient id={`${id}glow`}>
        <stop offset="0" stopColor={A1} stopOpacity="0.55" />
        <stop offset="1" stopColor={A1} stopOpacity="0" />
      </radialGradient>
      <radialGradient id={`${id}shadow`}>
        <stop offset="0" stopColor="#000" stopOpacity="0.35" />
        <stop offset="1" stopColor="#000" stopOpacity="0" />
      </radialGradient>
    </defs>
  );
}

const Orb = ({ id, x, y, r, tone = 1, cls = '' }: { id: string; x: number; y: number; r: number; tone?: 1 | 2 | 3 | 4; cls?: string }) => (
  <g className={cls}>
    <ellipse cx={x} cy={y + r * 1.25} rx={r * 0.9} ry={r * 0.22} fill={`url(#${id}shadow)`} />
    <circle cx={x} cy={y} r={r} fill={`url(#${id}o${tone})`} />
    <ellipse
      cx={x - r * 0.35}
      cy={y - r * 0.45}
      rx={r * 0.32}
      ry={r * 0.16}
      fill="#fff"
      opacity="0.55"
      transform={`rotate(-30 ${x} ${y})`}
    />
  </g>
);

/** Isometric block: top, left and right faces. */
const Block = ({ id, x, y, w, h, cls = '' }: { id: string; x: number; y: number; w: number; h: number; cls?: string }) => {
  const d = w * 0.5;
  return (
    <g className={cls}>
      <path d={`M${x} ${y} l${w} ${d * 0.6} l${w} ${-d * 0.6} l${-w} ${-d * 0.6} Z`} fill={`url(#${id}top)`} />
      <path d={`M${x} ${y} l${w} ${d * 0.6} v${h} l${-w} ${-d * 0.6} Z`} fill={`url(#${id}left)`} />
      <path d={`M${x + w} ${y + d * 0.6} l${w} ${-d * 0.6} v${h} l${-w} ${d * 0.6} Z`} fill={`url(#${id}right)`} />
    </g>
  );
};

/** Frosted glass card with a light edge. */
const Glass = ({
  id,
  x,
  y,
  w,
  h,
  r = 14,
  children,
  cls = '',
}: {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  r?: number;
  children?: ReactNode;
  cls?: string;
}) => (
  <g className={cls}>
    <rect x={x} y={y} width={w} height={h} rx={r} fill={`url(#${id}glass)`} stroke={`url(#${id}edge)`} strokeWidth="1.2" />
    {children}
  </g>
);

const Ring = ({
  id,
  cx,
  cy,
  rx,
  ry,
  rot = -16,
  w = 3,
  cls = '',
}: {
  id: string;
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  rot?: number;
  w?: number;
  cls?: string;
}) => (
  <ellipse
    className={cls}
    cx={cx}
    cy={cy}
    rx={rx}
    ry={ry}
    fill="none"
    stroke={`url(#${id}ring)`}
    strokeWidth={w}
    transform={`rotate(${rot} ${cx} ${cy})`}
  />
);

function Body({ kind, id }: { kind: SceneKind; id: string }) {
  switch (kind) {
    case 'data':
      return (
        <>
          <Glass id={id} x={26} y={30} w={170} h={120} cls="au-float-slow">
            <path d="M44 120 L80 96 L112 106 L146 70 L178 60" fill="none" stroke={A2} strokeWidth="3" strokeLinecap="round" />
            <circle cx="146" cy="70" r="4" fill={A2} />
          </Glass>
          <Block id={id} x={60} y={158} w={22} h={28} cls="au-float" />
          <Block id={id} x={104} y={146} w={22} h={40} cls="au-float-d1" />
          <Block id={id} x={148} y={132} w={22} h={54} cls="au-float-d2" />
          <Orb id={id} x={196} y={44} r={16} tone={3} cls="au-float-d1" />
        </>
      );
    case 'shield':
      return (
        <>
          <Ring id={id} cx={120} cy={116} rx={92} ry={30} />
          <g className="au-float">
            <path d="M120 30 L178 52 V104 C178 140 152 164 120 178 C88 164 62 140 62 104 V52 Z" fill={`url(#${id}o1)`} />
            <path d="M120 44 L164 61 V104 C164 132 145 151 120 163 Z" fill="#fff" opacity="0.14" />
            <path d="M96 106 L114 124 L148 88" fill="none" stroke="#fff" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />
          </g>
          <Orb id={id} x={38} y={70} r={12} tone={2} cls="au-float-d1" />
          <Orb id={id} x={206} y={160} r={9} tone={3} cls="au-float-d2" />
        </>
      );
    case 'support':
      return (
        <>
          <Glass id={id} x={30} y={40} w={128} h={70} r={22} cls="au-float">
            <rect x="48" y="62" width="70" height="8" rx="4" fill="#fff" opacity="0.7" />
            <rect x="48" y="80" width="46" height="8" rx="4" fill="#fff" opacity="0.45" />
          </Glass>
          <g className="au-float-d1">
            <rect x="86" y="112" width="124" height="62" rx="22" fill={`url(#${id}o1)`} />
            <circle cx="120" cy="143" r="6" fill="#fff" />
            <circle cx="148" cy="143" r="6" fill="#fff" opacity="0.8" />
            <circle cx="176" cy="143" r="6" fill="#fff" opacity="0.6" />
          </g>
          <Orb id={id} x={206} y={54} r={18} tone={2} cls="au-float-d2" />
        </>
      );
    case 'people':
      return (
        <>
          <Ring id={id} cx={120} cy={150} rx={96} ry={24} rot={0} />
          {[
            [70, 2, 'au-float-d1'],
            [120, 1, 'au-float'],
            [170, 3, 'au-float-d2'],
          ].map(([x, t, c]) => (
            <g key={String(x)} className={String(c)}>
              <Orb id={id} x={Number(x)} y={84} r={18} tone={t as 1 | 2 | 3} />
              <path
                d={`M${Number(x) - 28} 146 C${Number(x) - 28} 112 ${Number(x) + 28} 112 ${Number(x) + 28} 146 Z`}
                fill={`url(#${id}o${t})`}
              />
            </g>
          ))}
        </>
      );
    case 'library':
      return (
        <>
          <Glass id={id} x={62} y={88} w={130} h={84} cls="au-float-d2" />
          <Glass id={id} x={48} y={66} w={130} h={84} cls="au-float-d1" />
          <g className="au-float">
            <rect x="34" y="42" width="130" height="84" rx="14" fill={`url(#${id}o1)`} />
            <rect x="50" y="62" width="70" height="8" rx="4" fill="#fff" opacity="0.85" />
            <rect x="50" y="80" width="96" height="6" rx="3" fill="#fff" opacity="0.5" />
            <rect x="50" y="94" width="80" height="6" rx="3" fill="#fff" opacity="0.5" />
          </g>
          <path d="M196 40 l5 12 13 1 -10 8 3 13 -11 -7 -11 7 3 -13 -10 -8 13 -1 Z" fill={`url(#${id}o3)`} className="au-float-d1" />
        </>
      );
    case 'settings':
      return (
        <>
          <Ring id={id} cx={120} cy={104} rx={86} ry={86} rot={0} w={2} cls="au-spin-slow" />
          <Ring id={id} cx={120} cy={104} rx={62} ry={22} rot={-24} w={3} />
          <Orb id={id} x={120} y={104} r={38} tone={1} cls="au-float" />
          <Orb id={id} x={196} y={64} r={12} tone={2} cls="au-float-d1" />
          <Orb id={id} x={46} y={150} r={10} tone={3} cls="au-float-d2" />
        </>
      );
    case 'flow':
      return (
        <>
          <path
            d="M58 70 C110 70 110 140 160 140"
            fill="none"
            stroke={`url(#${id}ring)`}
            strokeWidth="4"
            strokeDasharray="6 8"
            className="au-dash"
          />
          <Block id={id} x={28} y={58} w={30} h={30} cls="au-float" />
          <Orb id={id} x={180} y={140} r={22} tone={3} cls="au-float-d1" />
          <Glass id={id} x={118} y={34} w={96} h={56} cls="au-float-d2">
            <rect x="132" y="52" width="50" height="7" rx="3.5" fill="#fff" opacity="0.7" />
            <rect x="132" y="66" width="34" height="7" rx="3.5" fill="#fff" opacity="0.45" />
          </Glass>
        </>
      );
    case 'phone':
      return (
        <>
          <Ring id={id} cx={120} cy={168} rx={80} ry={16} rot={0} />
          <g className="au-float">
            <rect x="82" y="26" width="76" height="136" rx="16" fill={`url(#${id}o1)`} />
            <rect x="90" y="40" width="60" height="100" rx="8" fill="#fff" opacity="0.16" />
            <circle cx="120" cy="150" r="5" fill="#fff" opacity="0.7" />
          </g>
          <Orb id={id} x={182} y={60} r={14} tone={2} cls="au-float-d1" />
          <Orb id={id} x={52} y={112} r={10} tone={3} cls="au-float-d2" />
        </>
      );
    case 'empty':
      return (
        <>
          <ellipse cx="120" cy="170" rx="70" ry="12" fill={`url(#${id}shadow)`} />
          <Block id={id} x={78} y={92} w={42} h={52} cls="au-float" />
          <Orb id={id} x={164} y={58} r={14} tone={3} cls="au-float-d1" />
          <Orb id={id} x={66} y={52} r={9} tone={2} cls="au-float-d2" />
        </>
      );
    case 'auth':
      return (
        <>
          <circle cx="130" cy="110" r="110" fill={`url(#${id}glow)`} />
          <Ring id={id} cx={130} cy={118} rx={118} ry={34} w={2.5} />
          <Ring id={id} cx={130} cy={118} rx={96} ry={96} rot={0} w={1.4} cls="au-spin-slow" />
          <Orb id={id} x={130} y={110} r={56} tone={1} cls="au-float" />
          <Glass id={id} x={10} y={36} w={92} h={56} cls="au-float-d1">
            <rect x="24" y="52" width="52" height="7" rx="3.5" fill="#fff" opacity="0.8" />
            <rect x="24" y="66" width="34" height="7" rx="3.5" fill="#fff" opacity="0.5" />
          </Glass>
          <Glass id={id} x={176} y={150} w={78} h={50} cls="au-float-d2">
            <path d="M190 186 L206 172 L220 178 L240 160" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" opacity="0.85" />
          </Glass>
          <Block id={id} x={196} y={44} w={20} h={22} cls="au-float-d1" />
          <Orb id={id} x={40} y={176} r={14} tone={2} cls="au-float-d2" />
          <Orb id={id} x={232} y={110} r={8} tone={3} cls="au-float" />
        </>
      );
    case 'hero':
    default:
      return (
        <>
          <circle cx="120" cy="104" r="96" fill={`url(#${id}glow)`} />
          <Ring id={id} cx={120} cy={112} rx={104} ry={30} />
          <Orb id={id} x={120} y={100} r={46} tone={1} cls="au-float" />
          <Block id={id} x={22} y={46} w={20} h={24} cls="au-float-d1" />
          <Orb id={id} x={206} y={50} r={15} tone={2} cls="au-float-d2" />
          <Orb id={id} x={40} y={158} r={11} tone={3} cls="au-float-d1" />
          <Glass id={id} x={168} y={140} w={64} h={40} cls="au-float-d2" />
        </>
      );
  }
}

export function Scene3D({ kind = 'hero', size = 240, className }: { kind?: SceneKind; size?: number; className?: string }) {
  const id = `s${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const wide = kind === 'auth';
  return (
    <svg
      className={`au-scene${className ? ` ${className}` : ''}`}
      width={size}
      height={Math.round(size * (wide ? 0.85 : 0.82))}
      viewBox={wide ? '0 0 260 220' : '0 0 240 196'}
      aria-hidden="true"
      focusable="false"
    >
      <Defs id={id} />
      <Body kind={kind} id={id} />
    </svg>
  );
}
