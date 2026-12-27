import { useEffect, useState } from 'react';
import { useTraffic } from '../../context/TrafficContext';
import { useDrawOnce } from '../../hooks/useDrawOnce';
import StateMessage from '../ui/StateMessage';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  ResponsiveContainer,
} from 'recharts';

interface SpeedHistoryPoint {
  simTime: number;
  timeLabel: string;
  speed: number;
}

export default function SpeedDistribution() {
  const { kpis, isLoading, connectionStatus } = useTraffic();
  const [history, setHistory] = useState<SpeedHistoryPoint[]>([]);
  const drawing = useDrawOnce(history.length > 1);

  useEffect(() => {
    if (!kpis) return;

    setHistory((prev) => {
      if (prev.length > 0 && prev[prev.length - 1].simTime === kpis.simulation_time) {
        return prev;
      }

      const label = `${Math.floor(kpis.simulation_time)} s`;
      const newPoint: SpeedHistoryPoint = {
        simTime: kpis.simulation_time,
        timeLabel: label,
        speed: kpis.average_speed,
      };

      const updated = [...prev, newPoint];
      if (updated.length > 30) {
        return updated.slice(updated.length - 30);
      }
      return updated;
    });
  }, [kpis]);

  return (
    <section aria-labelledby="speed-heading">
      <h2 id="speed-heading" className="text-headline-md">Speed over time</h2>
      <p className="text-label-sm text-on-surface-variant">
        Average speed of vehicles in m/s. The red line marks 2 m/s, below which a vehicle counts as waiting.
      </p>
      <div className="mt-gutter-md h-64 w-full">
        {history.length === 0 ? (
          isLoading ? (
            <StateMessage kind="loading">Loading speed data</StateMessage>
          ) : connectionStatus === 'error' ? (
            <StateMessage kind="error">Could not load speed data</StateMessage>
          ) : (
            <StateMessage kind="empty">No speed data yet</StateMessage>
          )
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={history} margin={{ top: 10, right: 10, left: -16, bottom: 0 }}>
              <defs>
                <linearGradient id="speedGlow" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="rgb(var(--accent))" stopOpacity={0.45} />
                  <stop offset="95%" stopColor="rgb(var(--accent))" stopOpacity={0.0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="rgb(var(--line) / 0.6)" vertical={false} />
              <XAxis
                dataKey="timeLabel"
                stroke="rgb(var(--mut))"
                fontSize={14}
                tickLine={false}
                axisLine={{ stroke: 'rgb(var(--line))' }}
              />
              <YAxis
                stroke="rgb(var(--mut))"
                fontSize={14}
                tickLine={false}
                axisLine={{ stroke: 'rgb(var(--line))' }}
                domain={[0, 'auto']}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: 'rgb(var(--surface) / 0.96)',
                  border: '1px solid rgb(var(--line))',
                  borderRadius: '12px',
                  color: 'rgb(var(--ink))',
                  fontSize: '14px',
                }}
                labelClassName="font-semibold"
              />
              <ReferenceLine
                y={2}
                stroke="rgb(var(--high))"
                strokeDasharray="3 3"
                ifOverflow="extendDomain"
              />
              <Area
                type="monotone"
                isAnimationActive={drawing}
                animationDuration={450}
                dataKey="speed"
                name="Average speed (m/s)"
                stroke="rgb(var(--accent))"
                strokeWidth={2}
                fillOpacity={1}
                fill="url(#speedGlow)"
              />
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>
    </section>
  );
}
