// Drawn positions for a whole recording. The live map can only look at one moment, so it may
// have to change the size of a full street at once, which moves the whole queue. Here every
// second is known in advance: sizes change slowly, and no vehicle is ever drawn driving back.
import { ROADS } from '../map/geometry';
import { CLEAR, GAP, SMALLEST, remap } from '../map/layout';

/** One vehicle on its straight road. `s` is its place in the direction of travel for each second. */
export interface Trip { first: number; s: Float32Array; length: number }
export interface Drawn { front: Float32Array; k: Float32Array }

const SIZE_STEP = 0.03; // most the size may change in one second
const LAG = 3; // metres a vehicle may be drawn behind its true place while it leaves a junction

/** Places the vehicles of one road and direction, for all seconds. `sign` is the direction on the map axis. */
export function drawQueue(trips: Trip[], sign: number, seconds: number): Drawn[] {
  const [j0, j1] = [ROADS[0] * sign, ROADS[1] * sign].sort((a, b) => a - b);
  const passed = (s: number) => (s > j1 ? j1 : s > j0 ? j0 : -Infinity);
  const own = trips.map(({ s }) => s.map((v) => {
    const j = Math.abs(v - j0) < Math.abs(v - j1) ? j0 : j1;
    return j + remap(v - j);
  }));
  const drawn = trips.map(({ s }) => ({ front: new Float32Array(s.length), k: new Float32Array(s.length).fill(1) }));

  // Vehicles on the road in each second, front first.
  const present = Array.from({ length: seconds + 1 }, (_, t) => {
    const list: number[] = [];
    trips.forEach(({ first, s }, i) => { if (t >= first && t < first + s.length) list.push(i); });
    return list.sort((a, b) => trips[b].s[t - trips[b].first] - trips[a].s[t - trips[a].first] || a - b);
  });

  // 1. The size each street needs in each second, so its queue does not reach back over a junction.
  // A vehicle that is just leaving the junction does not count, or it would shrink the street for a moment.
  present.forEach((list, t) => {
    const at = (i: number) => t - trips[i].first;
    let limit = Infinity;
    for (let from = 0; from < list.length;) {
      const behind = passed(trips[list[from]].s[at(list[from])]);
      let to = from + 1;
      while (to < list.length && passed(trips[list[to]].s[at(list[to])]) === behind) to += 1;
      const link = list.slice(from, to);
      const free = link.map((i) => own[i][at(i)]); // where each would be with nothing ahead
      const step = link.map((i) => trips[i].length + GAP);
      from = to;
      const place = (k: number) => {
        let next = limit;
        let fits = true;
        for (let q = 0; q < free.length; q += 1) {
          const front = Math.min(free[q], next);
          next = front - step[q] * k;
          if (front < free[q] - LAG && next + GAP * k < behind + CLEAR) fits = false;
        }
        return { fits, next };
      };
      let k = 1;
      let high = 1;
      if (!place(1).fits) {
        k = SMALLEST;
        for (let n = 0; n < 8; n += 1) {
          const middle = (k + high) / 2;
          if (place(middle).fits) k = middle;
          else high = middle;
        }
      }
      limit = place(k).next;
      for (const i of link) drawn[i].k[at(i)] = k;
    }
  });

  // 2. Each vehicle gets smaller early and larger slowly.
  for (const { k } of drawn) {
    for (let n = 1; n < k.length; n += 1) k[n] = Math.min(k[n], k[n - 1] + SIZE_STEP);
    for (let n = k.length - 2; n >= 0; n -= 1) k[n] = Math.min(k[n], k[n + 1] + SIZE_STEP);
  }

  // 3. Place them. A vehicle grows only into free space, so the one behind never has to move back.
  present.forEach((list, t) => {
    let next = Infinity;
    list.forEach((i, place) => {
      const n = t - trips[i].first;
      const { front, k } = drawn[i];
      front[n] = Math.min(own[i][n], next);
      if (n > 0) k[n] = Math.min(k[n], k[n - 1] + SIZE_STEP);
      const follower = list[place + 1];
      const before = follower === undefined ? undefined : drawn[follower].front[t - 1 - trips[follower].first];
      if (before !== undefined) k[n] = Math.max(SMALLEST, Math.min(k[n], (front[n] - before) / (trips[i].length + GAP)));
      next = front[n] - (trips[i].length + GAP) * k[n];
    });
  });
  return drawn;
}
