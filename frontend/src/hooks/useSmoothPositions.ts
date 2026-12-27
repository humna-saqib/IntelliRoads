import { useEffect, useRef, useState } from 'react';
import type { VehicleData } from '../types/traffic';

type XY = { x: number; y: number };

/** Glide vehicles between data updates so they do not jump. */
export function useSmoothPositions(vehicles: VehicleData[]): Map<string, XY> {
  const [shown, setShown] = useState<Map<string, XY>>(new Map());
  const current = useRef<Map<string, XY>>(new Map());
  const arrived = useRef(0);

  useEffect(() => {
    const from = current.current;
    const to = new Map(vehicles.map((v) => [v.vehicle_id, { x: v.position_x ?? 0, y: v.position_y ?? 0 }]));
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const started = performance.now();
    // Time since the last update, kept within sensible limits.
    const duration = Math.min(1500, Math.max(400, started - arrived.current));
    arrived.current = started;
    let frame = 0;
    const moved =
      from.size !== to.size ||
      [...to].some(([id, end]) => from.get(id)?.x !== end.x || from.get(id)?.y !== end.y);
    if (!moved) return undefined;

    const step = (now: number) => {
      const t = still ? 1 : Math.min(1, (now - started) / duration);
      const next = new Map<string, XY>();
      to.forEach((end, id) => {
        const begin = from.get(id);
        // A long jump means the vehicle was re-inserted: show it at once.
        const glide = begin && Math.hypot(end.x - begin.x, end.y - begin.y) < 80;
        next.set(id, glide ? { x: begin.x + (end.x - begin.x) * t, y: begin.y + (end.y - begin.y) * t } : end);
      });
      current.current = next;
      setShown(next);
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [vehicles]);

  return shown;
}
