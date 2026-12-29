import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import Scene from '../map/Scene';
import ZoomControls, { ZOOM_CONTROLS } from '../map/ZoomControls';
import { MAX_ZOOM, MIN_ZOOM, useMapZoom, type Zoom } from '../map/useMapZoom';
import { JUNCTION_XY, LANE, STOP, projector, type View } from '../map/geometry';
import { PlaceNames, ZOOM_HINT, boxAt, touches, type Box } from '../map/LiveMap';
import type { Player, Recording } from './playback';
import { sizeSprites, spriteBox, type Sprites } from './sprites';

const CLOSE_UP = 2.6; // size after a junction is chosen
const SHOWN = 520; // metres across the smaller side at normal size, so the queues are in view
const EMERGENCY = new Set(['ambulance', 'police', 'fire']);

/** The theme colours the canvas needs. */
function readInks() {
  const style = getComputedStyle(document.documentElement);
  const colour = (name: string, alpha = '1') => `rgb(${style.getPropertyValue(`--${name}`).trim()} / ${alpha})`;
  const beam = style.getPropertyValue('--map-beam-a').trim();
  return { low: colour('low'), medium: colour('medium'), high: colour('high'), beam: Number(beam) ? colour('map-beam', beam) : null };
}

interface Props {
  label: string;
  recording: Recording;
  now: Player['now'];
  onFrame: Player['onFrame'];
  drawings: Map<string, HTMLImageElement> | null;
  zoomState: [Zoom, React.Dispatch<React.SetStateAction<Zoom>>];
}

