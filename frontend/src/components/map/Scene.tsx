import { memo } from 'react';
import { EXTENT, PAVEMENT, ROADS, ROAD_HALF, STOP, projector, type Project, type View } from './geometry';
import {
  FOUNTAIN, PARK, PATHS, PITCH, PLAZA, PLAZA_LINES, POND, flatRoofs, parkTrees, roofUnits, streetTrees, tiledRoofs,
  type Pt, type Shape, type Tree,
} from './world';

const colour = (name: string) => `rgb(var(--map-${name}))`;
const fill = (name: string) => ({ fill: colour(name) });
const stroke = (name: string, width: number) => ({ fill: 'none', stroke: colour(name), strokeWidth: width });

const box = (x0: number, y0: number, x1: number, y1: number): Pt[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

// Everything with the same look goes into one path, so the node count stays small.
function pen(p: Project, view: View) {
  const xy = (q: Pt, z: number) => {
    const [x, y] = p(q[0], q[1], z);
    return `${x.toFixed(1)} ${y.toFixed(1)}`;
  };
  const seen = (q: Pt, z = 0) => {
    const [x, y] = p(q[0], q[1], z);
    const m = 120 * view.scale;
    return x > -m && x < view.width + m && y > -m && y < view.height + m;
  };
  const line = (pts: Pt[], z = 0) => `M${pts.map((q) => xy(q, z)).join('L')}`;
  const poly = (pts: Pt[], z = 0) => `${line(pts, z)}Z`;
  const shapes = (list: Shape[], lift = true, dx = 0, dy = 0) =>
    list
      .filter((s) => seen(s.pts[0]))
      .map((s) => poly(dx || dy ? s.pts.map(([x, y]): Pt => [x + dx, y + dy]) : s.pts, lift ? s.h : 0))
      .join('');
  const disc = (q: Pt, r: number, z = 0) => {
    if (!seen(q, z)) return '';
    const [x, y] = p(q[0], q[1], z);
    const [x1] = p(q[0] + r, q[1], z);
    const rx = (x1 - x).toFixed(1);
    const d = (2 * (x1 - x)).toFixed(1);
    return `M${(2 * x - x1).toFixed(1)} ${y.toFixed(1)}a${rx} ${rx} 0 1 0 ${d} 0a${rx} ${rx} 0 1 0 -${d} 0Z`;
  };
  return { line, poly, shapes, disc, seen };
}

function walls(p: Project, view: View, list: Shape[]) {
  // Only the faces toward the camera: the near side, and the sides facing the middle of the view.
  let near = '';
  let side = '';
  const { seen, poly } = pen(p, view);
  for (const { pts, h } of list) {
    if (!seen(pts[0])) continue;
    pts.forEach((a, i) => {
      const b = pts[(i + 1) % pts.length];
      const face = () => {
        const q = [p(a[0], a[1]), p(b[0], b[1]), p(b[0], b[1], h), p(a[0], a[1], h)];
        return `M${q.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}Z`;
      };
      // Footprints go anticlockwise, so the outward normal is (dy, -dx).
      const nx = b[1] - a[1];
      const ny = a[0] - b[0];
      if (ny < 0) near += face();
      else if (nx !== 0 && nx * (view.tx - a[0]) > 0) side += face();
    });
  }
  return { near, side, poly };
}

const roads = (half: number) => ROADS.flatMap((v) => [box(v - half, -EXTENT, v + half, EXTENT), box(-EXTENT, v - half, EXTENT, v + half)]);

const markings = (() => {
  const yellow: [Pt, Pt][] = [];
  const white: [Pt, Pt][] = [];
  const paint: Pt[][] = [];
  const spans = [[-EXTENT, -216.5], [-183.5, 183.5], [216.5, EXTENT]];
  for (const v of ROADS) {
    for (const [a, b] of spans) {
      for (const s of [-0.35, 0.35]) yellow.push([[a, v + s], [b, v + s]], [[v + s, a], [v + s, b]]);
      for (const s of [0.7 - ROAD_HALF, ROAD_HALF - 0.7]) white.push([[a, v + s], [b, v + s]], [[v + s, a], [v + s, b]]);
    }
  }
  const h = ROAD_HALF;
  for (const x of ROADS) {
    for (const y of ROADS) {
      for (let i = -h + 1; i < h - 1; i += 2.3) {
        paint.push(box(x + i, y + 10, x + i + 1.25, y + 14.6), box(x + i, y - 14.6, x + i + 1.25, y - 10));
        paint.push(box(x - 14.6, y + i, x - 10, y + i + 1.25), box(x + 10, y + i, x + 14.6, y + i + 1.25));
      }
      // Stop lines, on the right hand side of each approach.
      paint.push(
        box(x - h + 0.5, y + STOP, x - 0.3, y + STOP + 1.1), box(x + 0.3, y - STOP - 1.1, x + h - 0.5, y - STOP),
        box(x - STOP - 1.1, y - h + 0.5, x - STOP, y - 0.3), box(x + STOP, y + 0.3, x + STOP + 1.1, y + h - 0.5),
      );
    }
  }
  return { yellow, white, paint };
})();

/** Rounded kerb corners at every junction. */
const corners = ROADS.flatMap((x) =>
  ROADS.flatMap((y) =>
    [-1, 1].flatMap((sx) =>
      [-1, 1].map((sy) => {
        const e = ROAD_HALF - 0.1;
        const far = ROAD_HALF + 6;
        const curve = [0.25, 0.5, 0.75].map((t): Pt => {
          const u = 1 - t;
          return [
            x + sx * (u * u * far + 2 * u * t * ROAD_HALF + t * t * e),
            y + sy * (u * u * e + 2 * u * t * ROAD_HALF + t * t * far),
          ];
        });
        return [[x + sx * e, y + sy * e], [x + sx * far, y + sy * e], ...curve, [x + sx * e, y + sy * far]] as Pt[];
      }),
    ),
  ),
);

/** Park, roads, buildings and trees. Redrawn only when the view changes. */
function Scene({ view }: { view: View }) {
  const p = projector(view);
  const { line, poly, shapes, disc, seen } = pen(p, view);
  const s = view.scale;
  const polys = (list: Pt[][], z = 0) => list.map((q) => poly(q, z)).join('');
  const lines = (list: [Pt, Pt][]) => list.map((q) => line(q)).join('');

  const flat = flatRoofs.flat();
  const tiled = tiledRoofs.flat();
  const solids = [...flat, ...tiled.flatMap((t) => [t.near, t.far])];
  const face = walls(p, view, solids);

  const trees = (list: Tree[]) => {
    const near = list.filter((t) => seen([t.x, t.y]));
    return (
      <>
        <path d={near.map((t) => disc([t.x + t.r * 0.4, t.y - t.r * 0.5], t.r)).join('')} style={{ fill: 'rgb(var(--map-shadow) / 0.2)' }} />
        {[0, 1, 2, 3].map((tone) => (
          <path key={tone} d={near.filter((t) => t.tone === tone).map((t) => disc([t.x, t.y], t.r, 3)).join('')} style={fill(`tree-${tone}`)} />
        ))}
        <path d={near.map((t) => disc([t.x - t.r * 0.25, t.y + t.r * 0.28], t.r * 0.52, 3)).join('')} fill="#fff" opacity={0.13} />
      </>
    );
  };

  return (
    <g aria-hidden="true">
      <path d={poly(PARK)} style={fill('park')} />
      <path d={poly(PITCH)} style={{ fill: colour('pitch'), stroke: '#fff', strokeOpacity: 0.6, strokeWidth: 0.8 * s }} />
      <path d={line([[-43, -78], [-43, -38]]) + disc([-43, -58], 8)} style={{ fill: 'none', stroke: '#fff', strokeOpacity: 0.6, strokeWidth: 0.8 * s }} />
      <path d={PATHS.map((q) => line(q)).join('')} style={stroke('path', 4.5 * s)} strokeLinecap="round" strokeLinejoin="round" />
      <path d={poly(POND)} style={{ fill: colour('water'), stroke: colour('water-edge'), strokeWidth: 3.5 * s }} />

      <path d={poly(PLAZA)} style={fill('plaza')} />
      <path d={lines(PLAZA_LINES)} style={stroke('plaza-line', Math.max(0.6, 0.35 * s))} />
      <path d={disc(FOUNTAIN, 21)} style={{ fill: colour('path'), stroke: colour('plaza-line'), strokeWidth: 2 * s }} />
      <path d={disc(FOUNTAIN, 13)} style={fill('water')} />
      <path d={disc(FOUNTAIN, 4)} fill="#fff" opacity={0.6} />

      <path d={polys(roads(ROAD_HALF + PAVEMENT))} style={fill('pavement')} />
      {trees(streetTrees)}
      <path d={polys(roads(ROAD_HALF + 0.9))} style={fill('kerb')} />
      <path d={polys(roads(ROAD_HALF))} style={fill('road')} />
      <path d={polys(corners)} style={fill('road')} />
      <path d={lines(markings.yellow)} style={stroke('yellow', Math.max(0.7, 0.3 * s))} />
      <path d={lines(markings.white)} style={stroke('edge-line', Math.max(0.6, 0.3 * s))} />
      <path d={polys(markings.paint)} style={fill('paint')} />

      <path d={shapes(solids, false, 2.8, -3.4)} style={{ fill: 'rgb(var(--map-shadow) / 0.2)' }} />
      <path d={face.near} style={fill('wall')} />
      <path d={face.side} style={fill('wall-side')} />
      {flatRoofs.map((list, i) => (
        <path key={i} d={shapes(list)} style={{ fill: colour(`roof-${i}`), stroke: colour(`rim-${i}`), strokeWidth: 1.1 * s }} strokeLinejoin="round" />
      ))}
      {tiledRoofs.map((list, i) => (
        <g key={i}>
          <path d={shapes(list.map((t) => t.near))} style={fill(`tile-${i}`)} />
          <path d={shapes(list.map((t) => t.far))} style={fill(`tile-${i}b`)} />
        </g>
      ))}
      <path
        d={tiled.filter((t) => seen(t.far.pts[0])).map(({ far }) => line([[far.pts[0][0] + 2, far.pts[0][1]], [far.pts[1][0] - 2, far.pts[1][1]]], far.h)).join('')}
        style={{ stroke: '#fff', strokeOpacity: 0.45, strokeWidth: 0.6 * s }}
      />
      <path d={shapes(roofUnits)} style={{ fill: colour('unit'), stroke: colour('rim-1'), strokeWidth: 0.5 * s }} />
      <path d={roofUnits.map((u) => disc([u.pts[0][0] + 1.5, u.pts[0][1] + 1.6], 1, u.h)).join('')} style={fill('unit-fan')} />

      {trees(parkTrees)}
    </g>
  );
}

export default memo(Scene);
