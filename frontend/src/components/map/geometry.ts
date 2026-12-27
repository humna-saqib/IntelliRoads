// Projection for the 2 x 2 grid in backend/sumo/network. World units are SUMO metres,
// with road width and vehicle size enlarged so they can be seen.

export const JUNCTION_XY: Record<string, [number, number]> = {
  junctionA: [-200, 200],
  junctionB: [200, 200],
  junctionC: [200, -200],
  junctionD: [-200, -200],
};
export const ROADS = [-200, 200];
export const ROAD_HALF = 32;
export const EXTENT = 1300;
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

export const points = (p: Project, pts: [number, number, number?][]) =>
  pts.map(([x, y, z]) => p(x, y, z).map((n) => n.toFixed(1)).join(',')).join(' ');

export const rectPoints = (p: Project, x0: number, y0: number, x1: number, y1: number, z = 0) =>
  points(p, [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]]);

export interface Block { x0: number; y0: number; x1: number; y1: number; h: number }

/** Decorative city blocks. They are not simulator data. */
export const BLOCKS: Block[] = (() => {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const spans: [number, number][] = [[-EXTENT, -248], [-152, 152], [248, EXTENT]];
  const out: Block[] = [];
  spans.forEach(([xa, xb], i) => {
    spans.forEach(([ya, yb], j) => {
      if (i === 1 && j === 1) return; // the park in the middle
      const nx = Math.max(2, Math.floor((xb - xa) / 170));
      const ny = Math.max(2, Math.floor((yb - ya) / 170));
      const wx = (xb - xa) / nx;
      const wy = (yb - ya) / ny;
      for (let a = 0; a < nx; a += 1) {
        for (let b = 0; b < ny; b += 1) {
          const x0 = xa + a * wx + 14;
          const y0 = ya + b * wy + 14;
          out.push({ x0, y0, x1: x0 + wx - 28, y1: y0 + wy - 28, h: [14, 22, 30, 44][Math.floor(rnd() * 4)] });
        }
      }
    });
  });
  return out.sort((p, q) => q.y0 - p.y0 || Math.abs(q.x0) - Math.abs(p.x0)); // far first
})();

export const TREES: [number, number][] = [[-90, 80], [-40, -70], [60, 40], [100, -90], [20, 110], [-100, -20], [80, 110]];

export interface Placed { x: number; y: number; vertical: boolean }

const nearest = (v: number) => (Math.abs(v - ROADS[0]) < Math.abs(v - ROADS[1]) ? ROADS[0] : ROADS[1]);

/** Put a vehicle on the drawn road, keeping the side of the road the simulator has it on. */
export function placeOnRoad(x: number, y: number): Placed {
  const roadX = nearest(x);
  const roadY = nearest(y);
  const vertical = Math.abs(x - roadX) < Math.abs(y - roadY);
  const widen = (offset: number) => Math.max(-16, Math.min(16, offset * 10));
  return vertical
    ? { x: roadX + widen(x - roadX), y, vertical }
    : { x, y: roadY + widen(y - roadY), vertical };
}
