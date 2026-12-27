import { useEffect, useRef, useState } from 'react';
import { between, type Pose } from '../components/map/layout';

/** Glide vehicles between data updates so they do not jump. */
export function useSmoothPositions(targets: Map<string, Pose>): Map<string, Pose> {
  const [shown, setShown] = useState<Map<string, Pose>>(new Map());
  const current = useRef<Map<string, Pose>>(new Map());
  const arrived = useRef(0);

  useEffect(() => {
    const from = current.current;
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const started = performance.now();
    // Time since the last update, kept within sensible limits.
    const duration = Math.min(1500, Math.max(400, started - arrived.current));
    arrived.current = started;
    let frame = 0;
    const moved =
      from.size !== targets.size ||
      [...targets].some(([id, end]) => from.get(id)?.x !== end.x || from.get(id)?.y !== end.y);
    if (!moved) return undefined;

    const step = (now: number) => {
      const t = still ? 1 : Math.max(0, Math.min(1, (now - started) / duration));
      const next = new Map<string, Pose>();
      targets.forEach((end, id) => {
        const begin = from.get(id);
        // A long jump means the vehicle was re-inserted: show it at once.
        const glide = begin && Math.hypot(end.x - begin.x, end.y - begin.y) < 120;
        next.set(id, glide ? between(begin, end, t) : end);
      });
      current.current = next;
      setShown(next);
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [targets]);

  return shown;
}
