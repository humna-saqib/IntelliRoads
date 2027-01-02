import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import clsx from 'clsx';
import { useTraffic } from '../../context/TrafficContext';
import { usePlayback, type Playback, type Shot } from '../../hooks/usePlayback';
import { junctionFor, junctionName } from '../../utils/junctions';
import { lightPhase, lightWords } from '../../utils/lights';
import type { EmergencyResponse, IntersectionData, JunctionLights, SignalPhase, SignalResponse, VehicleData } from '../../types/traffic';
import Scene from './Scene';
import ZoomControls, { ZOOM_CONTROLS } from './ZoomControls';
import { MAX_ZOOM, MIN_ZOOM, useMapZoom } from './useMapZoom';
import { JUNCTION_XY, ROAD_HALF, STOP, placeMatrix, projector, type Project, type View } from './geometry';
import { layout, type Pose } from './layout';
import { Under, VehicleDefs, artFor, drawnLength, pictureBox, useVehiclePictures, type Art, type Kind } from './vehicles';

export type MapMode = '3d' | '2d' | 'follow';

export interface Insets { top: number; right: number; bottom: number; left: number }

const PHASE_VAR: Record<SignalPhase, string> = { GREEN: 'low', YELLOW: 'medium', RED: 'high' };
const LAMPS: SignalPhase[] = ['RED', 'YELLOW', 'GREEN'];
// Each light stands on the pavement beside its stop line, on the driver's right: metres from the
// junction centre, and which end of the light is there, so that it never reaches over a road.
const POLES: [side: keyof JunctionLights, x: number, y: number, ax: number, ay: number][] = [
  ['north', -ROAD_HALF - 1, ROAD_HALF + 2, 1, 1],
  ['east', STOP + 1, ROAD_HALF + 1, 0.5, 1],
  ['south', ROAD_HALF + 1, -ROAD_HALF - 2, 0, 0],
  ['west', -STOP - 1, -ROAD_HALF - 1, 0.5, 0],
];
export const ZOOM_HINT = `Hold ${/Mac|iP(hone|ad)/.test(navigator.platform) ? 'Command' : 'Ctrl'} and scroll to zoom`;
const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
const KIND_WORD: Record<string, string> = { AMBULANCE: 'Ambulance', POLICE: 'Police', FIRETRUCK: 'Fire truck' };

/** Everything the map draws from one server update, so lights and labels match the cars. */
interface MapShot extends Shot {
  vehicles: VehicleData[];
  arts: Map<string, Art>;
  signals: SignalResponse | null;
  intersections: IntersectionData[];
  emergency: EmergencyResponse | null;
}

function arrange(vehicles: VehicleData[], compact: boolean): Pick<MapShot, 'arts' | 'poses'> {
  const arts = new Map(vehicles.map((v) => [v.vehicle_id, artFor(v.vehicle_id, String(v.vehicle_type), v.sumo_type_id, compact)]));
  const poses = layout(vehicles.map((v) => ({
    id: v.vehicle_id,
    lane: v.lane_id,
    x: v.position_x ?? 0,
    y: v.position_y ?? 0,
    length: drawnLength(arts.get(v.vehicle_id) as Art),
  })));
  return { arts, poses };
}

// x, y is the front of the vehicle; the drawing is centred on its middle.
function place(p: Project, art: Art, { x, y, hx, hy, k }: Pose, z = 0) {
  const half = (drawnLength(art) * k) / 2;
  return placeMatrix(p, x - hx * half, y - hy * half, hx, hy, art.scale * k, z);
}

/** The two drawings of a vehicle, and what they were last placed for. */
interface Drawing { under?: SVGElement | null; body?: SVGElement | null; pose?: Pose; p?: Project }
type Keep = (id: string, part: 'under' | 'body', el: SVGElement | null) => void;

// These have no place of their own: the playback moves them. They render only when their look changes.
// Shadows and headlight beams are one layer below every body, so no beam covers a vehicle.
const VehicleUnder = memo(function VehicleUnder({ id, kind, keep }: { id: string; kind: Kind; keep: Keep }) {
  return (
    <g ref={useCallback((el: SVGGElement | null) => keep(id, 'under', el), [id, keep])}>
      <Under kind={kind} />
    </g>
  );
});

const Vehicle = memo(function Vehicle({ id, kind, href, speed, keep }: { id: string; kind: Kind; href?: string; speed: string; keep: Keep }) {
  return (
    <g>
      <title>{`${id}, ${kind === 'moto' ? 'motorcycle' : kind === 'fire' ? 'fire truck' : kind}, ${speed} km/h`}</title>
      <image ref={useCallback((el: SVGImageElement | null) => keep(id, 'body', el), [id, keep])} href={href} {...pictureBox(kind)} />
    </g>
  );
});

