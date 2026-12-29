// Top down vehicle art, drawn once in local metres with the nose toward +x, then reused.
import { memo, useLayoutEffect, useState, type ReactNode } from 'react';

const PAINT = ['#c9ced4', '#f1f2f3', '#2b2f36', '#8c939c', '#9e1f26', '#1e4f8f', '#2f5d50', '#b08a4a', '#4a6a8a', '#d9d4c7', '#6d1f33'];
const BUS_PAINT = ['#2c6e8f', '#b4572e'];

// length, width in metres
export const DIM = {
  car: [4.5, 1.82], moto: [2.2, 0.75], bus: [12, 2.55], ambulance: [6, 2.32], police: [4.5, 1.82], fire: [10, 2.5],
} as const;
export type Kind = keyof typeof DIM;

// How much larger than life each kind is drawn: [wide screen, phone]. Motorcycles get more
// so they can be seen at all; buses and fire trucks less so they stay inside their lane.
const SCALE: Record<Kind, [number, number]> = {
  car: [2.8, 3.8], moto: [4.2, 5.6], bus: [2.8, 2.9], ambulance: [2.8, 3.4], police: [2.8, 3.8], fire: [2.8, 2.9],
};

export interface Art { name: string; kind: Kind; scale: number }

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Which drawing a vehicle uses. The same id always gets the same paint. */
export function artFor(id: string, type: string, sumoType = '', compact = false): Art {
  const art = (name: string, kind: Kind): Art => ({ name, kind, scale: SCALE[kind][compact ? 1 : 0] });
  const sent = type.toLowerCase(); // the server sends capitals
  if (sent === 'motorcycle') return art('moto', 'moto');
  if (sent === 'bus') return art(`bus${hash(id) % BUS_PAINT.length}`, 'bus');
  if (sent === 'emergency') {
    const what = `${sumoType} ${id}`.toLowerCase();
    const kind = what.includes('pol') ? 'police' : what.includes('fire') ? 'fire' : 'ambulance';
    return art(kind, kind);
  }
  return art(`car${hash(id) % PAINT.length}`, 'car');
}

export const drawnLength = (art: Art) => DIM[art.kind][0] * art.scale;

function shade(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.round(f < 0 ? v * (1 + f) : v + (255 - v) * f));
  return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

const GRADIENTS = [...PAINT, ...BUS_PAINT, '#232a36', '#eef0f2', '#f6f7f8', '#c4211d', '#b51d1a', '#a8232b'];

type Ink = { paint: (c: string) => string; glass: string };

const R = (x: number, y: number, w: number, h: number, fill: string, rx = 0, stroke?: string, sw = 0.05) => (
  <rect x={x} y={y} width={w} height={h} rx={rx} fill={fill} stroke={stroke} strokeWidth={stroke ? sw : undefined} />
);
const P = (d: string, fill: string, stroke?: string, sw = 0.05, opacity?: number) => (
  <path d={d} fill={fill} stroke={stroke} strokeWidth={stroke ? sw : undefined} opacity={opacity} />
);
const list = (nodes: ReactNode[]) => nodes.map((n, i) => <g key={i}>{n}</g>);

