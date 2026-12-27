// Projection for the 2 x 2 grid in backend/sumo/network. World units are SUMO metres
// (x east, y north). Roads are drawn wider and vehicles larger than life so they can be seen.

export const JUNCTION_XY: Record<string, [number, number]> = {
  junctionA: [-200, 200],
  junctionB: [200, 200],
  junctionC: [200, -200],
  junctionD: [-200, -200],
};
export const ROADS = [-200, 200];
export const ROAD_HALF = 8;
export const PAVEMENT = 5.5;
export const LANE = 4; // drawn distance of a lane centre from the road centre
export const STOP = 16.1; // junction centre to the near edge of a stop line
export const EXTENT = 620;
const DEPTH = 1600;

export interface View {
  width: number;
  height: number;
  scale: number; // screen px per world unit at the view centre
  cx: number;
  cy: number;
  tilt: number; // degrees from straight down
  tx: number; // world point shown at the centre
  ty: number;
}

export type Project = (x: number, y: number, z?: number) => [number, number];

export function projector({ scale, cx, cy, tilt, tx, ty }: View): Project {
  const t = (tilt * Math.PI) / 180;
  const sin = Math.sin(t);
  const cos = Math.cos(t);
  return (x, y, z = 0) => {
    const rx = x - tx;
    const ry = y - ty;
    const d = Math.max(200, DEPTH + ry * sin - z * cos);
    const f = (scale * DEPTH) / d;
    return [cx + f * rx, cy - f * (ry * cos + z * sin)];
  };
}

/**
 * SVG matrix that lays a drawing made in local coordinates (nose toward +x, +y to the
 * driver's right) on the ground at (x, y), facing (hx, hy) and enlarged k times.
 */
export function placeMatrix(p: Project, x: number, y: number, hx: number, hy: number, k: number, z = 0): string {
  const [ox, oy] = p(x, y, z);
  const h = 4;
  const front = p(x + hx * h, y + hy * h, z);
  const back = p(x - hx * h, y - hy * h, z);
  const right = p(x + hy * h, y - hx * h, z);
  const left = p(x - hy * h, y + hx * h, z);
  const s = k / (2 * h);
  const n = (v: number) => v.toFixed(3);
  return `matrix(${n((front[0] - back[0]) * s)} ${n((front[1] - back[1]) * s)} ${n((right[0] - left[0]) * s)} ${n((right[1] - left[1]) * s)} ${n(ox)} ${n(oy)})`;
}
