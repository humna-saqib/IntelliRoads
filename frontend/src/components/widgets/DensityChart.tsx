import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, ReferenceLine, Cell,
} from 'recharts';
import { useTraffic } from '../../context/TrafficContext';
import type { LaneDensity } from '../../types/traffic';
import Card from '../ui/Card';
import { Activity } from 'lucide-react';

interface TooltipPayload {
  payload?: LaneDensity & { fill: string };
}

function CustomTooltip({ active, payload }: { active?: boolean; payload?: TooltipPayload[] }) {
  if (!active || !payload?.length || !payload[0].payload) return null;
  const d = payload[0].payload as unknown as LaneDensity & { fill: string };

  const levelColor =
    d.level === 'HIGH'   ? 'text-status-high-text'   :
    d.level === 'MEDIUM' ? 'text-status-medium-text' :
    'text-status-low-text';

  return (
    <div className="glass rounded-md p-3 border border-on-surface/15 text-label-sm min-w-[150px]">
      <p className="font-semibold text-on-surface mb-1.5">{d.lane_id}</p>
      <div className="space-y-1">
        <div className="flex justify-between gap-4">
          <span className="text-on-surface-variant">Density</span>
          <span className="text-on-surface font-mono tabular-nums">{d.density?.toFixed(2)} veh/km</span>
        </div>
        <div className="flex justify-between gap-4">
          <span className="text-on-surface-variant">Vehicles</span>
          <span className="text-on-surface font-mono tabular-nums">{d.vehicle_count}</span>
        </div>
        <div className="flex justify-between gap-4">
          <span className="text-on-surface-variant">Level</span>
          <span className={`font-semibold ${levelColor}`}>{d.level}</span>
        </div>
      </div>
    </div>
  );
}

export default function DensityChart() {
  const { density } = useTraffic();
  const data = density?.lanes ?? [];

  return (
    <Card
      title="Lane Traffic Density"
      subtitle="Vehicles per kilometre by lane"
      icon={<Activity size={18} />}
      gradient
    >
      <div className="h-56">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 40, left: -10, bottom: 0 }}>
            <defs>
              <linearGradient id="barGreenGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="rgb(var(--accent))" stopOpacity={0.95} />
                <stop offset="100%" stopColor="rgb(var(--accent))" stopOpacity={0.8} />
              </linearGradient>
              <linearGradient id="barAmberGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="rgb(var(--medium))" stopOpacity={0.95} />
                <stop offset="100%" stopColor="rgb(var(--medium))" stopOpacity={0.8} />
              </linearGradient>
              <linearGradient id="barRedGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="rgb(var(--high))" stopOpacity={0.95} />
                <stop offset="100%" stopColor="rgb(var(--high))" stopOpacity={0.8} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="rgb(var(--line) / 0.6)" vertical={false} />
            <XAxis
              dataKey="lane_id"
              tick={{ fill: 'rgb(var(--mut))', fontSize: 14 }}
              axisLine={{ stroke: 'rgb(var(--line))' }}
              tickLine={false}
            />
            <YAxis
              tick={{ fill: 'rgb(var(--mut))', fontSize: 14 }}
              axisLine={{ stroke: 'rgb(var(--line))' }}
              tickLine={false}
              label={{ value: 'veh/km', angle: -90, position: 'insideLeft', fill: 'rgb(var(--mut))', fontSize: 14 }}
            />
            <Tooltip content={<CustomTooltip />} cursor={{ fill: 'rgb(var(--line) / 0.3)' }} />
            <ReferenceLine y={20} stroke="rgb(var(--medium))" strokeDasharray="4 4" strokeOpacity={0.7}
              label={{ value: 'MED', position: 'right', fill: 'rgb(var(--medium-text))', fontSize: 14 }} />
            <ReferenceLine y={40} stroke="rgb(var(--high))" strokeDasharray="4 4" strokeOpacity={0.7}
              label={{ value: 'HIGH', position: 'right', fill: 'rgb(var(--high-text))', fontSize: 14 }} />
            <Bar dataKey="density" radius={[6, 6, 0, 0]} isAnimationActive animationDuration={800}>
              {data.map((entry, idx) => (
                <Cell
                  key={`cell-${idx}`}
                  fill={
                    entry.density > 40
                      ? 'url(#barRedGrad)'
                      : entry.density > 20
                      ? 'url(#barAmberGrad)'
                      : 'url(#barGreenGrad)'
                  }
                />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center justify-center gap-gutter-md mt-3 font-body text-label-sm text-on-surface-variant">
        <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-status-low" />LOW (&lt;20)</span>
        <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-status-medium" />MEDIUM (20–40)</span>
        <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-status-high" />HIGH (&gt;40)</span>
      </div>
    </Card>
  );
}