/** One light, hung like the labels. The lamp's place says the same as its colour: red top, green bottom. */
const SignalPole = memo(function SignalPole({ x, y, ax, ay, r, phase }: { x: number; y: number; ax: number; ay: number; r: number; phase?: SignalPhase }) {
  const { left, top } = boxAt(x, y, r * 3.4, r * 8, ax, ay);
  const lampAt = (lamp: SignalPhase) => ({ cx: left + r * 1.7, cy: top + r * (1.7 + LAMPS.indexOf(lamp) * 2.3) });
  return (
    <g>
      <rect x={left} y={top} width={r * 3.4} height={r * 8} rx={r * 1.7} fill="#232a33" stroke="#fff" strokeWidth={1} />
      {LAMPS.map((lamp) => (
        <circle key={lamp} {...lampAt(lamp)} r={r} style={{ fill: lamp === phase ? `rgb(var(--${PHASE_VAR[lamp]}))` : '#4d5663' }} />
      ))}
      {phase && <circle {...lampAt(phase)} r={r * 2.1} style={{ fill: `rgb(var(--${PHASE_VAR[phase]}) / 0.3)` }} />}
    </g>
  );
});

// text, x, y, along x of the road (or none), colour
const PLACE_NAMES: [string, number, number, [number, number] | null, string][] = [
  ['Northfield Avenue', -70, 219, [1, 0], 'label'],
  ['Northfield Avenue', 330, 219, [1, 0], 'label'],
  ['Southfield Avenue', 70, -219, [1, 0], 'label'],
  ['Southfield Avenue', -330, -219, [1, 0], 'label'],
  ['Westgate Road', -219, 55, [0, 1], 'label'],
  ['Westgate Road', -219, -320, [0, 1], 'label'],
  ['Eastgate Road', 219, 40, [0, 1], 'label'],
  ['Eastgate Road', 219, 320, [0, 1], 'label'],
  ['Mill Pond', -104, 68, null, 'label-water'],
  ['Central Gardens', -112, -52, null, 'label-park'],
  ['Exchange Plaza', 103, 72, null, 'label-plaza'],
];

export interface Box { left: number; top: number; right: number; bottom: number }
export const touches = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const inside = (a: Box, b: Box) => a.left >= b.left && a.top >= b.top && a.right <= b.right && a.bottom <= b.bottom;
/** The box of a width by height label hung from (x, y); ax and ay are 0 (starts there) to 1 (ends there). */
export const boxAt = (x: number, y: number, width: number, height: number, ax: number, ay: number): Box => ({
  left: x - width * ax, top: y - height * ay, right: x + width * (1 - ax), bottom: y + height * (1 - ay),
});

// Places to try along the road, nearest first.
const SHIFTS = [0, -30, 30, -60, 60, -90, 90, -120, 120];

/**
 * Street and place names. A street name that would leave the free area or sit under a label moves
 * along its road, or is left out if there is no room.
 */
export function PlaceNames({ p, scale, free, covered }: { p: Project; scale: number; free: Box; covered: Box[] }) {
  const size = Math.max(9, Math.min(14, 7 * scale));
  return (
    <g aria-hidden="true">
      {PLACE_NAMES.map(([text, x, y, along, tone]) => {
        const at = (nx: number, ny: number) => {
          const [sx, sy] = p(nx, ny);
          let angle = 0;
          if (along) {
            const [ax, ay] = p(nx + along[0] * 10, ny + along[1] * 10);
            angle = (Math.atan2(ay - sy, ax - sx) * 180) / Math.PI;
            // Keep it readable: westgate reads upward, eastgate downward.
            if (along[1] && x > 0) angle += 180;
          }
          const c = Math.abs(Math.cos((angle * Math.PI) / 180));
          const s = Math.abs(Math.sin((angle * Math.PI) / 180));
          const long = text.length * size * 0.55;
          return { sx, sy, angle, box: boxAt(sx, sy, c * long + s * size, s * long + c * size, 0.5, 0.5) };
        };
        const clear = ({ box }: { box: Box }) => inside(box, free) && !covered.some((b) => touches(box, b));
        // A road name up the screen edge may also sit on the other side of its road.
        const sides = along?.[1] ? [x, x - Math.sign(x) * 38] : [x];
        const spots = (along ? SHIFTS : [0]).flatMap((shift) => {
          const [dx, dy] = along ? [along[0] * shift, along[1] * shift] : [0, 0];
          // Never across a junction.
          if (shift && Math.abs(Math.abs(along?.[0] ? x + dx : y + dy) - 200) < 45) return [];
          return sides.map((side) => at(side + dx, y + dy));
        });
        const spot = spots.find(clear);
        if (!spot) return null;
        return (
          <text
            key={`${text}${x}${y}`}
            transform={`translate(${spot.sx} ${spot.sy}) rotate(${spot.angle})`}
            textAnchor="middle"
            dominantBaseline="central"
            fontSize={size}
            fontWeight={600}
            strokeWidth={3.2}
            strokeLinejoin="round"
            paintOrder="stroke"
            style={{ fill: `rgb(var(--map-${tone}))`, stroke: 'rgb(var(--map-halo))' }}
          >
            {text}
          </text>
        );
      })}
    </g>
  );
}

