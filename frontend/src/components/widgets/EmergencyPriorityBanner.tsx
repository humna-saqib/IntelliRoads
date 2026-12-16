import React from 'react';
import { useTraffic } from '../../context/TrafficContext';
import { Siren, ShieldAlert } from 'lucide-react';
import clsx from 'clsx';

export default function EmergencyPriorityBanner() {
  const { emergency } = useTraffic();

  if (!emergency || !emergency.active_vehicles || emergency.active_vehicles.length === 0) {
    return null;
  }

  const activeVehicle = emergency.active_vehicles[0];

  const junctionNames: Record<string, string> = {
    junctionA: 'Northwest Square',
    junctionB: 'Northeast Plaza',
    junctionC: 'Southeast Gateway',
    junctionD: 'Southwest Crossing'
  };

  const location = activeVehicle.junction_id 
    ? (junctionNames[activeVehicle.junction_id] || activeVehicle.junction_id)
    : 'Monitored Intersection';

  return (
    <div
      role="status"
      aria-live="polite"
      className={clsx(
        'relative overflow-hidden w-full p-gutter-md rounded-lg border border-status-high/45 backdrop-blur-xl',
        'bg-surface-container/65 glass-card animate-pulse-slow',
      )}
    >
      <div className="relative z-10 flex items-center justify-between flex-wrap sm:flex-nowrap gap-gutter-md">
        <div className="flex items-center gap-gutter-sm">
          <div className="flex h-10 w-10 items-center justify-center rounded-md bg-status-high/15 text-status-high-text border border-status-high/35 shrink-0">
            <Siren size={20} className="animate-bounce" aria-hidden="true" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-label text-label-sm uppercase tracking-wider text-status-high-text">
                Priority Override Active
              </span>
              <span className="w-2 h-2 rounded-full bg-status-high animate-ping" aria-hidden="true" />
            </div>
            <h2 className="font-headline text-title-md text-on-surface mt-0.5">
              Emergency {activeVehicle.vehicle_type} (ID: {activeVehicle.vehicle_id}) approaching {location}
            </h2>
            <p className="font-body text-label-sm text-on-surface-variant mt-0.5">
              Signal Priority control is routing a cleared green corridor along {activeVehicle.lane_id.replace('lane_', '').replace('_in', '')}.
            </p>
          </div>
        </div>

        <div className="inline-flex items-center gap-1.5 self-center sm:self-auto ml-auto sm:ml-0 bg-status-high/15 border border-status-high/35 px-3 py-1.5 rounded-DEFAULT font-label text-label-sm text-status-high-text font-mono tabular-nums">
          <ShieldAlert size={14} aria-hidden="true" />
          SPEED: {(activeVehicle.speed * 3.6).toFixed(0)} km/h
        </div>
      </div>
    </div>
  );
}
