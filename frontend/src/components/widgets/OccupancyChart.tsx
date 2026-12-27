import { useState } from 'react';
import { useTraffic } from '../../context/TrafficContext';
import type { DensityLevel } from '../../types/traffic';
import { JUNCTION_LANES, JUNCTION_NAMES } from '../../utils/junctions';
import { laneName } from '../../utils/labels';
import Card from '../ui/Card';
import StateMessage from '../ui/StateMessage';
import { field } from '../ui/buttons';

// Street names for each approach, shown under the lane name.
const APPROACH_LABELS: Record<string, string> = {
  lane_A_west_in: 'West Approach (Grand Ave)',
  lane_A_north_in: 'North Approach (5th St)',
  lane_AB_west: 'East Approach (5th St Corridor)',
  lane_AD_north: 'South Approach (Grand Ave Corridor)',

  lane_AB_east: 'West Approach (5th St Corridor)',
  lane_B_north_in: 'North Approach (5th St)',
  lane_B_east_in: 'East Approach (Broadway)',
  lane_BC_north: 'South Approach (Broadway Corridor)',

  lane_CD_east: 'West Approach (1st St Corridor)',
  lane_BC_south: 'North Approach (Broadway Corridor)',
  lane_C_east_in: 'East Approach (Broadway)',
  lane_C_south_in: 'South Approach (1st St)',

  lane_D_west_in: 'West Approach (Grand Ave)',
  lane_AD_south: 'North Approach (Grand Ave Corridor)',
  lane_CD_west: 'East Approach (1st St Corridor)',
  lane_D_south_in: 'South Approach (1st St)',
};

const LEVEL_WORDS: Record<DensityLevel, string> = { LOW: 'Low', MEDIUM: 'Medium', HIGH: 'High' };

function status(percent: number) {
  if (percent >= 60) return { bar: 'bg-status-high', text: 'text-status-high-text', label: 'Severe' };
  if (percent >= 30) return { bar: 'bg-status-medium', text: 'text-status-medium-text', label: 'Moderate' };
  return { bar: 'bg-status-low', text: 'text-status-low-text', label: 'Clear' };
}

export default function OccupancyChart() {
  const { occupancy, isLoading, connectionStatus } = useTraffic();
  const [selectedJunction, setSelectedJunction] = useState<string>('all');

  const rawLanes = occupancy?.lanes ?? [];

  const getAverageForLanes = (laneIds: string[]) => {
    const matched = rawLanes.filter((l) => laneIds.includes(l.lane_id));
    if (matched.length === 0) return 0;
    return matched.reduce((s, l) => s + l.occupancy_percent, 0) / matched.length;
  };

  let rows: { id: string; name: string; street?: string; percent: number; level: DensityLevel }[] = [];
  let average = 0;

  if (selectedJunction === 'all') {
    rows = Object.entries(JUNCTION_NAMES).map(([id, name]) => {
      const percent = getAverageForLanes(JUNCTION_LANES[id]);
      return { id, name, percent, level: percent < 30 ? 'LOW' : percent < 60 ? 'MEDIUM' : 'HIGH' };
    });
    average = rows.reduce((sum, row) => sum + row.percent, 0) / rows.length;
  } else {
    const targetLanes = JUNCTION_LANES[selectedJunction] ?? [];
    rows = rawLanes
      .filter((l) => targetLanes.includes(l.lane_id))
      .map((l) => ({
        id: l.lane_id,
        name: laneName(l.lane_id),
        street: APPROACH_LABELS[l.lane_id],
        percent: l.occupancy_percent,
        level: l.occupancy_level,
      }));
    average = getAverageForLanes(targetLanes);
  }

  const overall = status(average);
  const hasData = rawLanes.length > 0 && rows.length > 0;

  return (
    <Card
      title="Lane occupancy"
      subtitle="How much road space vehicles are using"
    >
      <select
        aria-label="Filter occupancy by junction"
        value={selectedJunction}
        onChange={(e) => setSelectedJunction(e.target.value)}
        className={field}
      >
        <option value="all">All junctions</option>
        {Object.entries(JUNCTION_NAMES).map(([id, name]) => (
          <option key={id} value={id}>{name}</option>
        ))}
      </select>
      <p className="mt-gutter-sm text-label-sm text-on-surface-variant">
        A junction is where roads meet. Pick one of the four to see each road coming into it.
      </p>

      {!hasData ? (
        isLoading ? (
          <StateMessage kind="loading">Loading occupancy data</StateMessage>
        ) : connectionStatus === 'error' ? (
          <StateMessage kind="error">Could not load occupancy data</StateMessage>
        ) : (
          <StateMessage kind="empty">No occupancy data yet</StateMessage>
        )
      ) : (
        <>
          <p className="mt-gutter-md text-label-sm text-on-surface-variant">
            {selectedJunction === 'all' ? 'Network average' : 'Junction average'}
          </p>
          <p className="flex flex-wrap items-baseline gap-gutter-sm">
            <span className="text-display-lg tabular-nums">{average.toFixed(1)}%</span>
            <span className={`text-label-lg ${overall.text}`}>{overall.label}</span>
          </p>

          <ul className="mt-gutter-sm">
            {rows.map((row) => {
              const state = status(row.percent);
              return (
                <li key={row.id} className="border-t border-outline-variant py-gutter-sm">
                  <div className="flex justify-between gap-gutter-md">
                    <span className="min-w-0">
                      <span className="block font-semibold">{row.name}</span>
                      {row.street && <span className="block text-label-sm text-on-surface-variant">{row.street}</span>}
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="block tabular-nums">{row.percent.toFixed(1)}%</span>
                      <span className={`block text-label-sm ${state.text}`}>{LEVEL_WORDS[row.level]} level</span>
                    </span>
                  </div>
                  <div aria-hidden="true" className="mt-gutter-xs h-2 overflow-hidden rounded-full bg-on-surface/10">
                    <div className={`bar-grow h-full rounded-full ${state.bar}`} style={{ width: `${Math.min(100, Math.max(2, row.percent))}%` }} />
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}

      <p className="mt-gutter-md text-label-sm text-on-surface-variant">
        Clear is under 30%. Moderate is 30% to 60%. Severe is 60% or more.
      </p>
    </Card>
  );
}
