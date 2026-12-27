/** One look for every chart. Colours come from the theme. */
export const tooltipStyle = {
  contentStyle: {
    backgroundColor: 'rgb(var(--surface))',
    border: '1px solid rgb(var(--gold))',
    borderRadius: 'var(--r-control)',
    boxShadow: 'var(--panel-shadow)',
    color: 'rgb(var(--ink))',
    fontSize: '16px',
    padding: '8px 16px',
  },
  itemStyle: { color: 'rgb(var(--ink))', padding: 0 },
};

/** A thin line from the chosen point to the axis. */
export const cursorLine = { stroke: 'rgb(var(--gold))', strokeWidth: 1 };

export const axis = {
  stroke: 'rgb(var(--mut))',
  fontSize: 14,
  tickLine: false,
  axisLine: { stroke: 'rgb(var(--line))' },
};

export const gridLines = { stroke: 'rgb(var(--line))', vertical: false };

/** The point under the mouse, or chosen with the arrow keys. */
export function ActivePoint({ cx, cy, fill }: { cx?: number; cy?: number; fill?: string }) {
  if (cx === undefined || cy === undefined) return null;
  return (
    <g>
      <circle className="chart-halo" cx={cx} cy={cy} r={12} />
      <circle cx={cx} cy={cy} r={5} fill={fill} stroke="rgb(var(--surface))" strokeWidth={1} />
    </g>
  );
}
