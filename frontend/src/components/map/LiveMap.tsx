import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import clsx from 'clsx';
import { useTraffic } from '../../context/TrafficContext';
import { useSmoothPositions } from '../../hooks/useSmoothPositions';
import { junctionFor, junctionName } from '../../utils/junctions';
import type { SignalPhase, VehicleData } from '../../types/traffic';
import Scene from './Scene';
import { JUNCTION_XY, placeOnRoad, points, projector, rectPoints, type Project, type View } from './geometry';

export type MapMode = '3d' | '2d' | 'follow';

export interface Insets { top: number; right: number; bottom: number; left: number }

const PHASE_WORD: Record<SignalPhase, string> = { GREEN: 'Green', YELLOW: 'Yellow', RED: 'Red' };
const PHASE_VAR: Record<SignalPhase, string> = { GREEN: 'low', YELLOW: 'medium', RED: 'high' };
const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

// half length, half width, body height
const SIZE: Record<string, [number, number, number]> = {
  car: [10, 6, 9],
  motorcycle: [6, 3, 7],
  bus: [18, 7, 15],
  emergency: [15, 8, 17],
  unknown: [10, 6, 9],
};

const bodyFill = (type: string) => `rgb(var(--car-${type}))`;

function VehicleShapeBase({ p, v, x, y, scale }: { p: Project; v: VehicleData; x: number; y: number; scale: number }) {
  const at = placeOnRoad(x, y);
  const sent = String(v.vehicle_type).toLowerCase(); // the server sends capitals
  const type = SIZE[sent] ? sent : 'unknown';
  const [long, wide, high] = SIZE[type];
  const [w, h] = at.vertical ? [wide, long] : [long, wide];
  const x0 = at.x - w;
  const x1 = at.x + w;
  const y0 = at.y - h;
  const y1 = at.y + h;
  const emergency = type === 'emergency';
  const [sx, sy] = p(at.x, at.y, high);

  return (
    <g>
      <title>{`${v.vehicle_id}, ${type}, ${(v.speed * 3.6).toFixed(0)} km/h`}</title>
      <polygon points={rectPoints(p, x0 + 5, y0 - 6, x1 + 6, y1 - 4)} fill="#000" opacity={0.18} />
      <polygon points={points(p, [[x0, y0, 2], [x1, y0, 2], [x1, y0, high], [x0, y0, high]])} style={{ fill: bodyFill(type) }} opacity={0.75} />
      <polygon
        points={rectPoints(p, x0, y0, x1, y1, high)}
        style={{ fill: bodyFill(type) }}
        stroke={emergency ? 'rgb(var(--accent))' : '#FFFFFF'}
        strokeWidth={emergency ? 2.5 : 0.8}
      />
      {emergency && v.vehicle_id.includes('amb') ? (
        <g stroke="#DC2626" strokeWidth={4 * scale}>
          <line x1={sx - 6 * scale} y1={sy} x2={sx + 6 * scale} y2={sy} />
          <line x1={sx} y1={sy - 6 * scale} x2={sx} y2={sy + 6 * scale} />
        </g>
      ) : emergency ? (
        <g strokeWidth={6 * scale}>
          <line x1={sx - 7 * scale} y1={sy} x2={sx} y2={sy} stroke="#DC2626" />
          <line x1={sx} y1={sy} x2={sx + 7 * scale} y2={sy} stroke="#2563EB" />
        </g>
      ) : (
        type !== 'motorcycle' && (
          <polygon
            points={rectPoints(p, at.x - w * 0.55, at.y - h * 0.55, at.x + w * 0.55, at.y + h * 0.55, high + 4)}
            fill="#22344F"
          />
        )
      )}
    </g>
  );
}

const VehicleShape = memo(VehicleShapeBase);

function SignalPole({ p, x, y, phase, scale }: { p: Project; x: number; y: number; phase: SignalPhase; scale: number }) {
  const [bx, by] = p(x + 46, y + 46, 0);
  const [tx, ty] = p(x + 46, y + 46, 46);
  const r = Math.max(3.5, 5.5 * scale);
  return (
    <g aria-hidden="true">
      <line x1={bx} y1={by} x2={tx} y2={ty} stroke="#2B3646" strokeWidth={3} />
      <rect x={tx - r * 1.5} y={ty - r * 7} width={r * 3} height={r * 7.6} rx={r * 1.5} fill="#1B2433" />
      {(['RED', 'YELLOW', 'GREEN'] as SignalPhase[]).map((lamp, i) => (
        <circle
          key={lamp}
          cx={tx}
          cy={ty - r * (5.6 - i * 2.3)}
          r={r}
          style={{ fill: lamp === phase ? `rgb(var(--${PHASE_VAR[lamp]}))` : '#4A5261' }}
        />
      ))}
      <circle
        cx={tx}
        cy={ty - r * (5.6 - ['RED', 'YELLOW', 'GREEN'].indexOf(phase) * 2.3)}
        r={r * 2.2}
        style={{ fill: `rgb(var(--${PHASE_VAR[phase]}) / 0.3)` }}
      />
    </g>
  );
}

