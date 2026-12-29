import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CompareResult, Side } from '../../services/compare';
import { reducedMotion } from '../../hooks/useDrawOnce';
import { artFor, drawnLength, type Art } from '../map/vehicles';
import { between, type Pose } from '../map/layout';
import { LANE, ROADS } from '../map/geometry';
import { drawQueue, type Trip } from './queues';

export interface Light { x: number; y: number; hx: number; hy: number; colour: 'low' | 'medium' | 'high' }
export interface Shown { art: Art; pose: Pose }

/** A recorded side, ready to be drawn at any moment. */
export interface Recording {
  vehiclesAt: (time: number) => Shown[];
  /** The lights that control the movement into this second. */
  lightsAt: (second: number) => Light[];
}

const LIGHT = { g: 'low', y: 'medium', r: 'high' } as const;

export function openRecording(result: CompareResult, name: Side): Recording {
  const { map, vehicles, seconds } = result;
  const side = result[name];

  // Metres along the route for every second on the road.
  const tracks = side.tracks.map((track, i) => {
    if (!track) return null;
    const [first, start, moves] = track;
    const metres = new Float32Array(moves.length + 1);
    let half = start;
    metres[0] = half / 2;
    for (let n = 0; n < moves.length; n += 1) {
      half += parseInt(moves[n], 36);
      metres[n + 1] = half / 2;
    }
    const type = map.types[vehicles[i][0]].id;
    const kind = type === 'motorcycle' || type === 'bus' ? type : type === 'passenger' ? 'car' : 'emergency';
    const id = String(i);
    return { id, first, metres, art: artFor(id, kind, type, true) };
  });

  const routes = map.routes.map(({ segments }) => {
    let end = 0;
    return segments.map(({ lane, from, to }) => {
      const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
      const start = end;
      end += length;
      return { lane, from, start, end, hx: (to[0] - from[0]) / length, hy: (to[1] - from[1]) / length };
    });
  });

  // Vehicles on the same road in the same direction make one queue.
  const nearest = (v: number) => (Math.abs(v - ROADS[0]) < Math.abs(v - ROADS[1]) ? ROADS[0] : ROADS[1]);
  const queues = new Map<string, { hx: number; hy: number; road: number; trips: Trip[]; members: number[] }>();
  tracks.forEach((track, i) => {
    if (!track) return;
    const [{ from, hx: dx, hy: dy }] = routes[vehicles[i][1]];
    const [hx, hy] = [Math.round(dx), Math.round(dy)]; // every route is one straight road
    const road = nearest(hx ? from[1] : from[0]);
    const key = `${hx}:${hy}:${road}`;
    let queue = queues.get(key);
    if (!queue) queues.set(key, (queue = { hx, hy, road, trips: [], members: [] }));
    const origin = from[0] * hx + from[1] * hy;
    queue.trips.push({ first: track.first, s: track.metres.map((m) => origin + m), length: drawnLength(track.art) });
    queue.members.push(i);
  });
  const placed = tracks.map((): ((n: number) => Pose) | null => null);
  queues.forEach(({ hx, hy, road, trips, members }) => {
    drawQueue(trips, hx + hy, seconds).forEach(({ front, k }, q) => {
      placed[members[q]] = (n) => {
        const along = front[n] * (hx + hy);
        // Right of travel is (hy, -hx).
        return hx ? { x: along, y: road - hx * LANE, hx, hy, k: k[n] } : { x: road + hy * LANE, y: along, hx, hy, k: k[n] };
      };
    });
  });

  const posesAt = (second: number) => {
    const poses = new Map<string, Pose>();
    tracks.forEach((track, i) => {
      if (!track || second < track.first || second >= track.first + track.metres.length) return;
      poses.set(track.id, placed[i]!(second - track.first));
    });
    return poses;
  };

  // Drawing moves between two seconds, so only those two are kept.
  const kept = new Map<number, Map<string, Pose>>();
  const poses = (second: number) => {
    let found = kept.get(second);
    if (!found) {
      kept.forEach((_, key) => Math.abs(key - second) > 1 && kept.delete(key));
      kept.set(second, (found = posesAt(second)));
    }
    return found;
  };

  const lanes = new Map(routes.flat().map((s) => [s.lane, s]));
  const lamps = Object.entries(map.signals).flatMap(([junction, ids]) =>
    ids.map((lane, i) => {
      const { from, hx, hy, start, end } = lanes.get(lane)!;
      return { changes: side.signals[junction], i, x: from[0] + hx * (end - start), y: from[1] + hy * (end - start), hx, hy };
    }));

  return {
    vehiclesAt(time) {
      const now = Math.min(Math.floor(time), seconds);
      const from = poses(now);
      const to = time > now ? poses(now + 1) : from;
      const shown: Shown[] = [];
      from.forEach((pose, id) => {
        const next = to.get(id);
        shown.push({ art: tracks[Number(id)]!.art, pose: next ? between(pose, next, time - now) : pose });
      });
      return shown;
    },
    lightsAt(second) {
      return lamps.map(({ changes, i, x, y, hx, hy }) => {
        let state = changes[0][1];
        for (const [from, next] of changes) {
          if (from > second) break;
          state = next;
        }
        return { x, y, hx, hy, colour: LIGHT[state[i].toLowerCase() as keyof typeof LIGHT] ?? 'high' };
      });
    },
  };
}

export const SPEEDS = [1, 4, 10];

export interface Player {
  playing: boolean;
  second: number; // whole seconds, for the numbers
  speed: number;
  toggle: () => void;
  restart: () => void;
  seek: (second: number) => void;
  setSpeed: (speed: number) => void;
  /** The exact time, read by the maps. */
  now: () => number;
  /** Calls back for every new picture. Returns the way to stop. */
  onFrame: (draw: () => void) => () => void;
}

/** One clock for both maps, so they always show the same moment. */
export function usePlayer(seconds: number, autoPlay: boolean): Player {
  const [playing, setPlaying] = useState(() => autoPlay && !reducedMotion());
  const [second, setSecond] = useState(0);
  const [speed, setSpeed] = useState(4);
  const time = useRef(0);
  const draws = useRef(new Set<() => void>());

  const show = useCallback((value: number) => {
    time.current = value;
    setSecond(Math.floor(value));
    draws.current.forEach((draw) => draw());
  }, []);

  useEffect(() => {
    if (!playing) return undefined;
    let last = performance.now();
    let frame = requestAnimationFrame(function step(at) {
      // A tab that was in the background goes on from where it was.
      const passed = Math.min(Math.max(0, at - last), 250) / 1000;
      last = at;
      const next = Math.min(seconds, time.current + passed * speed);
      show(next);
      if (next < seconds) frame = requestAnimationFrame(step);
      else setPlaying(false);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing, speed, seconds, show]);

  // With reduced motion the picture steps once per second and does not glide.
  const now = useCallback(() => (reducedMotion() ? Math.floor(time.current) : time.current), []);
  const onFrame = useCallback((draw: () => void) => {
    draws.current.add(draw);
    return () => { draws.current.delete(draw); };
  }, []);

  return useMemo(() => ({
    playing,
    second,
    speed,
    setSpeed,
    toggle: () => {
      if (!playing && time.current >= seconds) show(0);
      setPlaying(!playing);
    },
    restart: () => { show(0); setPlaying(true); },
    seek: show,
    now,
    onFrame,
  }), [playing, second, speed, seconds, show, now, onFrame]);
}
