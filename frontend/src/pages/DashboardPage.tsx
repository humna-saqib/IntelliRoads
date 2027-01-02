import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ChevronDown, Siren } from 'lucide-react';
import { useTraffic } from '../context/TrafficContext';
import AddCarsPanel from '../components/widgets/AddCarsPanel';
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
import Collapse from '../components/ui/Collapse';
import Reveal from '../components/ui/Reveal';
import { primaryButton } from '../components/ui/buttons';
import Tween from '../components/ui/Tween';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { junctionFor, junctionName, JUNCTION_NAMES } from '../utils/junctions';
import { lightPhase, lightWords } from '../utils/lights';

const wideButton = `${primaryButton} mt-gutter-md w-full`;

const LIGHTS_KEY = 'intelliroads_overview_lights';

// Open on large screens, closed on phones, unless the user chose before.
function startOpen() {
  try {
    const saved = localStorage.getItem(LIGHTS_KEY);
    if (saved) return saved === 'open';
  } catch {
    /* storage blocked */
  }
  return window.innerWidth >= 640;
}

export default function DashboardPage() {
  const { emergency, intersections, signals, kpis, connectionStatus, isLoading, lastUpdate } = useTraffic();
  const [mode, setMode] = useState<MapMode>('3d');
  const wide = useMediaQuery('(min-width: 1280px)');

  const [lightsOpen, setLightsOpen] = useState(startOpen);
  const [lights, setLights] = useState({ label: '', unreadable: false });
  const showLights = useCallback((label: string, unreadable: boolean) => setLights({ label, unreadable }), []);
  const toggleLights = () => {
    setLightsOpen(!lightsOpen);
    try {
      localStorage.setItem(LIGHTS_KEY, lightsOpen ? 'min' : 'open');
    } catch {
      /* storage blocked: the choice lasts for this visit only */
    }
  };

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
      <section aria-label="Live overview" className="relative flex flex-col xl:h-screen xl:min-h-[560px]">
        <div className="relative h-[64vh] min-h-[440px] xl:absolute xl:inset-0 xl:h-full">
          <LiveMap mode={mode} insets={wide ? { left: 336, right: lightsOpen ? 344 : 64, top: 88, bottom: 72 } : { left: 0, right: 0, top: 88, bottom: 56 }} corner={wide && !lightsOpen ? { width: 248, height: 166 } : undefined} />
          <MapModeSwitch
            mode={mode}
            onChange={setMode}
            canFollow={Boolean(ambulance)}
            className="enter !absolute bottom-gutter-sm left-1/2 z-10 -translate-x-1/2 xl:bottom-gutter-md"
          />
          <SumoViewButton className="glass !absolute bottom-gutter-md left-[calc(50%+128px)] z-10 !bg-surface max-xl:!hidden" />
        </div>

        <div className="relative z-10 flex flex-col gap-gutter-md p-gutter-sm lg:pr-[88px] xl:contents">
          <div className="contents xl:pointer-events-none xl:absolute xl:bottom-gutter-md xl:left-gutter-md xl:top-24 xl:flex xl:w-[304px] xl:flex-col xl:justify-between xl:gap-gutter-sm">
          <div className="enter glass rounded-xl p-gutter-lg [text-wrap:balance] xl:pointer-events-auto xl:min-h-0 xl:overflow-y-auto xl:[@media(max-height:760px)]:p-gutter-md">
            <h1 className="text-headline-lg xl:[@media(max-height:760px)]:text-headline-md">{headline}</h1>
            {ambulance ? (
              <>
                <p className="mt-gutter-sm">
                  Priority is on. {(ambulance.speed * 3.6).toFixed(0)} km/h.
                </p>
                <p className="text-on-surface-variant">
                  {ambulance.vehicle_id}{target ? `, ${junctionName(target)}` : ''}
                </p>
                {others > 0 && (
                  <p className="text-on-surface-variant">
                    {others} more emergency {others === 1 ? 'vehicle' : 'vehicles'} on the road.
                  </p>
                )}
                <button type="button" className={wideButton} onClick={() => setMode(mode === 'follow' ? '3d' : 'follow')}>
                  <Siren size={20} aria-hidden="true" />
                  {mode === 'follow' ? 'Stop following' : `Follow ${kind.toLowerCase()}`}
                </button>
              </>
            ) : (
              <Link to={jammed.length ? '/alerts' : '/reports'} className={wideButton}>
                {jammed.length ? 'View alerts' : 'Open reports'}
              </Link>
            )}
            <SumoViewButton className="mt-gutter-sm w-full xl:!hidden" />
            {(lost || stale) && (
              <p role="alert" className="mt-gutter-md font-bold text-status-high-text">
                {stale ? 'No new data. Showing the last data received.' : 'Live feed lost. Refreshing every 3 s.'}
              </p>
            )}
          </div>

          <dl className="enter enter-2 glass order-last grid shrink-0 grid-cols-2 gap-gutter-sm rounded-xl p-gutter-md xl:pointer-events-auto xl:order-none">
            {[
              ['Vehicles', kpis?.total_vehicles, kpis ? `Congestion ${Math.round(kpis.congestion_percentage)}%` : ''],
              ['Average wait', kpis ? `${kpis.average_wait_time.toFixed(1)} s` : undefined, kpis ? `${kpis.average_speed.toFixed(1)} m/s average` : ''],
              ['Alerts', kpis?.active_alerts, ''],
              ['Junctions', kpis?.active_intersections, ''],
            ].map(([label, value, note]) => (
              <div key={label as string}>
                <dt className="text-on-surface-variant">{label}</dt>
                <dd className="text-figure xl:[@media(max-height:760px)]:text-headline-md"><Tween value={value ?? '...'} /></dd>
                {note && <dd className="text-on-surface-variant">{note}</dd>}
              </div>
            ))}
          </dl>
          </div>

          <div
            className={`enter enter-3 glass self-stretch rounded-xl p-gutter-sm transition-[width,border-color,box-shadow] duration-200 xl:!absolute xl:right-gutter-md xl:top-24 xl:flex xl:max-h-[calc(100%-184px)] xl:flex-col xl:self-auto ${lightsOpen ? 'xl:w-[312px]' : 'xl:w-56'}`}
          >
            <button
              type="button"
              aria-expanded={lightsOpen}
              aria-controls="lights-panel"
              onClick={toggleLights}
              className="ghost flex min-h-[44px] w-full shrink-0 items-center justify-between gap-gutter-sm px-gutter-sm text-left text-label-lg"
            >
              <span className={`flex items-center gap-gutter-sm ${lights.unreadable ? 'text-status-high-text' : ''}`}>
                {lights.unreadable && <AlertTriangle size={20} aria-hidden="true" className="shrink-0" />}
                Lights: {lights.unreadable ? 'unknown' : lights.label || 'loading'}
              </span>
              <ChevronDown size={20} aria-hidden="true" className={`shrink-0 transition-transform duration-200 ${lightsOpen ? 'rotate-180' : ''}`} />
            </button>
            {!lightsOpen && lights.unreadable && (
              <span role="alert" className="sr-only">Cannot read the controller mode.</span>
            )}
            <div className="min-h-0 overflow-x-hidden xl:overflow-y-auto">
              <Collapse id="lights-panel" open={lightsOpen}>
                <div className="p-gutter-xs pt-gutter-sm xl:w-[294px]">
                <ControlModePanel onStatus={showLights} />
                <ul className="mt-gutter-sm">
                  {intersections.map((i) => {
                    const sig = signals?.signals.find((s) => s.junction_id === i.id);
                    const phase = lightPhase(i.lights);
                    const colour = { GREEN: 'bg-status-low', YELLOW: 'bg-status-medium', RED: 'bg-status-high', none: 'bg-outline' }[phase ?? 'none'];
                    return (
                      <li key={i.id} className="row flex justify-between gap-gutter-sm border-t border-outline-variant py-gutter-sm">
                        <span>
                          <span className="block font-bold">{i.name}</span>
                          <span className="flex items-center gap-gutter-xs text-label-sm">
                            <span className={`h-3 w-3 shrink-0 rounded-full ${colour}`} />
                            {lightWords(i.lights)}
                          </span>
                        </span>
                        <span className="shrink-0 text-right">
                          <span className="block text-on-surface-variant">{i.vehicle_count} vehicles</span>
                          {sig && <span className="tabular-nums text-on-surface-variant">{Math.round(sig.duration_seconds)} s phase</span>}
                        </span>
                      </li>
                    );
                  })}
                </ul>
                <MapKey className="border-t border-outline-variant pt-gutter-sm" />
                </div>
              </Collapse>
            </div>
          </div>
        </div>
      </section>

      <div className="mx-auto flex max-w-[1320px] flex-col gap-gutter-lg px-gutter-md pb-24 pt-gutter-lg lg:px-gutter-lg">
        <Reveal><AddCarsPanel /></Reveal>
        <Reveal className="grid grid-cols-1 items-start gap-gutter-md xl:grid-cols-12">
          <div className="xl:col-span-8"><SignalStatusGrid /></div>
          <div className="xl:col-span-4"><CongestionAlerts /></div>
        </Reveal>
        <Reveal className="grid grid-cols-1 gap-gutter-md xl:grid-cols-2">
          <DensityChart />
          <OccupancyChart />
        </Reveal>
        <Reveal className="grid grid-cols-1 gap-gutter-md xl:grid-cols-12">
          <div className="xl:col-span-4"><VehicleClassChart /></div>
          <div className="min-w-0 xl:col-span-8"><VehicleTable /></div>
        </Reveal>
      </div>
    </>
  );
}
