import { useCallback, useEffect, useLayoutEffect, useReducer, useRef } from 'react';
import { between, type Pose } from '../components/map/layout';

/** One server update. `time` is the server clock in seconds, `greens` the junctions with a green light. */
export interface Shot { time: number; poses: Map<string, Pose>; greens: string }

const MIN_SPARE = 0.3; // seconds of data kept in hand beyond the normal gap between updates
const START_SPARE = 0.5;
const MAX_SPARE = 1.2;
const EASE = 0.3; // with less than this left to play, playback slows down and does not stop dead
const JUMP = 3; // seconds off the wanted time: go there at once
const MAX_GAP = 6; // a longer silence starts again
const KEEP = 12; // updates held at most, for a hidden tab that does not play them
const MAX_LEAP = 120; // metres a second; faster means the vehicle was put in again

const clamp = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));

/**
 * Plays updates a little behind the newest one, so a late update does not stop the cars.
 * It never draws past the newest data: a car is not shown going through a red light it stopped at.
 */
export class Playback<S extends Shot> {
  shots: S[] = [];
  private head = 0; // server time on screen
  private wall = 0; // local time of the last step
  private delays: number[] = []; // arrival minus server time, recent updates
  private gap = 1; // usual seconds between updates
  private spare = START_SPARE;

  push(shot: S, now: number) {
    const last = this.shots[this.shots.length - 1];
    if (last) {
      const gap = shot.time - last.time;
      // The same update twice, or an older one that came by the slower way.
      if (gap <= 0 && gap > -MAX_GAP) return;
      if (gap < 0 || gap > MAX_GAP) {
        this.shots = [];
        this.delays = [];
        this.gap = 1;
        this.spare = START_SPARE;
      } else {
        this.gap += (clamp(gap, 0.5, 4) - this.gap) * 0.2;
      }
    }
    // Waiting for data is not time to catch up on.
    if (!last || this.head >= last.time) this.wall = now;
    this.shots.push(shot);
    if (this.shots.length > KEEP) {
      this.shots.shift();
      this.head = Math.max(this.head, this.shots[0].time);
    }
    this.delays.push(now - shot.time);
    if (this.delays.length > 30) this.delays.shift();
    if (this.delays.length >= 5) {
      const sorted = [...this.delays].sort((a, b) => a - b);
      const late = sorted[Math.floor((sorted.length - 1) * 0.95)] - sorted[0];
      this.spare = clamp(late + 0.1, MIN_SPARE, MAX_SPARE);
    }
    if (this.shots.length === 1) this.head = shot.time;
  }

  /** Move on to local time `now` (seconds). False when everything received has been shown. */
  step(now: number, still: boolean): boolean {
    const newest = this.shots[this.shots.length - 1];
    if (!newest) return false;
    const passed = Math.max(0, now - this.wall);
    this.wall = now;
    const left = newest.time - this.head;
    const wanted = now - Math.min(...this.delays) - this.gap - this.spare;
    const off = wanted - this.head;
    if (still) this.head = newest.time;
    else if (Math.abs(off) > JUMP) this.head = clamp(wanted, this.shots[0].time, newest.time); // hidden tab, long silence
    else if (left > 0) {
      // Drift to the wanted time a little faster or slower; nothing visibly jumps.
      const rate = clamp(1 + off * 0.5, 0.8, 1.25) * Math.min(1, left / EASE);
      this.head = Math.min(newest.time, this.head + Math.min(passed * rate, left));
      if (newest.time - this.head < 0.004) this.head = newest.time;
    }
    while (this.shots.length > 2 && this.shots[1].time <= this.head) this.shots.shift();
    return this.head < newest.time;
  }

  /** The last update reached. Lights, labels and the list of vehicles come from this one. */
  get shown(): S | undefined {
    const [a, b] = this.shots;
    return b && b.time <= this.head ? b : a;
  }

  /** The update the vehicles are moving to, once they have left the one in `shown`. */
  get next(): S | undefined {
    const [a, b] = this.shots;
    return b && a.time < this.head && this.head < b.time ? b : undefined;
  }

  /** Where a vehicle is drawn now. */
  pose(id: string): Pose | undefined {
    const [a, b] = this.shots;
    const from = a?.poses.get(id);
    const to = b?.poses.get(id);
    if (!b) return from;
    if (b.time <= this.head) return to;
    // Gone from the map, or not there yet.
    if (!from || !to) return this.head > a.time ? undefined : from;
    if (from.x === to.x && from.y === to.y && from.k === to.k && from.hx === to.hx && from.hy === to.hy) return from;
    const span = b.time - a.time;
    if (Math.hypot(to.x - from.x, to.y - from.y) > MAX_LEAP * Math.max(1, span)) return from;
    return between(from, to, clamp((this.head - a.time) / span, 0, 1));
  }
}

/**
 * Runs the playback. The component renders when a new update is reached or a light changes on the
 * way to it; in between, `paint` is called on every frame and moves the drawings itself.
 */
export function usePlayback<S extends Shot>(latest: S | null, paint: (play: Playback<S>) => void): Playback<S> {
  const [, render] = useReducer((n: number) => n + 1, 0);
  const play = useRef<Playback<S>>();
  play.current ??= new Playback<S>();
  const paintNow = useRef(paint);
  const frame = useRef(0);
  const reached = useRef<S>();
  const greens = useRef('');
  const calm = useRef<MediaQueryList>();

  const tick = useCallback(() => {
    const p = play.current!;
    calm.current ??= window.matchMedia('(prefers-reduced-motion: reduce)');
    const more = p.step(performance.now() / 1000, calm.current.matches);
    frame.current = more ? requestAnimationFrame(tick) : 0;
    paintNow.current(p);
    const lit = (p.next ?? p.shown)?.greens ?? '';
    if (p.shown !== reached.current || lit !== greens.current) {
      reached.current = p.shown;
      greens.current = lit;
      render();
    }
  }, []);

  // Before the browser draws, so nothing is seen in an old place.
  useLayoutEffect(() => {
    paintNow.current = paint;
    paint(play.current!);
  });

  useEffect(() => {
    if (!latest) return;
    play.current!.push(latest, performance.now() / 1000);
    if (!frame.current) frame.current = requestAnimationFrame(tick);
  }, [latest, tick]);

  useEffect(() => () => {
    cancelAnimationFrame(frame.current);
    frame.current = 0;
  }, []);

  return play.current;
}