function carBody(ink: Ink, c: string, style: number): ReactNode[] {
  const paint = ink.paint(c);
  const rear = [-1.42, -1.78, -1.85][style]; // sedan, hatchback, estate
  const rg = style === 0 ? 0.42 : 0.3;
  return [
    ...[-1.62, 0.98].flatMap((x) => [R(x, -0.95, 0.68, 0.3, '#15181c', 0.1), R(x, 0.65, 0.68, 0.3, '#15181c', 0.1)]),
    P('M.62 -.84L.55 -1.13Q.72 -1.2 .84 -1.08L.9 -.86Z', paint),
    P('M.62 .84L.55 1.13Q.72 1.2 .84 1.08L.9 .86Z', paint),
    P('M-2.25 -.62C-2.22 -.82-2.05 -.88-1.75 -.9L-.9 -.89C-.3 -.86.4 -.86 1.05 -.9C1.7 -.9 2.05 -.78 2.18 -.55C2.28 -.3 2.29 .3 2.18 .55C2.05 .78 1.7 .9 1.05 .9C.4 .86-.3 .86-.9 .89L-1.75 .9C-2.05 .88-2.22 .82-2.25 .62Z', paint, shade(c, -0.5), 0.07),
    P(`M.92 -.74Q1.12 0 .92 .74L.28 .64L${rear + rg} .64L${rear} .72Q${rear - 0.12} 0 ${rear} -.72L${rear + rg} -.64L.28 -.64Z`, ink.glass),
    P(`M.3 -.62Q.42 0 .3 .62L${rear + rg} .62Q${rear + rg - 0.08} 0 ${rear + rg} -.62Z`, paint, shade(c, -0.35), 0.035),
    R(-0.38, -0.73, 0.07, 0.11, paint),
    R(-0.38, 0.62, 0.07, 0.11, paint),
    P('M.8 -.6Q.93 -.2 .9 .15L.55 -.5Z', '#fff', undefined, 0, 0.22),
    P('M1.05 -.55Q1.6 -.55 2.08 -.38M1.05 .55Q1.6 .55 2.08 .38', 'none', shade(c, -0.3), 0.04),
    style === 0 ? P(`M${rear - 0.16} -.7Q${rear - 0.3} 0 ${rear - 0.16} .7`, 'none', shade(c, -0.4), 0.04) : null,
    style === 2 ? R(rear + 0.4, -0.57, 1.5, 0.07, '#2a2e33', 0.03) : null,
    style === 2 ? R(rear + 0.4, 0.5, 1.5, 0.07, '#2a2e33', 0.03) : null,
    P('M2.05 -.7Q2.2 -.58 2.2 -.4L2.02 -.46ZM2.05 .7Q2.2 .58 2.2 .4L2.02 .46Z', '#fdf6d8'),
    R(-2.25, -0.72, 0.12, 0.3, '#c22b2b', 0.05),
    R(-2.25, 0.42, 0.12, 0.3, '#c22b2b', 0.05),
  ];
}

const lightBar = (x: number, a: string, b: string) => [
  R(x - 0.19, -0.66, 0.38, 1.32, '#1a1d21', 0.1), R(x - 0.14, -0.61, 0.28, 0.52, a, 0.07), R(x - 0.14, 0.09, 0.28, 0.52, b, 0.07),
];

function moto(ink: Ink): ReactNode[] {
  return [
    R(0.55, -0.11, 0.6, 0.22, '#111418', 0.1),
    R(-1.1, -0.14, 0.62, 0.28, '#111418', 0.12),
    P('M-.8 -.17Q-.2 -.3 .45 -.24Q.8 -.12 .8 0Q.8 .12 .45 .24Q-.2 .3-.8 .17Z', ink.paint('#a8232b')),
    P('M.55 -.46L.62 -.42L.62 .42L.55 .46Z', '#20242a'),
    R(0.5, -0.52, 0.14, 0.14, '#111', 0.05),
    R(0.5, 0.38, 0.14, 0.14, '#111', 0.05),
    <path d="M.55 -.38Q.3 -.42 .05 -.33M.55 .38Q.3 .42 .05 .33" fill="none" stroke="#39424f" strokeWidth={0.14} strokeLinecap="round" />,
    P('M-.55 -.2Q-.1 -.46 .12 -.35Q.25 0 .12 .35Q-.1 .46-.55 .2Z', '#2f3947'),
    <circle cx={0.05} r={0.23} fill="#e8eaed" stroke="#555d68" strokeWidth={0.05} />,
    P('M.17 -.14Q.3 0 .17 .14Q.21 0 .17 -.14Z', '#1b2530', '#1b2530'),
  ];
}

function bus(ink: Ink, c: string): ReactNode[] {
  return [
    R(5.5, -1.62, 0.18, 0.4, '#1d2127', 0.05),
    R(5.5, 1.22, 0.18, 0.4, '#1d2127', 0.05),
    R(-6, -1.275, 12, 2.55, ink.paint(c), 0.34, shade(c, -0.45), 0.08),
    P('M5.45 -1.15Q6 -1 6 0Q6 1 5.45 1.15L5.25 1.05Q5.5 0 5.25 -1.05Z', ink.glass),
    R(-5.6, -1.02, 10.6, 2.04, shade(c, 0.5), 0.25, shade(c, -0.2)),
    R(-4.7, -0.75, 2.5, 1.5, '#d5d9dd', 0.2, '#9aa1a8'),
    <path d="M-4.4 -.55v1.1M-4.1 -.55v1.1M-3.8 -.55v1.1M-3.5 -.55v1.1M-3.2 -.55v1.1M-2.9 -.55v1.1M-2.6 -.55v1.1" stroke="#9aa1a8" strokeWidth={0.1} />,
    R(-0.9, -0.5, 1.05, 1, '#e9ebed', 0.12, '#9aa1a8', 0.06),
    R(2.4, -0.5, 1.05, 1, '#e9ebed', 0.12, '#9aa1a8', 0.06),
    R(0.6, -0.62, 1.3, 1.24, '#d5d9dd', 0.15, '#9aa1a8'),
    R(-6, -1, 0.12, 0.45, '#c22b2b'),
    R(-6, 0.55, 0.12, 0.45, '#c22b2b'),
  ];
}

