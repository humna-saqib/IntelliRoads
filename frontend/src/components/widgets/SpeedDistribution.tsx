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
                  <stop offset="5%" stopColor="#34D399" stopOpacity={0.45} />
                  <stop offset="95%" stopColor="#34D399" stopOpacity={0.0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(244, 244, 245, 0.1)" vertical={false} />
              <XAxis
                dataKey="timeLabel"
                stroke="#A1A1AA"
                fontSize={12}
                tickLine={false}
                axisLine={{ stroke: '#3F3F46' }}
              />
              <YAxis
                stroke="#A1A1AA"
                fontSize={12}
                tickLine={false}
                axisLine={{ stroke: '#3F3F46' }}
                domain={[0, 'auto']}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: 'rgba(28, 31, 35, 0.92)',
                  border: '1px solid rgba(244, 244, 245, 0.15)',
                  borderRadius: '12px',
                  color: '#F4F4F5',
                  fontSize: '12px',
                }}
                labelClassName="font-semibold"
              />
              <ReferenceLine
                y={2}
                stroke="#EF4444"
                strokeDasharray="3 3"
                label={{
                  value: 'Congestion Threshold (2 m/s)',
                  fill: '#F87171',
                  fontSize: 12,
                  position: 'top',
                }}
              />
              <Area
                type="monotone"
                dataKey="speed"
                name="Avg Speed (m/s)"
                stroke="#34D399"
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
