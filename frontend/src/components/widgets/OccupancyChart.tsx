import React, { useState } from 'react';
import { useTraffic } from '../../context/TrafficContext';
import Card from '../ui/Card';
import Badge from '../ui/Badge';
import { Percent, HelpCircle } from 'lucide-react';
import clsx from 'clsx';

const JUNCTION_LANE_MAP: Record<string, string[]> = {
  junctionA: ['lane_A_west_in', 'lane_A_north_in', 'lane_AB_west', 'lane_AD_north'],
  junctionB: ['lane_AB_east', 'lane_B_north_in', 'lane_B_east_in', 'lane_BC_north'],
  junctionC: ['lane_CD_east', 'lane_BC_south', 'lane_C_east_in', 'lane_C_south_in'],
  junctionD: ['lane_D_west_in', 'lane_AD_south', 'lane_CD_west', 'lane_D_south_in'],
};

const JUNCTION_NAMES: Record<string, string> = {
  junctionA: 'Northwest Square',
  junctionB: 'Northeast Plaza',
  junctionC: 'Southeast Gateway',
  junctionD: 'Southwest Crossing',
};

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

export default function OccupancyChart() {
  const { occupancy } = useTraffic();
  const [selectedJunction, setSelectedJunction] = useState<string>('all');

  const rawLanes = occupancy?.lanes ?? [];

  const getAverageForLanes = (laneIds: string[]) => {
    const matched = rawLanes.filter((l) => laneIds.includes(l.lane_id));
    if (matched.length === 0) return 0;
    return matched.reduce((s, l) => s + l.occupancy_percent, 0) / matched.length;
  };

  let displayData: { id: string; name: string; occupancy_percent: number; occupancy_level: string }[] = [];
  let average = 0;

  if (selectedJunction === 'all') {
    displayData = Object.entries(JUNCTION_NAMES).map(([jId, name]) => {
      const avgOcc = getAverageForLanes(JUNCTION_LANE_MAP[jId]);
      return {
        id: jId,
        name: name,
        occupancy_percent: avgOcc,
        occupancy_level: avgOcc < 30 ? 'LOW' : avgOcc < 50 ? 'MEDIUM' : 'HIGH',
      };
    });
    average = displayData.reduce((sum, item) => sum + item.occupancy_percent, 0) / 4;
  } else {
    const targetLanes = JUNCTION_LANE_MAP[selectedJunction] ?? [];
    displayData = rawLanes
      .filter((l) => targetLanes.includes(l.lane_id))
      .map((l) => ({
        id: l.lane_id,
        name: APPROACH_LABELS[l.lane_id] ?? l.lane_id,
        occupancy_percent: l.occupancy_percent,
        occupancy_level: l.occupancy_level,
      }));
    average = getAverageForLanes(targetLanes);
  }

  const getOccupancyColor = (percent: number) => {
    if (percent >= 50) return {
      bar: 'bg-status-high',
      text: 'text-status-high-text',
      badge: 'danger' as const,
      label: 'Severe'
    };
    if (percent >= 30) return {
      bar: 'bg-status-medium',
      text: 'text-status-medium-text',
      badge: 'warning' as const,
      label: 'Moderate'
    };
    return {
      bar: 'bg-status-low',
      text: 'text-status-low-text',
      badge: 'success' as const,
      label: 'Clear'
    };
  };

  const avgStatus = getOccupancyColor(average);

  const selector = (
    <select
      aria-label="Filter occupancy by intersection"
      value={selectedJunction}
      onChange={(e) => setSelectedJunction(e.target.value)}
      className="min-h-[44px] px-3 py-1.5 rounded-DEFAULT bg-surface-container-high border border-outline-variant font-label text-label-sm text-on-surface focus:outline-none focus:border-primary transition-colors cursor-pointer"
    >
      <option value="all">All Intersections</option>
      {Object.entries(JUNCTION_NAMES).map(([id, name]) => (
        <option key={id} value={id}>{name}</option>
      ))}
    </select>
  );

  return (
    <Card
      title="Lane Occupancy"
      subtitle={selectedJunction === 'all' ? 'Space utilization across junctions' : `Approaches at ${JUNCTION_NAMES[selectedJunction]}`}
      icon={<Percent size={18} />}
      gradient
      action={selector}
    >
      <div className="space-y-gutter-md">
        {/* Intersection definition explanation */}
        <div className="flex items-start gap-gutter-sm p-gutter-sm rounded-md bg-surface-container-high/55 border border-on-surface/10 text-label-sm text-on-surface-variant leading-relaxed">
          <HelpCircle size={15} className="text-primary shrink-0 mt-0.5" aria-hidden="true" />
          <p>
            An <strong className="text-on-surface font-semibold">Intersection (Junction)</strong> is a crossing point where multiple road legs meet. In this traffic network, we monitor four key intersections. When you select a specific intersection, you can see the vehicle occupancy rates of all four of its approach lanes (North, South, East, and West).
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-gutter-md items-center">
          {/* Left column: Large average display */}
          <div className="sm:col-span-4 bg-surface-container-high/55 border border-on-surface/10 rounded-md p-gutter-md text-center flex flex-col items-center justify-center">
            <span className="font-label text-label-sm text-on-surface-variant uppercase block">
              {selectedJunction === 'all' ? 'Network Average' : 'Junction Average'}
            </span>
            <span className={clsx('font-display text-display-lg tabular-nums block my-1', avgStatus.text)}>
              {average.toFixed(1)}%
            </span>
            <Badge label={avgStatus.label} variant={avgStatus.badge} />
          </div>

          {/* Right column: Progress bars */}
          <div className="sm:col-span-8 flex flex-col gap-3">
            {displayData.length === 0 ? (
              <div className="text-center py-8 text-on-surface-variant text-body-md">
                No occupancy data available
              </div>
            ) : (
              displayData.map((item) => {
                const status = getOccupancyColor(item.occupancy_percent);
                return (
                  <div key={item.id}>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="font-label text-label-sm text-on-surface truncate">{item.name}</span>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className={clsx('font-label text-label-sm tabular-nums', status.text)}>
                          {item.occupancy_percent.toFixed(1)}%
                        </span>
                        <Badge label={item.occupancy_level} variant={status.badge} size="sm" />
                      </div>
                    </div>

                    {/* Progress track */}
                    <div className="w-full h-2.5 rounded-full bg-surface-container-low border border-on-surface/10 overflow-hidden">
                      <div
                        className={clsx('h-full rounded-full transition-all duration-700 ease-out', status.bar)}
                        style={{ width: `${Math.min(100, Math.max(2, item.occupancy_percent))}%` }}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Threshold Indicators Legend */}
      <div className="flex flex-wrap items-center justify-center gap-gutter-md mt-gutter-md pt-3 border-t border-outline-variant/60 font-body text-label-sm text-on-surface-variant">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-status-low" />
          CLEAR (&lt;30%)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-status-medium" />
          MODERATE (30–50%)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-status-high" />
          SEVERE (&gt;=50%)
        </span>
      </div>
    </Card>
  );
}