function ambulance(ink: Ink): ReactNode[] {
  return [
    R(1.35, -1.42, 0.22, 0.34, '#1d2127', 0.08),
    R(1.35, 1.08, 0.22, 0.34, '#1d2127', 0.08),
    P('M1.1 -1.08L2.35 -1.02Q3 -.9 3.02 0Q3 .9 2.35 1.02L1.1 1.08Z', ink.paint('#eef0f2'), '#8d959d'),
    P('M1.55 -.92L2.12 -.82Q2.32 0 2.12 .82L1.55 .92Q1.68 0 1.55 -.92Z', ink.glass),
    R(-3, -1.16, 4.35, 2.32, ink.paint('#f6f7f8'), 0.18, '#8d959d'),
    R(-3, -1.1, 4.35, 0.24, '#d8362f'),
    R(-3, 0.86, 4.35, 0.24, '#d8362f'),
    R(-3, -0.86, 4.35, 0.09, '#f2b21d'),
    R(-3, 0.77, 4.35, 0.09, '#f2b21d'),
    <g transform="translate(-.95 0)" fill="#1668e3">
      {[0, 60, 120].map((a) => <rect key={a} x={-0.56} y={-0.15} width={1.12} height={0.3} transform={`rotate(${a})`} />)}
      <rect x={-0.04} y={-0.4} width={0.08} height={0.8} fill="#fff" />
    </g>,
    ...lightBar(0.95, '#e3342f', '#2f6fe0'),
    R(-2.85, -0.55, 0.3, 1.1, '#e3342f', 0.08),
    R(2.82, -0.7, 0.14, 0.3, '#fdf6d8', 0.05),
    R(2.82, 0.4, 0.14, 0.3, '#fdf6d8', 0.05),
  ];
}

const police = (ink: Ink): ReactNode[] => [
  ...carBody(ink, '#232a36', 0),
  R(-1.02, -0.62, 1.3, 1.24, '#f3f5f7', 0.12),
  P('M1.06 -.82L2 -.62Q2.14 0 2 .62L1.06 .82Q1.2 0 1.06 -.82Z', '#eef1f4'),
  ...lightBar(-0.1, '#e3342f', '#2f6fe0'),
];

function fire(ink: Ink): ReactNode[] {
  return [
    R(4.15, -1.6, 0.2, 0.4, '#1d2127', 0.06),
    R(4.15, 1.2, 0.2, 0.4, '#1d2127', 0.06),
    R(2.3, -1.25, 2.7, 2.5, ink.paint('#c4211d'), 0.4, '#6e0f0d', 0.06),
    P('M4.4 -1.1Q4.92 -.9 4.92 0Q4.92 .9 4.4 1.1L4.2 1Q4.45 0 4.2 -1Z', ink.glass),
    R(2.55, -1, 1.5, 2, '#d9dde0', 0.18),
    ...lightBar(3.6, '#e3342f', '#e3342f'),
    R(-5, -1.25, 7.15, 2.5, ink.paint('#b51d1a'), 0.15, '#6e0f0d', 0.06),
    R(-4.8, -1.05, 6.75, 2.1, '#8f9499', 0.08),
    R(-4.8, -1.05, 6.75, 0.42, '#c9ced3'),
    R(-4.8, 0.63, 6.75, 0.42, '#c9ced3'),
    R(-4.9, -0.45, 7.4, 0.12, '#e7eaed'),
    R(-4.9, 0.33, 7.4, 0.12, '#e7eaed'),
    <path d={Array.from({ length: 17 }, (_, i) => `M${(-4.66 + i * 0.42).toFixed(2)} -.4v.8`).join('')} stroke="#dfe3e6" strokeWidth={0.09} />,
    <circle cx={-3.9} r={0.62} fill="#6f757b" stroke="#d7dbde" strokeWidth={0.12} />,
    R(-5, -1.1, 0.14, 0.45, '#ffd04d'),
    R(-5, 0.65, 0.14, 0.45, '#ffd04d'),
  ];
}

