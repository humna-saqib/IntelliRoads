import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer } from 'recharts';
import { useTraffic } from '../../context/TrafficContext';
import { useDrawOnce } from '../../hooks/useDrawOnce';
import Card from '../ui/Card';
import StateMessage from '../ui/StateMessage';

const TYPES = [
  { key: 'car', label: 'Car', color: 'rgb(var(--accent))' },
  { key: 'motorcycle', label: 'Motorcycle', color: 'rgb(var(--low))' },
  { key: 'bus', label: 'Bus', color: 'rgb(var(--medium))' },
  { key: 'emergency', label: 'Emergency', color: 'rgb(var(--high))' },
] as const;

export default function VehicleClassChart() {
  const { classification, isLoading, connectionStatus } = useTraffic();

  const total = TYPES.reduce((s, t) => s + (classification?.[t.key] ?? 0), 0);
  const data = TYPES.map((t) => {
    const value = classification?.[t.key] ?? 0;
    return { ...t, value, pct: total > 0 ? (value / total) * 100 : 0 };
  });
  const drawing = useDrawOnce(total > 0);

  return (
    <Card title="Vehicle types" subtitle="Vehicles on the road by type">
      {total === 0 ? (
        isLoading ? (
          <StateMessage kind="loading">Loading vehicle types</StateMessage>
        ) : connectionStatus === 'error' ? (
          <StateMessage kind="error">Could not load vehicle types</StateMessage>
        ) : (
          <StateMessage kind="empty">No vehicles yet</StateMessage>
        )
      ) : (
        <>
          <div className="relative h-56">
            <p className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-headline-lg tabular-nums">{total}</span>
              <span className="text-label-sm text-on-surface-variant">vehicles</span>
            </p>
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={data.filter((d) => d.value > 0)}
                  cx="50%"
                  isAnimationActive={drawing}
                  animationDuration={450}
                  animationBegin={0}
                  cy="50%"
                  innerRadius={64}
                  outerRadius={88}
                  paddingAngle={2}
                  dataKey="value"
                  nameKey="label"
                >
                  {data.filter((d) => d.value > 0).map((d) => (
                    <Cell key={d.key} fill={d.color} stroke="rgb(var(--surface))" />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={{
                    backgroundColor: 'rgb(var(--surface) / 0.96)',
                    border: '1px solid rgb(var(--line))',
                    borderRadius: '16px',
                    fontSize: '14px',
                  }}
                  itemStyle={{ color: 'rgb(var(--ink))' }}
                  formatter={(value: number) => `${value} vehicles`}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>

          <ul className="mt-gutter-sm">
            {data.map((d) => (
              <li key={d.key} className="flex items-center gap-gutter-sm border-t border-outline-variant py-gutter-sm">
                <span aria-hidden="true" className="h-3 w-3 shrink-0 rounded-full" style={{ background: d.color }} />
                <span>{d.label}</span>
                <span className="ml-auto font-semibold tabular-nums">{d.value}</span>
                <span className="w-16 text-right text-label-sm tabular-nums text-on-surface-variant">{d.pct.toFixed(1)}%</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}
