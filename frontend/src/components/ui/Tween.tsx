import { useEffect, useRef, useState } from 'react';
import { reducedMotion } from '../../hooks/useDrawOnce';

/** Counts smoothly to a new number. Text after the number (a unit) is kept. */
export default function Tween({ value }: { value: string | number }) {
  const match = /^(-?\d+(?:\.(\d+))?)(.*)$/.exec(String(value));
  const target = match ? Number(match[1]) : null;
  const [shown, setShown] = useState(target);
  const from = useRef(target);

  useEffect(() => {
    const start = from.current;
    if (target === null || start === null || start === target || reducedMotion()) {
      from.current = target;
      setShown(target);
      return undefined;
    }
    const began = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const t = Math.max(0, Math.min(1, (now - began) / 600));
      from.current = start + (target - start) * (1 - (1 - t) ** 3);
      setShown(from.current);
      if (t < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [target]);

  if (!match || shown === null) return <>{value}</>;
  return <>{shown.toFixed(match[2]?.length ?? 0) + match[3]}</>;
}