/** North arrow and scale bar, shown on the flat map. */
function MapFurniture({ scale, arrow, bar }: { scale: number; arrow: Box; bar: Box }) {
  const metres = [200, 100, 50, 20, 10, 5, 2].find((m) => m * scale <= 70) ?? 2;
  return (
    <>
      <div
        role="img"
        aria-label="North is up"
        className="pointer-events-none !absolute flex h-11 w-11 flex-col items-center justify-center rounded-full bg-surface shadow-md"
        style={{ left: arrow.left, top: arrow.top }}
      >
        <svg width="12" height="17" viewBox="0 0 12 17" aria-hidden="true">
          <path d="M6 0l6 17-6-4-6 4z" fill="#d0392b" />
        </svg>
        <span className="text-[11px] font-bold leading-none">N</span>
      </div>
      <div
        className="pointer-events-none absolute rounded-md bg-surface px-2 py-1 text-[11px] font-semibold shadow-md"
        style={{ left: bar.left, top: bar.bottom, transform: 'translateY(-100%)' }}
      >
        {metres} m
        <div className="h-1.5 border-2 border-t-0 border-on-surface" style={{ width: metres * scale }} />
      </div>
    </>
  );
}

const dotColour = (lights: IntersectionData['lights']) => {
  const phase = lightPhase(lights);
  return phase ? `rgb(var(--${PHASE_VAR[phase]}))` : '#8a929c';
};

const densityWord = (density: number) => (density < 20 ? 'Free' : density < 40 ? 'Busy' : 'Very busy');

const KEY_ITEMS: [string, string, number][] = [
  ['car', 'car5', 5.4], ['motorcycle', 'moto', 3], ['bus', 'bus0', 12.6], ['emergency', 'ambulance', 6.6],
];

export function MapKey({ className, children }: { className?: string; children?: ReactNode }) {
  const uid = `key${useId().replace(/:/g, '')}`;
  return (
    <ul aria-label="Map key" className={clsx('flex flex-wrap items-center gap-x-gutter-md gap-y-gutter-xs text-label-sm', className)}>
      {KEY_ITEMS.map(([type, name, long]) => (
        <li key={type} className="flex items-center gap-gutter-xs capitalize">
          <svg width={long * 5} height="16" viewBox={`${-long / 2} -1.6 ${long} 3.2`} aria-hidden="true">
            <VehicleDefs uid={`${uid}${name}`} names={[name]} />
            <use href={`#${uid}${name}-${name}`} />
          </svg>
          {type}
        </li>
      ))}
      {children ?? <li className="text-on-surface-variant">Road: free below 20 per km, busy 20 to 40, very busy above 40</li>}
    </ul>
  );
}

interface LiveMapProps {
  mode: MapMode;
  insets?: Insets;
  /** A small panel over the top right corner. The map runs under it, labels do not. */
  corner?: { width: number; height: number };
  /** A small panel in the middle of the bottom edge, its height measured from that edge. */
  foot?: { width: number; height: number };
  className?: string;
}

