import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Siren } from 'lucide-react';
import { useTraffic } from '../context/TrafficContext';
import LiveMap, { MapKey, type MapMode } from '../components/map/LiveMap';
import MapModeSwitch from '../components/map/MapModeSwitch';
import SignalStatusGrid from '../components/widgets/SignalStatusGrid';
import CongestionAlerts from '../components/widgets/CongestionAlerts';
import DensityChart from '../components/widgets/DensityChart';
import OccupancyChart from '../components/widgets/OccupancyChart';
import SumoViewButton from '../components/view/SumoViewButton';
import VehicleClassChart from '../components/widgets/VehicleClassChart';
import VehicleTable from '../components/widgets/VehicleTable';
import ControlModePanel from '../components/widgets/ControlModePanel';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { junctionFor, junctionName, JUNCTION_NAMES } from '../utils/junctions';

const primaryButton =
  'mt-gutter-md flex min-h-[48px] w-full items-center justify-center gap-gutter-sm rounded-full bg-primary px-gutter-lg text-label-lg text-on-primary';

export default function DashboardPage() {
  const { emergency, intersections, signals, kpis, connectionStatus, isLoading, lastUpdate } = useTraffic();
  const [mode, setMode] = useState<MapMode>('3d');
  const wide = useMediaQuery('(min-width: 1280px)');

  const ambulance = emergency?.active_vehicles?.[0];
  // Inside a junction the lane id is internal, so prefer the junction the server reports.
  const target = ambulance ? junctionFor(ambulance.junction_id ?? ambulance.lane_id) : undefined;
  const others = (emergency?.active_vehicles?.length ?? 0) - 1;
  const jammed = intersections.filter((i) => i.congestion_status === 'CONGESTED');
  const lost = connectionStatus === 'disconnected' || connectionStatus === 'error';
  // Without the live feed the app asks the server every 3 s, so old data is a separate case.
  const stale = lastUpdate !== null && Date.now() - lastUpdate > 10_000;

  useEffect(() => {
    if (!ambulance) setMode((m) => (m === 'follow' ? '3d' : m));
  }, [ambulance]);
  const kind = ambulance && ambulance.vehicle_type !== 'UNKNOWN'
    ? ambulance.vehicle_type.charAt(0) + ambulance.vehicle_type.slice(1).toLowerCase()
    : 'Emergency vehicle';

  // One headline and one main action, chosen by what is happening now.
  const headline = ambulance
    ? target ? `${kind} heading to ${JUNCTION_NAMES[target]}` : `${kind} on the road`
    : jammed.length
      ? `Traffic is heavy at ${jammed[0].name}${jammed.length > 1 ? ` and ${jammed.length - 1} more` : ''}`
      : intersections.length
        ? 'Traffic is moving at all junctions'
        : isLoading ? 'Loading live traffic' : 'No traffic data yet';

  return (
    <>
      <section aria-label="Live overview" className="relative flex flex-col xl:h-screen xl:min-h-[720px]">
        <div className="relative h-[64vh] min-h-[440px] xl:absolute xl:inset-0 xl:h-full">
          <LiveMap mode={mode} insets={wide ? { left: 320, right: 344, top: 88, bottom: 72 } : { left: 0, right: 0, top: 88, bottom: 56 }} />
          <MapModeSwitch
            mode={mode}
            onChange={setMode}
            canFollow={Boolean(ambulance)}
            className="!absolute bottom-gutter-sm left-1/2 z-10 -translate-x-1/2 xl:bottom-gutter-md"
          />
        </div>

        <div className="relative z-10 flex flex-col gap-gutter-md p-gutter-sm xl:contents">
          <div className="glass rounded-xl p-gutter-lg xl:!absolute xl:left-gutter-md xl:top-24 xl:w-72">
            <h1 className="text-headline-lg">{headline}</h1>
            {ambulance ? (
              <>
                <p className="mt-gutter-sm text-on-surface-variant">
                  Priority is on. {(ambulance.speed * 3.6).toFixed(0)} km/h.
                </p>
                <p className="text-label-sm text-on-surface-variant">
                  {ambulance.vehicle_id}{target ? `, ${junctionName(target)}` : ''}
                </p>
                {others > 0 && (
                  <p className="text-label-sm text-on-surface-variant">
                    {others} more emergency {others === 1 ? 'vehicle' : 'vehicles'} on the road.
                  </p>
                )}
                <button type="button" className={primaryButton} onClick={() => setMode(mode === 'follow' ? '3d' : 'follow')}>
                  <Siren size={20} aria-hidden="true" />
                  {mode === 'follow' ? 'Stop following' : `Follow ${kind.toLowerCase()}`}
                </button>
              </>
            ) : (
              <Link to={jammed.length ? '/alerts' : '/reports'} className={primaryButton}>
                {jammed.length ? 'View alerts' : 'Open reports'}
              </Link>
            )}
            <SumoViewButton className="mt-gutter-sm w-full" />
            {(lost || stale) && (
              <p role="alert" className="mt-gutter-md text-label-sm font-bold text-status-high-text">
                {stale ? 'No new data. Showing the last data received.' : 'Live feed lost. Refreshing every 3 s.'}
              </p>
            )}
          </div>

          <div className="glass rounded-xl p-gutter-md xl:!absolute xl:right-gutter-md xl:top-24 xl:w-[312px]">
            <ControlModePanel />
            <ul className="mt-gutter-sm">
              {intersections.map((i) => {
                const sig = signals?.signals.find((s) => s.junction_id === i.id);
                const word = i.signal.charAt(0) + i.signal.slice(1).toLowerCase();
                const colour = i.signal === 'GREEN' ? 'bg-status-low' : i.signal === 'RED' ? 'bg-status-high' : 'bg-status-medium';
                return (
                  <li key={i.id} className="flex justify-between gap-gutter-sm border-t border-outline-variant py-gutter-sm">
                    <span>
                      <span className="block font-bold">{i.name}</span>
                      <span className="text-label-sm text-on-surface-variant">{i.vehicle_count} vehicles</span>
                    </span>
                    <span className="text-right">
                      <span className="flex items-center justify-end gap-gutter-sm font-bold">
                        <span className={`h-3 w-3 rounded-full ${colour}`} />
                        {word}
                      </span>
                      {sig && <span className="text-label-sm tabular-nums text-on-surface-variant">{Math.round(sig.duration_seconds)} s phase</span>}
                    </span>
                  </li>
                );
              })}
            </ul>
            <MapKey className="border-t border-outline-variant pt-gutter-sm" />
          </div>

          <dl className="glass grid grid-cols-2 gap-gutter-sm rounded-xl p-gutter-md xl:!absolute xl:bottom-gutter-md xl:left-gutter-md xl:w-72">
            {[
              ['Vehicles', kpis?.total_vehicles, kpis ? `Congestion ${Math.round(kpis.congestion_percentage)}%` : ''],
              ['Average wait', kpis ? `${kpis.average_wait_time.toFixed(1)} s` : undefined, kpis ? `${kpis.average_speed.toFixed(1)} m/s average` : ''],
              ['Alerts', kpis?.active_alerts, ''],
              ['Junctions', kpis?.active_intersections, ''],
            ].map(([label, value, note]) => (
              <div key={label as string}>
                <dt className="text-label-sm text-on-surface-variant">{label}</dt>
                <dd className="text-headline-lg tabular-nums">{value ?? '...'}</dd>
                {note && <dd className="text-label-sm text-on-surface-variant">{note}</dd>}
              </div>
            ))}
          </dl>
        </div>
      </section>

      <div className="mx-auto flex max-w-[1320px] flex-col gap-gutter-lg px-gutter-md pb-24 pt-gutter-lg lg:px-gutter-lg lg:pb-gutter-xl">
        <div className="grid grid-cols-1 items-start gap-gutter-md xl:grid-cols-12">
          <div className="xl:col-span-8"><SignalStatusGrid /></div>
          <div className="xl:col-span-4"><CongestionAlerts /></div>
        </div>
        <div className="grid grid-cols-1 gap-gutter-md xl:grid-cols-2">
          <DensityChart />
          <OccupancyChart />
        </div>
        <div className="grid grid-cols-1 gap-gutter-md xl:grid-cols-12">
          <div className="xl:col-span-4"><VehicleClassChart /></div>
          <div className="min-w-0 xl:col-span-8"><VehicleTable /></div>
        </div>
      </div>
    </>
  );
}
