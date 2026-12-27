import { useTraffic } from '../../context/TrafficContext';
import type { DensityLevel } from '../../types/traffic';
import { laneName } from '../../utils/labels';
import Card from '../ui/Card';
import StateMessage from '../ui/StateMessage';

const LEVEL: Record<DensityLevel, { word: string; fill: string; text: string }> = {
  LOW: { word: 'Low', fill: 'bg-status-low', text: 'text-status-low-text' },
  MEDIUM: { word: 'Medium', fill: 'bg-status-medium', text: 'text-status-medium-text' },
  HIGH: { word: 'High', fill: 'bg-status-high', text: 'text-status-high-text' },
};

export default function DensityChart() {
  const { density, isLoading, connectionStatus } = useTraffic();
  const lanes = density?.lanes ?? [];
  // The scale always reaches past the high limit so both marks stay visible.
  const max = Math.max(50, ...lanes.map((l) => l.density));

  return (
    <Card title="Lane density" subtitle="Vehicles per kilometre on each lane">
      {lanes.length === 0 ? (
        isLoading ? (
          <StateMessage kind="loading">Loading density data</StateMessage>
        ) : connectionStatus === 'error' ? (
          <StateMessage kind="error">Could not load density data</StateMessage>
        ) : (
          <StateMessage kind="empty">No density data yet</StateMessage>
        )
      ) : (
        <ul tabIndex={0} aria-label="Density by lane" className="max-h-96 overflow-y-auto pr-gutter-sm">
          {lanes.map((l) => {
            const level = LEVEL[l.level];
            return (
              <li key={l.lane_id} className="border-b border-outline-variant py-gutter-sm last:border-b-0">
                <div className="flex justify-between gap-gutter-md">
                  <span className="min-w-0 font-semibold">{laneName(l.lane_id)}</span>
                  <span className="shrink-0 tabular-nums">{l.density.toFixed(2)} veh/km</span>
                </div>
                <div className="flex justify-between gap-gutter-md text-label-sm">
                  <span className="text-on-surface-variant">
                    {l.vehicle_count} {l.vehicle_count === 1 ? 'vehicle' : 'vehicles'}
                  </span>
                  <span className={level.text}>{level.word}</span>
                </div>
                <div aria-hidden="true" className="relative mt-gutter-xs h-2 overflow-hidden rounded-full bg-on-surface/10">
                  <div className={`bar-grow h-full rounded-full ${level.fill}`} style={{ width: `${(l.density / max) * 100}%` }} />
                  {[20, 40].map((mark) => (
                    <span key={mark} className="absolute inset-y-0 w-0.5 bg-on-surface/40" style={{ left: `${(mark / max) * 100}%` }} />
                  ))}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <p className="mt-gutter-md text-label-sm text-on-surface-variant">
        Marks show the starting limits of 20 and 40 vehicles per km. Each lane level follows the limits in Settings.
      </p>
    </Card>
  );
}