/** Replays one recorded side on the street map, seen from straight above. */
function PlaybackMap({ label, recording, now, onFrame, drawings, zoomState }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const visible = useRef(true);
  const inks = useRef(readInks());

  const { width, height } = size;
  const fit = Math.max(0.1, Math.min(width, height) / SHOWN);
  const zoom = useMapZoom(box, { cx: width / 2, cy: height / 2, width, height, unit: fit, following: false }, zoomState);
  const scale = fit * zoom.k;
  const view: View = useMemo(
    () => ({ width, height, scale, cx: width / 2 + zoom.x, cy: height / 2 + zoom.y, tilt: 0, tx: 0, ty: 0 }),
    [width, height, scale, zoom.x, zoom.y],
  );
  const p = useMemo(() => projector(view), [view]);
  // As on the live map: a drag slides the streets and redraws them only every 100 px.
  const slideX = zoom.x - Math.round(zoom.x / 100) * 100;
  const slideY = zoom.y - Math.round(zoom.y / 100) * 100;
  const sceneCx = view.cx - slideX;
  const sceneCy = view.cy - slideY;
  const sceneView = useMemo(
    () => ({ width, height, scale, cx: sceneCx, cy: sceneCy, tilt: 0, tx: 0, ty: 0 }),
    [width, height, scale, sceneCx, sceneCy],
  );

  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  // Steps, so a pinch does not make new pictures for every small change.
  const sharpness = 1.25 ** Math.ceil(Math.log(scale * 4 * ratio) / Math.log(1.25));
  const sprites = useRef<Sprites | null>(null);

  const draw = useCallback(() => {
    const ctx = canvas.current?.getContext('2d');
    if (!ctx || !sprites.current || !visible.current) return;
    const time = now();
    const ink = inks.current;

    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, view.width, view.height);

    // Local metres, nose toward +x, laid on the map.
    const place = (x: number, y: number, hx: number, hy: number, k: number) => {
      const [sx, sy] = p(x, y);
      if (sx < -80 || sy < -80 || sx > view.width + 80 || sy > view.height + 80) return false;
      const s = k * view.scale * ratio;
      ctx.setTransform(hx * s, -hy * s, hy * s, hx * s, sx * ratio, sy * ratio);
      return true;
    };

    // The lights of the second the vehicles are moving into, so nobody is seen driving on red.
    // Go is an arrow and stop is a bar, so it does not depend on colour alone.
    const larger = Math.max(1, Math.min(1.5, 0.95 / view.scale)); // still seen on a small map
    for (const { x, y, hx, hy, colour: tone } of recording.lightsAt(Math.ceil(time))) {
      if (!place(x - hx * (STOP - 1) + hy * LANE, y - hy * (STOP - 1) - hx * LANE, hx, hy, larger)) continue;
      ctx.beginPath();
      if (tone === 'low') {
        ctx.moveTo(-2, -4);
        ctx.lineTo(6, 0);
        ctx.lineTo(-2, 4);
        ctx.closePath();
      } else {
        ctx.rect(0, -4, 4, 8);
      }
      ctx.fillStyle = ink[tone];
      ctx.strokeStyle = '#232a33';
      ctx.lineWidth = 1 / (view.scale * larger);
      ctx.fill();
      ctx.stroke();
    }

    const shown = recording.vehiclesAt(time).map(({ art, pose }) => {
      const k = art.scale * pose.k;
      const half = (spriteBox(art.kind).w / 2 - 0.5) * k;
      return { art, pose, k, x: pose.x - pose.hx * half, y: pose.y - pose.hy * half };
    });
    // Shadows, and headlights at night, lie under every vehicle.
    for (const { art, pose, k, x, y } of shown) {
      if (!place(x, y, pose.hx, pose.hy, k)) continue;
      const b = spriteBox(art.kind);
      const front = b.x + b.w - 0.5;
      const side = b.h / 2 - 0.5;
      if (ink.beam) {
        ctx.fillStyle = ink.beam;
        ctx.beginPath();
        ctx.moveTo(front, -side * 0.6);
        ctx.lineTo(front + 3.5, -side * 0.6 - 0.8);
        ctx.lineTo(front + 3.5, side * 0.6 + 0.8);
        ctx.lineTo(front, side * 0.6);
        ctx.fill();
      }
      ctx.fillStyle = 'rgb(12 17 24 / 0.25)';
      ctx.fillRect(b.x + 0.6, b.y + 0.8, b.w - 0.9, b.h - 0.9);
    }
    for (const { art, pose, k, x, y } of shown) {
      if (!place(x, y, pose.hx, pose.hy, k)) continue;
      const b = spriteBox(art.kind);
      ctx.drawImage(sprites.current.get(art.name)!, b.x, b.y, b.w, b.h);
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.strokeStyle = '#1668e3';
    ctx.lineWidth = 2;
    for (const { art, x, y } of shown) {
      if (!EMERGENCY.has(art.kind)) continue;
      const [sx, sy] = p(x, y);
      ctx.beginPath();
      ctx.arc(sx, sy, Math.max(10, 11.5 * view.scale), 0, 2 * Math.PI);
      ctx.stroke();
    }
  }, [recording, now, p, view, ratio]);

  useEffect(() => {
    if (!drawings || !width) return;
    sprites.current = sizeSprites(drawings, sharpness);
  }, [drawings, sharpness, width > 0]);

  // Draw for every tick of the clock, and at once when the view, size or data changes.
  useEffect(() => {
    draw();
    return onFrame(draw);
  }, [draw, onFrame, drawings, sharpness]);

  useEffect(() => {
    const el = box.current!;
    const measure = () => setSize({ width: el.clientWidth, height: el.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const latest = useRef(draw);
  latest.current = draw;
  useEffect(() => {
    // Nothing is drawn while the map is scrolled out of view, as the lower map often is on a phone.
    const seen = new IntersectionObserver(([entry]) => {
      visible.current = entry.isIntersecting;
      latest.current();
    });
    seen.observe(box.current!);
    const theme = new MutationObserver(() => {
      inks.current = readInks();
      latest.current();
    });
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => { seen.disconnect(); theme.disconnect(); };
  }, []);

  const zoomAt = { left: width - ZOOM_CONTROLS.width - 8, top: (height - ZOOM_CONTROLS.height) / 2 };
  const covered: Box[] = [boxAt(zoomAt.left, zoomAt.top, ZOOM_CONTROLS.width, ZOOM_CONTROLS.height, 0, 0)];
  const pills = Object.entries(JUNCTION_XY).map(([id, [x, y]]) => {
    const [sx, sy] = p(x + Math.sign(x) * 15, y + Math.sign(y) * 15);
    const inView = sx > 0 && sx < width && sy > 0 && sy < height;
    return { name: id.slice(-1), x, y, inView, at: boxAt(sx, sy, 44, 44, x < 0 ? 1 : 0, y > 0 ? 1 : 0) };
  });
  // A letter whose junction is out of view waits at the edge, beside anything that is there already.
  [...pills].sort((a, b) => Number(b.inView) - Number(a.inView)).forEach((pill) => {
    // The box has 8 px of air round the letter.
    const left = Math.max(-4, Math.min(width - 40, pill.at.left));
    const top = Math.max(-4, Math.min(height - 40, pill.at.top));
    const inward = left > width / 2 ? -44 : 44;
    const spots = (pill.inView ? [0] : [0, 1, 2, 3, 4, 5]).map((n) => boxAt(left + n * inward, top, 44, 44, 0, 0));
    pill.at = spots.find((spot) => !covered.some((c) => touches(spot, c))) ?? spots[0];
    covered.push(pill.at);
  });

  return (
    <div
      ref={box}
      tabIndex={0}
      role="group"
      aria-label={`${label} map. Plus and minus zoom both maps, 0 resets, arrow keys move when zoomed in.`}
      {...zoom.handlers}
      className={clsx('relative h-full w-full select-none overflow-clip', zoom.canDrag && (zoom.dragging ? 'cursor-grabbing' : 'cursor-grab'))}
      style={{ touchAction: zoom.canDrag ? 'none' : 'pan-y' }}
    >
      {width > 0 && (
        <>
          <svg width={width} height={height} className="absolute inset-0" aria-hidden="true">
            <rect width={width} height={height} style={{ fill: 'rgb(var(--map-ground))' }} />
            <g pointerEvents="none" transform={`translate(${slideX} ${slideY})`}>
              <Scene view={sceneView} />
            </g>
            <PlaceNames p={p} scale={scale} free={{ left: 0, top: 0, right: width, bottom: height }} covered={covered} />
          </svg>
          <canvas
            ref={canvas}
            width={Math.round(width * ratio)}
            height={Math.round(height * ratio)}
            style={{ width, height }}
            className="pointer-events-none absolute inset-0"
            role="img"
            aria-label={`Traffic with ${label}. The numbers are under the map.`}
          />
          {pills.map(({ name, x, y, inView, at }) => (
            <button
              key={name}
              type="button"
              aria-label={`Show junction ${name} close up on both maps`}
              title={`Junction ${name} close up`}
              onClick={() => zoomState[1]({ k: CLOSE_UP, x: -x * CLOSE_UP, y: y * CLOSE_UP })}
              className="absolute flex h-11 w-11 items-center justify-center"
              style={{ left: at.left, top: at.top }}
            >
              <span className={clsx('flex h-7 w-7 items-center justify-center rounded-[var(--r-control)] text-label-sm font-bold shadow-md', inView ? 'bg-surface' : 'bg-surface-container-high')}>{name}</span>
            </button>
          ))}
          <ZoomControls
            style={zoomAt}
            onIn={zoom.zoomIn}
            onOut={zoom.zoomOut}
            onReset={zoom.reset}
            canIn={zoom.k < MAX_ZOOM}
            canOut={zoom.k > MIN_ZOOM}
            canReset={zoom.k !== 1 || zoom.x !== 0 || zoom.y !== 0}
          />
          <p role="status" className="pointer-events-none absolute inset-x-0 top-gutter-sm flex justify-center">
            {zoom.hint && <span className="rounded-[var(--r-control)] bg-surface px-3 py-2 text-label-sm font-bold shadow-md">{ZOOM_HINT}</span>}
          </p>
        </>
      )}
    </div>
  );
}

// The numbers change every second, the map only draws on its canvas.
export default memo(PlaybackMap);
