// Decorative map content. None of it is simulator data, and all of it is the same every time.
import { EXTENT, PAVEMENT, ROADS, ROAD_HALF } from './geometry';

export type Pt = [number, number];
export interface Shape { pts: Pt[]; h: number }
export interface Tree { x: number; y: number; r: number; tone: number }

let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const range = (a: number, b: number) => a + rnd() * (b - a);
const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];

const box = (x0: number, y0: number, x1: number, y1: number): Pt[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

export const ROOF_TONES = 6;
export const TILE_TONES = 3;
export const flatRoofs: Shape[][] = Array.from({ length: ROOF_TONES }, () => []);
export const tiledRoofs: { near: Shape; far: Shape }[][] = Array.from({ length: TILE_TONES }, () => []);
export const roofUnits: Shape[] = [];

function building(x: number, y: number, w: number, d: number) {
  const t = rnd();
  const h = pick([4, 6, 8, 11]);
  if (w > 24 && d > 20 && t < 0.22) {
    tiledRoofs[Math.floor(rnd() * TILE_TONES)].push({
      near: { pts: box(x, y, x + w, y + d / 2), h },
      far: { pts: box(x, y + d / 2, x + w, y + d), h },
    });
    return;
  }
  const nw = w * range(0.35, 0.55);
  const nd = d * range(0.35, 0.5);
  let pts = box(x, y, x + w, y + d);
  if (t < 0.45 && w > 22 && d > 22) {
    pts = pick<Pt[]>([
      [[x, y], [x + nw, y], [x + nw, y + d - nd], [x + w, y + d - nd], [x + w, y + d], [x, y + d]],
      [[x, y], [x + w, y], [x + w, y + nd], [x + nw, y + nd], [x + nw, y + d], [x, y + d]],
    ]);
  } else if (t < 0.6 && w > 34 && d > 24) {
    pts = [[x, y], [x + w, y], [x + w, y + d], [x + w * 0.7, y + d], [x + w * 0.7, y + d * 0.45], [x + w * 0.3, y + d * 0.45], [x + w * 0.3, y + d], [x, y + d]];
  }
  flatRoofs[Math.floor(rnd() * ROOF_TONES)].push({ pts, h });
  // Roof plant sits on the near part, which every footprint has.
  const n = w > 16 && d > 16 ? Math.floor(range(1, 4)) : 0;
  for (let i = 0; i < n; i += 1) {
    const ux = x + 2 + rnd() * Math.max(1, Math.min(nw, w * 0.3) - 6);
    const uy = y + 2 + rnd() * Math.max(1, d * 0.3 - 4);
    roofUnits.push({ pts: box(ux, uy, ux + 4.2, uy + 3.2), h });
  }
}

/** Split a block into lots. */
function cluster(x: number, y: number, w: number, d: number, depth = 0) {
  if (w < 20 || d < 18) return;
  if ((w > 62 || d > 56 || (depth < 2 && rnd() < 0.35)) && depth < 6) {
    if (w / d > 1.1) {
      const c = w * range(0.38, 0.62);
      cluster(x, y, c, d, depth + 1);
      cluster(x + c, y, w - c, d, depth + 1);
    } else {
      const c = d * range(0.38, 0.62);
      cluster(x, y, w, c, depth + 1);
      cluster(x, y + c, w, d - c, depth + 1);
    }
    return;
  }
  const m = range(2.5, 5);
  building(x + m, y + m, w - 2 * m, d - 2 * m + range(-2, 1));
}

const SET = ROAD_HALF + PAVEMENT + 2;
export const INNER = 200 - SET; // the blocks inside the loop reach this far

const spans: Pt[] = [[-EXTENT, -200 - SET], [-INNER, INNER], [200 + SET, EXTENT]];
spans.forEach(([xa, xb], i) => {
  spans.forEach(([ya, yb], j) => {
    if (i !== 1 || j !== 1) cluster(xa, ya, xb - xa, yb - ya);
  });
});
cluster(20, -INNER, INNER - 20, INNER + 30); // south east quarter of the middle

export const PARK = box(-INNER, -INNER, 15, INNER);
export const PITCH = box(-72, -78, -14, -38);
export const PLAZA = box(20, INNER - 150, INNER, INNER);
export const FOUNTAIN: Pt = [103, 111];
export const PLAZA_LINES: [Pt, Pt][] = [
  ...Array.from({ length: 16 }, (_, i): [Pt, Pt] => [[26 + i * 10, INNER - 147], [26 + i * 10, INNER - 3]]),
  ...Array.from({ length: 14 }, (_, i): [Pt, Pt] => [[23, INNER - 140 + i * 10], [INNER - 3, INNER - 140 + i * 10]]),
];

/** Points along a chain of cubic curves: start, then (control, control, end) triples. */
function curve(p: number[]): Pt[] {
  const out: Pt[] = [[p[0], p[1]]];
  for (let i = 0; i + 7 < p.length; i += 6) {
    for (let s = 1; s <= 10; s += 1) {
      const t = s / 10;
      const u = 1 - t;
      const at = (k: number) => u * u * u * p[i + k] + 3 * u * u * t * p[i + 2 + k] + 3 * u * t * t * p[i + 4 + k] + t * t * t * p[i + 6 + k];
      out.push([at(0), at(1)]);
    }
  }
  return out;
}

export const POND = curve([
  -150, 96, -118, 132, -62, 112, -66, 76, -70, 46, -40, 34, -78, 20, -116, 6, -150, 26, -160, 52, -170, 72, -170, 74, -150, 96,
]);
export const PATHS: Pt[][] = [
  curve([-INNER, 135, -130, 135, -150, 5, -90, -8, -30, -21, -20, -60, 14, -60]),
  curve([-95, INNER, -95, 150, -20, 130, -28, 70, -36, 10, -5, 0, -90, -8, -175, -16, -120, -120, -110, -INNER]),
  curve([-INNER, -80, -140, -76, -130, -110, -112, -112, -94, -114, -40, -130, 14, -120]),
];

export const parkTrees: Tree[] = [];
export const streetTrees: Tree[] = [];
const tree = (to: Tree[], x: number, y: number, r: number) => to.push({ x, y, r, tone: Math.floor(rnd() * 4) });

const within = (x: number, y: number, x0: number, y0: number, x1: number, y1: number) => x > x0 && x < x1 && y > y0 && y < y1;
for (let i = 0; i < 150; i += 1) {
  const x = range(-INNER + 6, 8);
  const y = range(-INNER + 6, INNER - 6);
  const clear =
    !within(x, y, -172, 12, -44, 135) && // pond
    !within(x, y, -80, -86, -8, -30) && // pitch
    !(Math.abs(y - 120) < 14 && x > -70 && x < 5) &&
    !within(x, y, -165, -EXTENT, -40, -135); // lawn with the park name
  if (clear) tree(parkTrees, x, y, range(3, 6));
}
for (let x = 38; x < 180; x += 22) {
  tree(parkTrees, x, INNER - 14, 4.6);
  tree(parkTrees, x, INNER - 136, 4.6);
}
const VERGE = ROAD_HALF + PAVEMENT - 1.6;
for (const road of ROADS) {
  for (let t = -460; t < 480; t += 23) {
    if (Math.abs(Math.abs(t) - 200) < 34) continue;
    for (const side of [-1, 1]) {
      if (rnd() < 0.72) tree(streetTrees, t, road + side * VERGE, 2.6);
      if (rnd() < 0.72) tree(streetTrees, road + side * VERGE, t, 2.6);
    }
  }
}
