import { memo } from 'react';
import {
  BLOCKS, EXTENT, ROADS, ROAD_HALF, TREES, projector, rectPoints, points, type View,
} from './geometry';

const fill = (name: string, opacity = 1) => ({ fill: `rgb(var(--${name}) / ${opacity})` });

/** Ground, roads, crossings, buildings and trees. Redrawn only when the view changes. */
function Scene({ view }: { view: View }) {
  const p = projector(view);
  const line = (x0: number, y0: number, x1: number, y1: number) => {
    const a = p(x0, y0);
    const b = p(x1, y1);
    return { x1: a[0], y1: a[1], x2: b[0], y2: b[1] };
  };
  const spans = [[-EXTENT, -245], [-155, 155], [245, EXTENT]];

  return (
    <g aria-hidden="true">
      <rect width={view.width} height={view.height} style={fill('map-ground')} />
      {ROADS.map((v) => (
        <g key={`edge${v}`} style={fill('map-edge')}>
          <polygon points={rectPoints(p, v - ROAD_HALF - 6, -EXTENT, v + ROAD_HALF + 6, EXTENT)} />
          <polygon points={rectPoints(p, -EXTENT, v - ROAD_HALF - 6, EXTENT, v + ROAD_HALF + 6)} />
        </g>
      ))}
      {ROADS.map((v) => (
        <g key={`road${v}`} style={fill('map-road')}>
          <polygon points={rectPoints(p, v - ROAD_HALF, -EXTENT, v + ROAD_HALF, EXTENT)} />
          <polygon points={rectPoints(p, -EXTENT, v - ROAD_HALF, EXTENT, v + ROAD_HALF)} />
        </g>
      ))}
      {ROADS.map((v) =>
        spans.map(([a, b]) => (
          <g key={`mark${v}${a}`} style={{ stroke: 'rgb(var(--map-mark))' }} strokeWidth={2} strokeDasharray="10 10">
            <line {...line(v, a, v, b)} />
            <line {...line(a, v, b, v)} />
          </g>
        )),
      )}
      <g style={fill('map-mark', 0.8)}>
        {ROADS.flatMap((x) =>
          ROADS.flatMap((y) =>
            [-24, -12, 0, 12, 24].flatMap((i) =>
              [-50, 50].map((o) => (
                <g key={`x${x}${y}${i}${o}`}>
                  <polygon points={rectPoints(p, x + i - 3, y + o - 9, x + i + 3, y + o + 9)} />
                  <polygon points={rectPoints(p, x + o - 9, y + i - 3, x + o + 9, y + i + 3)} />
                </g>
              )),
            ),
          ),
        )}
      </g>
      <polygon points={rectPoints(p, -152, -152, 152, 152)} style={fill('map-park')} />
      {BLOCKS.map(({ x0, y0, x1, y1, h }) => (
        <g key={`${x0}:${y0}`}>
          <polygon points={rectPoints(p, x0 + 10, y0 - 14, x1 + 18, y1 - 10)} style={fill('shadow', 0.1)} />
          <polygon points={points(p, [[x0, y0], [x1, y0], [x1, y0, h], [x0, y0, h]])} style={fill('map-side')} />
          {x0 > view.tx && (
            <polygon points={points(p, [[x0, y0], [x0, y1], [x0, y1, h], [x0, y0, h]])} style={fill('map-side-2')} />
          )}
          {x1 < view.tx && (
            <polygon points={points(p, [[x1, y0], [x1, y1], [x1, y1, h], [x1, y0, h]])} style={fill('map-side-2')} />
          )}
          <polygon points={rectPoints(p, x0, y0, x1, y1, h)} style={fill('map-block')} />
        </g>
      ))}
      {TREES.map(([x, y]) => {
        const [sx, sy] = p(x, y, 18);
        return <circle key={`${x}${y}`} cx={sx} cy={sy} r={9 * view.scale} style={fill('map-tree')} />;
      })}
    </g>
  );
}

export default memo(Scene);
