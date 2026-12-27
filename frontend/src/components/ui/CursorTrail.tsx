import { useEffect, useRef } from 'react';

const LIFE_MS = 400;
const RADIUS = 3;
const GAP = 10; // px between dots
const MAX_DOTS = 40;

/** Small fading dots behind the mouse. Off on touch screens and when reduced motion is on. */
export default function CursorTrail() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return undefined;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)');
    let dots: { x: number; y: number; born: number }[] = [];
    let last: { x: number; y: number } | null = null;
    let frame = 0;

    const resize = () => {
      const ratio = window.devicePixelRatio || 1;
      canvas.width = window.innerWidth * ratio;
      canvas.height = window.innerHeight * ratio;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    };

    const draw = (now: number) => {
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      dots = dots.filter((d) => now - d.born < LIFE_MS);
      ctx.fillStyle = `rgb(${getComputedStyle(document.documentElement).getPropertyValue('--accent-soft').trim().split(/\s+/).join(',')})`;
      dots.forEach((d) => {
        const left = Math.min(1, 1 - (now - d.born) / LIFE_MS);
        ctx.globalAlpha = left * 0.9;
        ctx.beginPath();
        ctx.arc(d.x, d.y, RADIUS * left, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.globalAlpha = 1;
      // Stops by itself when the mouse rests, so an idle page does no work.
      frame = dots.length ? requestAnimationFrame(draw) : 0;
    };

    const move = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || still.matches) return;
      const { clientX: x, clientY: y } = e;
      if (last && Math.hypot(x - last.x, y - last.y) < GAP) return;
      last = { x, y };
      dots.push({ x, y, born: performance.now() });
      if (dots.length > MAX_DOTS) dots.shift();
      if (!frame) frame = requestAnimationFrame(draw);
    };

    resize();
    window.addEventListener('resize', resize);
    window.addEventListener('pointermove', move, { passive: true });
    return () => {
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', move);
      cancelAnimationFrame(frame);
    };
  }, []);

  return <canvas ref={ref} aria-hidden="true" className="pointer-events-none fixed inset-0 z-50 h-full w-full" />;
}