const densityWord = (density: number) => (density < 20 ? 'Free' : density < 40 ? 'Busy' : 'Very busy');

const KEY_ITEMS = ['car', 'motorcycle', 'bus', 'emergency'];

export function MapKey({ className }: { className?: string }) {
  return (
    <ul aria-label="Map key" className={clsx('flex flex-wrap gap-x-gutter-md gap-y-gutter-xs text-label-sm', className)}>
      {KEY_ITEMS.map((type) => (
        <li key={type} className="flex items-center gap-gutter-xs capitalize">
          <span
            className="h-3 w-4 rounded-sm border"
            style={{ background: bodyFill(type), borderColor: type === 'emergency' ? 'rgb(var(--accent))' : 'rgb(var(--mut))' }}
          />
          {type}
        </li>
      ))}
      <li className="text-on-surface-variant">Road: free below 20 per km, busy 20 to 40, very busy above 40</li>
    </ul>
  );
}

interface LiveMapProps {
  mode: MapMode;
  insets?: Insets;
  className?: string;
}

export default function LiveMap({ mode, insets = NO_INSETS, className }: LiveMapProps) {
  const { intersections, vehicles, signals, emergency } = useTraffic();
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [selected, setSelected] = useState<string | null>(null);
  const positions = useSmoothPositions(vehicles);
  const closeButton = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!selected) return undefined;
    closeButton.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setSelected(null);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      opener.current?.focus();
    };
  }, [selected]);

  useEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    const measure = () => setSize({ width: el.clientWidth, height: el.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const active = emergency?.active_vehicles?.[0];
  const activePos = active ? positions.get(active.vehicle_id) : undefined;
  const follow = mode === 'follow' && activePos ? placeOnRoad(activePos.x, activePos.y) : null;
  const fx = follow ? Math.round(follow.x / 4) * 4 : 0;
  const fy = follow ? Math.round(follow.y / 4) * 4 : 0;

  const view: View = useMemo(() => {
    const { width, height } = size;
    const freeW = Math.max(200, width - insets.left - insets.right);
    const freeH = Math.max(200, height - insets.top - insets.bottom);
    const fit = Math.min(freeW / 580, freeH / 540);
    return {
      width,
      height,
      scale: fit * (follow ? 1.7 : 1),
      cx: insets.left + freeW / 2,
      cy: insets.top + freeH / 2,
      tilt: mode === '2d' ? 0 : 38,
      tx: fx,
      ty: fy,
    };
  }, [size, insets.left, insets.right, insets.top, insets.bottom, mode, follow !== null, fx, fy]);

  const p = useMemo(() => projector(view), [view]);
  const compact = size.width < 640;
  const signalFor = (id: string) => signals?.signals.find((s) => s.junction_id === id);
  const chosen = intersections.find((i) => i.id === selected);

  // Ambulance route to the junction it is driving into.
  const targetId = active ? junctionFor(active.junction_id ?? active.lane_id) : undefined;
  const corridor = (() => {
    if (!activePos || !targetId) return null;
    const from = placeOnRoad(activePos.x, activePos.y);
    const [jx, jy] = JUNCTION_XY[targetId];
    const a = p(from.x, from.y, 1);
    const b = p(from.vertical ? from.x : jx, from.vertical ? jy : from.y, 1);
    return { x1: a[0], y1: a[1], x2: b[0], y2: b[1] };
  })();

  const drawn = vehicles
    .map((v) => ({ v, pos: positions.get(v.vehicle_id) }))
    .filter((d): d is { v: VehicleData; pos: { x: number; y: number } } => Boolean(d.pos))
    .sort((a, b) => b.pos.y - a.pos.y);

  return (
    <div ref={box} className={clsx('relative h-full w-full overflow-hidden', className)}>
      {size.width > 0 && (
        <>
          <svg
            width={size.width}
            height={size.height}
            className="absolute inset-0"
            role="img"
            aria-label={`Live map of 4 junctions with ${vehicles.length} vehicles`}
          >
            <Scene view={view} />
            {corridor && (
              <g style={{ stroke: 'rgb(var(--accent))' }} strokeLinecap="round">
                <line {...corridor} strokeWidth={20 * view.scale} opacity={0.3} />
                <line {...corridor} strokeWidth={7 * view.scale} />
              </g>
            )}
            {drawn.map(({ v, pos }) => (
              <VehicleShape key={v.vehicle_id} p={p} v={v} x={pos.x} y={pos.y} scale={view.scale} />
            ))}
            {intersections.map((j) =>
              JUNCTION_XY[j.id] ? (
                <SignalPole key={j.id} p={p} x={JUNCTION_XY[j.id][0]} y={JUNCTION_XY[j.id][1]} phase={j.signal} scale={view.scale} />
              ) : null,
            )}
          </svg>

          {intersections.map((j) => {
            const xy = JUNCTION_XY[j.id];
            if (!xy) return null;
            const leftSide = xy[0] < 0;
            const topSide = xy[1] > 0;
            const [left, top] = p(xy[0] + (leftSide ? 46 : -46), xy[1] + (topSide ? -46 : 46), 0);
            const sig = signalFor(j.id);
            return (
              <button
                key={j.id}
                type="button"
                onClick={(e) => {
                  opener.current = e.currentTarget;
                  setSelected(j.id === selected ? null : j.id);
                }}
                aria-expanded={j.id === selected}
                aria-label={`${j.name}: ${PHASE_WORD[j.signal]} light, ${j.vehicle_count} vehicles`}
                className="glass !absolute min-h-[44px] whitespace-nowrap rounded-md px-gutter-md py-gutter-sm text-left text-label-sm"
                style={{ left, top, transform: `translate(${leftSide ? '0' : '-100%'}, ${topSide ? '0' : '-100%'})` }}
              >
                <span className="block font-bold">{compact ? j.id.slice(-1) : j.name}</span>
                <span className="flex items-center gap-gutter-sm">
                  <span className="h-3 w-3 rounded-full" style={{ background: `rgb(var(--${PHASE_VAR[j.signal]}))` }} />
                  {compact ? '' : PHASE_WORD[j.signal]} {sig ? `${Math.round(sig.duration_seconds)} s${compact ? '' : ' phase'}` : ''}
                </span>
                {!compact && <span className="block text-on-surface-variant">{densityWord(j.density)} road</span>}
                {j.congestion_status === 'CONGESTED' && <span className="block font-bold text-status-high-text">Congested</span>}
              </button>
            );
          })}

          {active && activePos && (() => {
            const at = placeOnRoad(activePos.x, activePos.y);
            const [left, top] = p(at.x, at.y + 30, 0);
            return (
              <span
                className="glass !absolute pointer-events-none whitespace-nowrap rounded-md px-gutter-sm py-gutter-xs text-label-sm font-bold text-primary"
                style={{ left, top, transform: 'translate(-50%, -100%)' }}
              >
                {active.vehicle_type === 'UNKNOWN' ? 'Emergency' : active.vehicle_type.charAt(0) + active.vehicle_type.slice(1).toLowerCase()}
              </span>
            );
          })()}
        </>
      )}

      {chosen && (
        <div role="dialog" aria-label={junctionName(chosen.id)} className="glass !absolute left-1/2 top-1/2 z-20 w-64 -translate-x-1/2 -translate-y-1/2 rounded-lg p-gutter-md">
          <div className="flex items-center justify-between gap-gutter-sm">
            <strong>{chosen.name}</strong>
            <button ref={closeButton} type="button" onClick={() => setSelected(null)} aria-label="Close" className="inline-flex h-11 w-11 items-center justify-center rounded-full">
              <X size={20} />
            </button>
          </div>
          <dl className="grid grid-cols-2 gap-y-gutter-xs text-label-sm">
            <dt>Light</dt><dd className="text-right font-bold">{PHASE_WORD[chosen.signal]}</dd>
            <dt>Status</dt><dd className="text-right font-bold">{chosen.congestion_status === 'CONGESTED' ? 'Congested' : 'Clear'}</dd>
            <dt>Vehicles</dt><dd className="text-right font-bold">{chosen.vehicle_count}</dd>
            <dt>Density</dt><dd className="text-right font-bold">{chosen.density.toFixed(1)} per km</dd>
          </dl>
        </div>
      )}

      {intersections.length === 0 && (
        <p className="glass !absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-lg p-gutter-md">
          Waiting for junction data.
        </p>
      )}
    </div>
  );
}
