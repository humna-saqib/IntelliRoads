import React, { useEffect, useState } from 'react';
import { useTraffic } from '../../context/TrafficContext';
import Card from '../ui/Card';
import { Activity } from 'lucide-react';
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
  const { kpis } = useTraffic();
  const [history, setHistory] = useState<SpeedHistoryPoint[]>([]);

  useEffect(() => {
    if (!kpis) return;

    setHistory((prev) => {
      if (prev.length > 0 && prev[prev.length - 1].simTime === kpis.simulation_time) {
        return prev;
      }

      const label = `${Math.floor(kpis.simulation_time)}s`;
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
    <Card
      title="Vehicle Speed Timeline"
      subtitle="Rolling average speed of active vehicles"
      icon={<Activity size={18} />}
    >
      <div className="h-[250px] w-full mt-2">
        {history.length === 0 ? (
          <div className="flex items-center justify-center h-full text-on-surface-variant text-body-md">
            Waiting for simulation data...
          </div>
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
                label={{
                  value: 'Congestion Threshold (2 m/s)',
                  fill: 'rgb(var(--high-text))',
                  fontSize: 14,
                  position: 'top',
                }}
              />
              <Area
                type="monotone"
                dataKey="speed"
                name="Avg Speed (m/s)"
                stroke="rgb(var(--accent))"
                strokeWidth={2}
                fillOpacity={1}
                fill="url(#speedGlow)"
              />
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>
    </Card>
  );
}
