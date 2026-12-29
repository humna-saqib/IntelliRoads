// Display only layout. It turns simulator positions (the front of each vehicle) into drawn
// positions: on the drawn lane, stopping at the drawn stop line, and never overlapping,
// although the drawings are much larger than the vehicles. Simulator data is not changed.
// A queue too long for its link is drawn smaller, so it never reaches back over the junction.
// Turning routes are not supported: the network's routes all go straight through.
import { LANE, ROADS, STOP } from './geometry';

export interface LayoutInput { id: string; lane: string; x: number; y: number; length: number } // length as drawn
// Front of the drawing, its heading, and its size (1, or less in a queue that would not fit).
export interface Pose { x: number; y: number; hx: number; hy: number; k: number }

type Dir = [number, number];
const E: Dir = [1, 0];
const W: Dir = [-1, 0];
const N: Dir = [0, 1];
const S: Dir = [0, -1];

const LANES: Record<string, Dir> = {
  lane_A_west_in: E, lane_A_west_out: W, lane_A_north_in: S, lane_A_north_out: N,
  lane_AB_east: E, lane_AB_west: W, lane_B_east_in: W, lane_B_east_out: E,
  lane_B_north_in: S, lane_B_north_out: N, lane_BC_south: S, lane_BC_north: N,
  lane_C_east_in: W, lane_C_east_out: E, lane_C_south_in: N, lane_C_south_out: S,
  lane_CD_west: W, lane_CD_east: E, lane_D_west_in: E, lane_D_west_out: W,
  lane_D_south_in: N, lane_D_south_out: S, lane_AD_south: S, lane_AD_north: N,
};

const nearest = (v: number) => (Math.abs(v - ROADS[0]) < Math.abs(v - ROADS[1]) ? ROADS[0] : ROADS[1]);

function direction(lane: string, x: number, y: number): Dir {
  const known = LANES[lane];
  if (known) return known;
  // Unknown lane: traffic keeps to the right of its road.
  const ox = x - nearest(x);
  const oy = y - nearest(y);
  if (Math.abs(ox) < Math.abs(oy)) return ox < 0 ? S : N;
  return oy < 0 ? E : W;
}

const RAW_STOP = -1; // where SUMO holds a waiting front, from the junction centre
const DRAWN_STOP = -(STOP + 1.5);
const BEFORE = -60;
const AFTER = 12; // short, so a vehicle that has been let through is soon drawn through
export const CLEAR = 9.5; // a queue's last rear stays this far past the junction behind it
export const SMALLEST = 0.4; // at this size the drawings fit SUMO's own spacing

/** Distance from a junction as drawn. Continuous and increasing, so nothing jumps. */
export function remap(u: number): number {
  if (u <= BEFORE || u >= AFTER) return u;
  if (u <= RAW_STOP) return BEFORE + ((u - BEFORE) * (DRAWN_STOP - BEFORE)) / (RAW_STOP - BEFORE);
  return DRAWN_STOP + ((u - RAW_STOP) * (AFTER - DRAWN_STOP)) / (AFTER - RAW_STOP);
}

export const GAP = 2.5;

export function layout(items: LayoutInput[]): Map<string, Pose> {
  const streams = new Map<string, { item: LayoutInput; s: number; dir: Dir; road: number; sign: number }[]>();
  for (const item of items) {
    const dir = direction(item.lane, item.x, item.y);
    const across = dir[0] !== 0;
    const sign = across ? dir[0] : dir[1];
    const road = nearest(across ? item.y : item.x);
    const s = (across ? item.x : item.y) * sign; // distance along the direction of travel
    const key = `${across}:${road}:${sign}`;
    let list = streams.get(key);
    if (!list) streams.set(key, (list = []));
    list.push({ item, s, dir, road, sign });
  }

  const out = new Map<string, Pose>();
  streams.forEach((list) => {
    list.sort((a, b) => b.s - a.s || (a.item.id < b.item.id ? -1 : 1));
    const { dir: [hx, hy], road, sign } = list[0];
    const [j0, j1] = [ROADS[0] * sign, ROADS[1] * sign].sort((a, b) => a - b);
    // The last junction a vehicle has passed: none, the first or the second.
    const passed = (s: number) => (s > j1 ? j1 : s > j0 ? j0 : -Infinity);
    let limit = Infinity; // how far forward the next front may be drawn
    for (let from = 0; from < list.length; ) {
      // One link's worth of vehicles, front first.
      const behind = passed(list[from].s);
      let to = from + 1;
      while (to < list.length && passed(list[to].s) === behind) to += 1;
      const link = list.slice(from, to);
      from = to;
      const place = (k: number) => {
        let next = limit;
        let fits = true;
        const fronts = link.map(({ item, s }) => {
          const j = Math.abs(s - j0) < Math.abs(s - j1) ? j0 : j1;
          const own = j + remap(s - j);
          const front = Math.min(own, next);
          if (front < own && front - item.length * k < behind + CLEAR) fits = false;
          next = front - (item.length + GAP) * k;
          return front;
        });
        return { fronts, next, fits };
      };
      let k = 1;
      let placed = place(k);
      if (!placed.fits) {
        let low = SMALLEST;
        let high = 1;
        for (let i = 0; i < 8; i += 1) {
          const mid = (low + high) / 2;
          if (place(mid).fits) low = mid;
          else high = mid;
        }
        k = low;
        placed = place(k);
      }
      limit = placed.next;
      link.forEach(({ item }, i) => {
        const along = placed.fronts[i] * sign;
        // Right of travel is (hy, -hx).
        out.set(item.id, hx !== 0
          ? { x: along, y: road - hx * LANE, hx, hy, k }
          : { x: road + hy * LANE, y: along, hx, hy, k });
      });
    }
  });
  return out;
}

/** Pose part way (t from 0 to 1) between two updates. */
export function between(a: Pose, b: Pose, t: number): Pose {
  if (t >= 1) return b;
  const hx = a.hx + (b.hx - a.hx) * t;
  const hy = a.hy + (b.hy - a.hy) * t;
  const len = Math.hypot(hx, hy);
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    hx: len > 0.01 ? hx / len : b.hx,
    hy: len > 0.01 ? hy / len : b.hy,
    k: a.k + (b.k - a.k) * t,
  };
}