export default function LiveMap({ mode, insets = NO_INSETS, corner, foot, className }: LiveMapProps) {
  const live = useTraffic();
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [selected, setSelected] = useState<string | null>(null);
  const uid = `map${useId().replace(/:/g, '')}`;
  const compact = size.width > 0 && size.width < 640;
  const latest = useMemo((): MapShot | null => {
    const { vehicles, signals, intersections, emergency } = live;
    if (!vehicles.length && !intersections.length) return null;
    const time = vehicles[0]?.timestamp ?? signals?.timestamp ?? Date.now() / 1000;
    const lit = intersections.map((j) => Object.values(j.lights ?? {}).join()).join();
    return { time, lit, vehicles, signals, intersections, emergency, ...arrange(vehicles, compact) };
  }, [live.vehicles, live.signals, live.intersections, live.emergency, compact]);
  const paint = useRef<(play: Playback<MapShot>) => void>(() => undefined);
  const play = usePlayback(latest, useCallback((now: Playback<MapShot>) => paint.current(now), []));
  const { vehicles = [], emergency = null, arts = new Map<string, Art>() } = play.shown ?? {};
  // An update has the lights its cars had on the way to their places. So while the cars move to the
  // next update its lights are shown: a car leaves on green, and crosses on the light it really had.
  const intersections = (play.shown?.intersections ?? []).map((j) => {
    const moving = play.next?.intersections.find(({ id }) => id === j.id);
    return moving ? { ...j, lights: moving.lights } : j;
  });

  const drawings = useRef(new Map<string, Drawing>());
  const keep = useCallback<Keep>((id, part, el) => {
    const d = drawings.current.get(id) ?? {};
    d[part] = el;
    d.pose = d.p = undefined; // not placed yet
    if (d.under || d.body) drawings.current.set(id, d);
    else drawings.current.delete(id);
  }, []);
  const world = useRef<SVGGElement>(null);
  const ground = useRef<SVGSVGElement>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const routeGroup = useRef<SVGGElement>(null);
  const haloRing = useRef<SVGCircleElement>(null);
  const tagLabel = useRef<HTMLSpanElement>(null);

  // Vehicles are drawn larger on a phone, so what is waiting to be played is arranged again.
  useLayoutEffect(() => {
    play.shots.forEach((shot) => Object.assign(shot, arrange(shot.vehicles, compact)));
    paint.current(play);
  }, [play, compact]);

  const pictures = useVehiclePictures(uid, size.width > 0);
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
  const activePos = active ? play.pose(active.vehicle_id) : undefined;
  const follow = mode === 'follow' && activePos ? activePos : null;
  const fx = follow ? follow.x : 0;
  const fy = follow ? follow.y : 0;

  const freeW = Math.max(200, size.width - insets.left - insets.right);
  const freeH = Math.max(200, size.height - insets.top - insets.bottom);
  // Metres to fit. Room for the outer lights too, which stand up higher on the flat map.
  const fit = mode === '2d' ? Math.min(freeW / 500, freeH / 464) : Math.min(freeW / 484, freeH / 440);
  const zoom = useMapZoom(box, {
    cx: insets.left + freeW / 2,
    cy: insets.top + freeH / 2,
    width: freeW,
    height: freeH,
    unit: fit,
    following: follow !== null,
  });

  const view: View = useMemo(() => {
    const { width, height } = size;
    return {
      width,
      height,
      scale: fit * (follow ? 3.4 : 1) * zoom.k,
      // Zoom and drag only resize and slide the picture, so everything drawn with p stays in step.
      cx: insets.left + freeW / 2 + zoom.x,
      cy: insets.top + freeH / 2 + zoom.y,
      // Following is top down, like the flat map.
      tilt: mode === '2d' || follow ? 0 : 38,
      tx: fx,
      ty: fy,
    };
  }, [size, insets.left, insets.right, insets.top, insets.bottom, mode, follow !== null, fx, fy, zoom.k, zoom.x, zoom.y]);

  const p = useMemo(() => projector(view), [view]);
  // Top down, moving the camera only slides the picture, and so does dragging. So the scene is
  // drawn for the nearest 40 m or 100 px step and slid the rest of the way, not rebuilt each frame.
  const sx = Math.round(fx / 40) * 40;
  const sy = Math.round(fy / 40) * 40;
  const slideX = zoom.x - Math.round(zoom.x / 100) * 100;
  const slideY = zoom.y - Math.round(zoom.y / 100) * 100;
  const sceneCx = view.cx - slideX;
  const sceneCy = view.cy - slideY;
  const sceneView = useMemo(
    () => ({ ...view, cx: sceneCx, cy: sceneCy, tx: sx, ty: sy }),
    [view.width, view.height, view.scale, sceneCx, sceneCy, view.tilt, sx, sy],
  );
  const signalFor = (id: string) => play.shown?.signals?.signals.find((s) => s.junction_id === id);
  const chosen = intersections.find((i) => i.id === selected);

  // Priority route: along the ambulance lane to just past the junction it is driving into.
  const targetId = active ? junctionFor(active.junction_id ?? active.lane_id) : undefined;
  const activeArt = arts.get(active?.vehicle_id ?? '') ?? artFor('', 'emergency');
  const paintRoute = (group: SVGGElement, { x, y, hx, hy, k }: Pose) => {
    const [jx, jy] = JUNCTION_XY[targetId as string];
    const length = Math.max(0, (jx - x) * hx + (jy - y) * hy) + 24;
    const at = (along: number, side = 0) => p(x + hx * along + hy * side, y + hy * along - hx * side, 0.5).map((v) => v.toFixed(1)).join(' ');
    const line = `M${at(-drawnLength(activeArt) * k)}L${at(length)}`;
    let chevrons = '';
    for (let d = 10; d < length; d += 28) chevrons += `M${at(d - 1.5, -1.8)}L${at(d + 0.6)}L${at(d - 1.5, 1.8)}`;
    [line, line, chevrons].forEach((d, i) => group.children[i].setAttribute('d', d));
  };
  const haloAt = ({ x, y, hx, hy, k }: Pose) => {
    const half = (drawnLength(activeArt) * k) / 2;
    return p(x - hx * half, y - hy * half, 2);
  };

  // Far vehicles first.
  const drawn = vehicles
    .map((v) => ({ v, y: play.shown?.poses.get(v.vehicle_id)?.y ?? 0, art: arts.get(v.vehicle_id) as Art }))
    .sort((a, b) => b.y - a.y);

  // The part of the map no header or panel covers.
  const free: Box = { left: insets.left, top: insets.top, right: size.width - insets.right, bottom: size.height - insets.bottom };

  // Zoom buttons: halfway down the right of the free area, clear of the corner junctions.
  const zoomAt = {
    left: free.right - ZOOM_CONTROLS.width - 8,
    top: (free.top + free.bottom - ZOOM_CONTROLS.height) / 2,
  };
  const zoomBox = boxAt(zoomAt.left, zoomAt.top, ZOOM_CONTROLS.width, ZOOM_CONTROLS.height, 0, 0);

  const cornerBox: Box = { left: size.width - (corner?.width ?? 0), top: 0, right: size.width, bottom: corner?.height ?? 0 };
  const footBox = boxAt(size.width / 2, size.height, foot?.width ?? 0, foot?.height ?? 0, 0.5, 1);

  const radiusAt = (scale: number) => Math.max(2.6, 1.3 * scale);
  const lampR = radiusAt(view.scale);
  const lightsOn = (project: Project, r: number) => Object.entries(JUNCTION_XY).flatMap(([id, [jx, jy]]) =>
    POLES.map(([side, dx, dy, ax, ay]) => {
      const [x, y] = project(jx + dx, jy + dy);
      return { id, side, x, y, ax, ay, box: boxAt(x, y, r * 3.4, r * 8, ax, ay) };
    }));
  const poles = lightsOn(p, lampR);

  // North arrow and scale bar: the first place that hides no light, or beside the zoom buttons. It is
  // chosen for the map at normal size, so that they stay still while the user zooms.
  const home = mode === '2d'
    ? lightsOn(projector({ ...view, scale: fit, cx: insets.left + freeW / 2, cy: insets.top + freeH / 2 }), radiusAt(fit))
    : [];
  const firstClear = (spots: Box[]) => spots.find((b) => !home.some(({ box: light }) => touches(b, light))) ?? spots[spots.length - 1];
  const arrow = firstClear([
    boxAt(free.right - 8, Math.max(free.top, cornerBox.bottom) + 8, 44, 44, 1, 0),
    boxAt(free.left + 8, free.top + 8, 44, 44, 0, 0),
    boxAt(zoomBox.left - 20, zoomBox.bottom, 44, 44, 1, 1),
  ]);
  const bar = firstClear([
    boxAt(free.left + 8, free.bottom - 8, 86, 36, 0, 1),
    boxAt(zoomBox.left - 20, zoomBox.top, 86, 36, 1, 0),
  ]);
  const controls = [zoomBox, cornerBox, footBox, ...(mode === '2d' ? [arrow, bar] : [])];

  // One line pills at the outer side of each junction, or the nearest side with room.
  const placePills = (words: boolean) => {
    const pills: { j: (typeof intersections)[number]; name: string; note: string; at: Box }[] = [];
    let misfits = 0;
    intersections.forEach((j) => {
      const xy = JUNCTION_XY[j.id];
      if (!xy) return;
      const name = compact ? j.id.slice(-1) : j.name;
      const note = compact ? '' : j.congestion_status === 'CONGESTED' ? 'Congested' : words ? lightWords(j.lights) : '';
      const widthOf = (text: string) => (compact ? 44 : (name.length + text.length) * 7.7 + 56);
      const outX = Math.sign(xy[0]);
      const outY = Math.sign(xy[1]);
      const spot = (sx: number, sy: number, width: number) => {
        const [x, y] = p(xy[0] + sx * (STOP + 1), xy[1] + sy * 15, 0);
        // World north is up the screen. Clear of the light on this corner.
        return boxAt(x + sx * (lampR * 1.7 + 3), y, width, 44, sx < 0 ? 1 : 0, sy > 0 ? 1 : 0);
      };
      const triesFor = (text: string) => {
        const near = [[outX, outY], [outX, -outY], [-outX, outY], [-outX, -outY]].map(([sx, sy]) => spot(sx, sy, widthOf(text)));
        // On a narrow screen the zoom buttons can take an inner side: then a little further in.
        const further = compact ? near.slice(2).map((b) => ({ ...b, left: b.left - outX * 48, right: b.right - outX * 48 })) : [];
        return [...near, ...further];
      };
      const fits = (b: Box) => inside(b, free) && ![...controls, ...poles.map((pole) => pole.box), ...pills.map((pill) => pill.at)].some((c) => touches(b, c));
      // No side has room: slide along the screen until no panel covers it.
      const pushedIn = (b: Box) => {
        const dx = Math.max(0, free.left - b.left) || Math.min(0, free.right - b.right);
        return { ...b, left: b.left + dx, right: b.right + dx };
      };
      // Following, pills stay with their junctions and may leave the screen.
      const at = follow ? undefined : triesFor(note).find(fits);
      if (!at) misfits += 1;
      pills.push({ j, name, note, at: at ?? (follow ? triesFor(note)[0] : pushedIn(triesFor(note)[0])) });
    });
    return { pills, misfits };
  };
  // On a short screen the light words are left out before a name may overlap. A jam is always written.
  const worded = placePills(true);
  const plain = worded.misfits && !follow ? placePills(false) : worded;
  const { pills } = plain.misfits < worded.misfits ? plain : worded;

  // The ambulance label: outside the loop, moved past any light or pill there, or inside it if it has no room.
  const tagText = `${KIND_WORD[active?.vehicle_type ?? ''] ?? 'Emergency'} priority`;
  const blocks = [...poles.map((pole) => pole.box), ...pills.map((pill) => pill.at)];
  const tagAt = (pos: Pose, slide: [number, number]) => {
    const spotted = haloAt(pos);
    const halo = [spotted[0] + slide[0], spotted[1] + slide[1]];
    const text = tagText;
    const width = text.length * 7.4 + 16;
    // Kept whole when the ambulance is near the side of a narrow screen.
    const x =
      halo[0] < free.left - 30 || halo[0] > free.right + 30
        ? halo[0]
        : Math.max(free.left + width / 2 + 4, Math.min(free.right - width / 2 - 4, halo[0]));
    const [dx, dy] = slide; // the lights and pills slide with the map
    const spot = (up: boolean) => {
      let y = halo[1] + (up ? -13 : 13) * view.scale;
      const at = () => boxAt(x, y, width, 24, 0.5, up ? 1 : 0);
      for (let i = 0; i < 4; i += 1) {
        const onMap = boxAt(x - dx, y - dy, width, 24, 0.5, up ? 1 : 0);
        const hit = blocks.find((b) => touches(onMap, b));
        if (!hit) return { box: at(), moved: i > 0 };
        y = dy + (up ? hit.top - 3 : hit.bottom + 3);
      }
      return { box: at(), moved: true };
    };
    const fits = ({ box: b, moved }: ReturnType<typeof spot>) =>
      !touches(b, cornerBox) && (!moved || (b.top >= free.top && b.bottom <= free.bottom));
    const outer = spot(pos.y > 0);
    const inner = spot(pos.y <= 0);
    const { box: at } = !fits(outer) && fits(inner) ? inner : outer;
    // Beside the zoom buttons, not under them.
    return touches(at, zoomBox) ? { ...at, left: zoomBox.left - 4 - width, right: zoomBox.left - 4 } : at;
  };
  const covered = [...controls, ...blocks, ...(activePos ? [tagAt(activePos, [0, 0])] : [])];
  // The header and switch leave a little of their insets unused.
  const room: Box = {
    left: Math.max(0, free.left - 10),
    top: free.top - 10,
    right: Math.min(size.width, free.right + 10),
    bottom: free.bottom + 10,
  };

  // Between renders only this runs: it moves the vehicles, the route and, when following, the camera.
  paint.current = (now) => {
    drawings.current.forEach((d, id) => {
      const pose = now.pose(id);
      if (pose === d.pose && p === d.p) return;
      const art = now.shown?.arts.get(id); // not the rendered one: a resize arranges it again
      const turned = !d.p || !pose !== !d.pose; // on or off the map
      d.pose = pose;
      d.p = p;
      [d.under, d.body].forEach((el, i) => {
        if (pose && art) el?.setAttribute('transform', place(p, art, pose, i * 2));
        if (turned) el?.setAttribute('visibility', pose && art ? 'visible' : 'hidden');
      });
    });
    const pos = active ? now.pose(active.vehicle_id) : undefined;
    // Top down, so moving the camera only slides the picture.
    const slide: [number, number] = follow && pos ? [(fx - pos.x) * view.scale, (pos.y - fy) * view.scale] : [0, 0];
    world.current?.setAttribute('transform', `translate(${slide[0]} ${slide[1]})`);
    [ground.current, overlay.current].forEach((el) => {
      if (el) el.style.transform = follow ? `translate(${slide[0]}px, ${slide[1]}px)` : '';
    });
    [routeGroup.current, haloRing.current].forEach((el) => el?.setAttribute('visibility', pos ? 'visible' : 'hidden'));
    if (tagLabel.current) tagLabel.current.style.visibility = pos ? 'visible' : 'hidden';
    if (!pos) return;
    if (routeGroup.current) paintRoute(routeGroup.current, pos);
    if (haloRing.current) haloRing.current.setAttribute('transform', `translate(${haloAt(pos).join(' ')})`);
    if (tagLabel.current) {
      const at = tagAt(pos, slide);
      tagLabel.current.style.transform = `translate(${(at.left + at.right) / 2}px, ${at.top}px) translateX(-50%)`;
    }
  };

  return (
    // Clipped, not hidden: focusing a junction button that is off the map must not scroll it.
    <div
      ref={box}
      tabIndex={0}
      role="group"
      aria-label="Map. Plus and minus zoom, 0 resets, arrow keys move when zoomed in."
      {...zoom.handlers}
      className={clsx(
        'group relative h-full w-full select-none overflow-clip focus:outline-none',
        zoom.canDrag && (zoom.dragging ? 'cursor-grabbing' : 'cursor-grab'),
        className,
      )}
      // One finger scrolls the page until there is something to drag.
      style={{ touchAction: zoom.canDrag ? 'none' : 'pan-y', background: 'rgb(var(--map-ground))' }}
    >
      {size.width > 0 && (
        <>
          {/* The ground has its own layer, so moving vehicles do not make the browser draw it again. */}
          <svg
            ref={ground}
            width={size.width}
            height={size.height}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 overflow-visible will-change-transform"
          >
            <g transform={`translate(${(sx - fx) * view.scale + slideX} ${(fy - sy) * view.scale + slideY})`}>
              <Scene view={sceneView} />
            </g>
            <PlaceNames p={p} scale={view.scale} free={room} covered={covered} />
          </svg>
          <svg
            width={size.width}
            height={size.height}
            className="absolute inset-0 will-change-transform"
            role="img"
            aria-label={`Live map of 4 junctions with ${vehicles.length} vehicles`}
          >
            <VehicleDefs uid={uid} />
            <g ref={world}>
              {activePos && targetId && (
                <g ref={routeGroup} aria-hidden="true" fill="none" strokeLinecap="round">
                  <path stroke="#1668e3" strokeWidth={7.4 * view.scale} opacity={0.28} />
                  <path stroke="#1668e3" strokeWidth={4.6 * view.scale} opacity={0.85} />
                  <path stroke="#fff" strokeWidth={0.8 * view.scale} />
                </g>
              )}
              <g>
                {drawn.map(({ v, art }) => <VehicleUnder key={v.vehicle_id} id={v.vehicle_id} kind={art.kind} keep={keep} />)}
              </g>
              <g>
                {drawn.map(({ v, art }) => (
                  <Vehicle key={v.vehicle_id} id={v.vehicle_id} kind={art.kind} href={pictures[art.name]} speed={(v.speed * 3.6).toFixed(0)} keep={keep} />
                ))}
              </g>
              {activePos && (
                <circle ref={haloRing} r={11.5 * view.scale} fill="none" stroke="#1668e3" strokeWidth={2} strokeDasharray="5 4" />
              )}
              <g aria-hidden="true">
                {poles.map(({ id, side, x, y, ax, ay }) => {
                  const junction = intersections.find((j) => j.id === id);
                  return junction && <SignalPole key={id + side} x={x} y={y} ax={ax} ay={ay} r={lampR} phase={junction.lights?.[side]} />;
                })}
              </g>
            </g>
          </svg>

          <div ref={overlay} className="pointer-events-none absolute inset-0">
            {pills.map(({ j, name, note, at }) => (
              <button
                key={j.id}
                type="button"
                onClick={(e) => {
                  opener.current = e.currentTarget;
                  setSelected(j.id === selected ? null : j.id);
                }}
                aria-expanded={j.id === selected}
                aria-label={`${j.name}: ${lightWords(j.lights)}, ${j.vehicle_count} vehicles, ${densityWord(j.density)} road`}
                className="pointer-events-auto absolute flex h-11 items-center whitespace-nowrap rounded-[var(--r-control)]"
                // The side nearest the junction stays put, whatever the text measures.
                style={{
                  top: at.top,
                  left: (at.left + at.right) / 2 < p(...JUNCTION_XY[j.id])[0] ? at.right : at.left,
                  transform: (at.left + at.right) / 2 < p(...JUNCTION_XY[j.id])[0] ? 'translateX(-100%)' : undefined,
                }}
              >
                <span className="flex min-w-[44px] items-center justify-center gap-gutter-xs rounded-[var(--r-control)] bg-surface px-3 py-1 text-label-sm shadow-md">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: dotColour(j.lights) }} />
                  <span className="font-bold">{name}</span>
                  {note && (
                    <span className={j.congestion_status === 'CONGESTED' ? 'font-bold text-status-high-text' : 'text-on-surface-variant'}>{note}</span>
                  )}
                </span>
              </button>
            ))}
          </div>

          {mode === '2d' && <MapFurniture scale={view.scale} arrow={arrow} bar={bar} />}

          {activePos && (
            <span
              ref={tagLabel}
              className="pointer-events-none absolute left-0 top-0 whitespace-nowrap rounded-md px-gutter-sm py-gutter-xs text-label-sm font-bold text-white"
              style={{ background: '#1668e3' }}
            >
              {tagText}
            </span>
          )}

          <ZoomControls
            style={zoomAt}
            onIn={zoom.zoomIn}
            onOut={zoom.zoomOut}
            onReset={zoom.reset}
            canIn={zoom.k < MAX_ZOOM}
            canOut={zoom.k > MIN_ZOOM}
            canReset={zoom.k !== 1 || zoom.x !== 0 || zoom.y !== 0}
          />

          <p
            role="status"
            className="pointer-events-none absolute flex justify-center"
            style={{ left: free.left, width: free.right - free.left, top: free.top + 8 }}
          >
            {zoom.hint && <span className="rounded-[var(--r-control)] bg-surface px-3 py-2 text-label-sm font-bold shadow-md">{ZOOM_HINT}</span>}
          </p>

          <div
            aria-hidden="true"
            className="pointer-events-none absolute hidden rounded-lg border-2 border-primary group-focus-visible:block"
            style={{ left: free.left, top: free.top, width: free.right - free.left, height: free.bottom - free.top }}
          />
        </>
      )}

      {chosen && (
        <div data-map-ui role="dialog" aria-label={junctionName(chosen.id)} className="glass !absolute left-1/2 top-1/2 z-20 w-64 -translate-x-1/2 -translate-y-1/2 rounded-lg p-gutter-md">
          <div className="flex items-center justify-between gap-gutter-sm">
            <strong>{chosen.name}</strong>
            <button ref={closeButton} type="button" onClick={() => setSelected(null)} aria-label="Close" className="inline-flex h-11 w-11 items-center justify-center rounded-full">
              <X size={20} />
            </button>
          </div>
          <dl className="grid grid-cols-2 gap-y-gutter-xs text-label-sm">
            <dt>Lights</dt><dd className="text-right font-bold">{lightWords(chosen.lights)}</dd>
            {signalFor(chosen.id) && (
              <>
                <dt>Phase length</dt><dd className="text-right font-bold">{Math.round(signalFor(chosen.id)!.duration_seconds)} s</dd>
              </>
            )}
            <dt>Status</dt><dd className="text-right font-bold">{chosen.congestion_status === 'CONGESTED' ? 'Congested' : 'Clear'}</dd>
            <dt>Vehicles</dt><dd className="text-right font-bold">{chosen.vehicle_count}</dd>
            <dt>Density</dt><dd className="text-right font-bold">{chosen.density.toFixed(1)} per km</dd>
            <dt>Road</dt><dd className="text-right font-bold">{densityWord(chosen.density)}</dd>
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