function drawing(name: string, ink: Ink): ReactNode[] {
  if (name === 'moto') return moto(ink);
  if (name === 'ambulance') return ambulance(ink);
  if (name === 'police') return police(ink);
  if (name === 'fire') return fire(ink);
  const n = Number(name.slice(3));
  return name.startsWith('bus') ? bus(ink, BUS_PAINT[n]) : carBody(ink, PAINT[n], n % 3);
}

export const ALL_ART = [...PAINT.map((_, i) => `car${i}`), 'bus0', 'bus1', 'moto', 'ambulance', 'police', 'fire'];

/** Definitions for the drawings, referenced as #<uid>-<name>. */
export const VehicleDefs = memo(function VehicleDefs({ uid, names = ALL_ART }: { uid: string; names?: string[] }) {
  const ink: Ink = { paint: (c) => `url(#${uid}-p${c.slice(1)})`, glass: `url(#${uid}-glass)` };
  return (
    <defs>
      <linearGradient id={`${uid}-glass`} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#5d7488" />
        <stop offset=".45" stopColor="#263645" />
        <stop offset="1" stopColor="#172330" />
      </linearGradient>
      {GRADIENTS.map((c) => (
        <linearGradient key={c} id={`${uid}-p${c.slice(1)}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={shade(c, -0.38)} />
          <stop offset=".18" stopColor={c} />
          <stop offset=".42" stopColor={shade(c, 0.28)} />
          <stop offset=".75" stopColor={c} />
          <stop offset="1" stopColor={shade(c, -0.45)} />
        </linearGradient>
      ))}
      {names.map((name) => (
        <g key={name} id={`${uid}-${name}`}>{list(drawing(name, ink))}</g>
      ))}
    </defs>
  );
});

/** The place of a picture in local metres, with room for the mirrors. */
export function pictureBox(kind: Kind) {
  const [width, height] = DIM[kind].map((v) => v + 1);
  return { x: -width / 2, y: -height / 2, width, height };
}

/**
 * The drawings above as pictures, by name. The browser then moves one thing per vehicle and not the
 * 20 or so shapes it is made of. Made from the VehicleDefs with this uid once they are on the page.
 */
export function useVehiclePictures(uid: string, ready: boolean): Record<string, string> {
  const [pictures, setPictures] = useState<Record<string, string>>({});
  useLayoutEffect(() => {
    if (!ready) return;
    const write = (id: string) => new XMLSerializer().serializeToString(document.getElementById(id) as Element);
    const inks = ['glass', ...GRADIENTS.map((c) => `p${c.slice(1)}`)].map((name) => write(`${uid}-${name}`)).join('');
    setPictures(Object.fromEntries(ALL_ART.map((name) => {
      const { x, y, width, height } = pictureBox(name in DIM ? (name as Kind) : name.startsWith('bus') ? 'bus' : 'car');
      const size = `viewBox="${x} ${y} ${width} ${height}" width="${width * 80}" height="${height * 80}"`;
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" ${size}><defs>${inks}</defs>${write(`${uid}-${name}`)}</svg>`;
      return [name, `data:image/svg+xml,${encodeURIComponent(svg)}`];
    })));
  }, [uid, ready]);
  return pictures;
}

/** A soft shadow and, at night, headlight beams. Drawn under the vehicle in local metres. */
export function Under({ kind }: { kind: Kind }) {
  const [long, wide] = DIM[kind];
  const r = kind === 'moto' ? 0.35 : 0.7;
  return (
    <>
      <path
        d={`M${long / 2} ${-wide * 0.3}l3.5 -.8v${wide * 0.6 + 1.6}l-3.5 -.8z`}
        style={{ fill: 'rgb(var(--map-beam) / var(--map-beam-a))' }}
      />
      <rect x={-long / 2 - 0.05} y={-wide / 2 + 0.2} width={long + 0.4} height={wide + 0.25} rx={r} fill="#0c1118" opacity={0.12} />
      <rect x={-long / 2 + 0.15} y={-wide / 2 + 0.35} width={long} height={wide} rx={r} fill="#0c1118" opacity={0.22} />
    </>
  );
}
