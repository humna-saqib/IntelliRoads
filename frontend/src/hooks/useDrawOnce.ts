import { useEffect, useState } from 'react';

export const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/** True while a chart draws in for the first time, so live updates do not replay it. */
export function useDrawOnce(ready: boolean): boolean {
  const [drawing, setDrawing] = useState(() => !reducedMotion());
  useEffect(() => {
    if (!ready || !drawing) return undefined;
    const timer = setTimeout(() => setDrawing(false), 1200);
    return () => clearTimeout(timer);
  }, [ready, drawing]);
  return drawing;
}
