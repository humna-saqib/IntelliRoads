import { useEffect, useState } from 'react';
import { useTraffic } from '../context/TrafficContext';
import LiveMap, { MapKey, type MapMode } from '../components/map/LiveMap';
import MapModeSwitch from '../components/map/MapModeSwitch';
import Reveal from '../components/ui/Reveal';
import Card from '../components/ui/Card';
import SumoViewButton from '../components/view/SumoViewButton';
import AddCarsPanel from '../components/widgets/AddCarsPanel';
import { fetchActiveModel, fetchControllerMode, type ControllerMode } from '../services/api';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { lightWords } from '../utils/lights';

export default function MapPage() {
  const { emergency, intersections } = useTraffic();
  const [mode, setMode] = useState<MapMode>('3d');
  const [control, setControl] = useState<ControllerMode | null>(null);

  const [oldModel, setOldModel] = useState(false);
  const wide = useMediaQuery('(min-width: 1024px)');
  const canFollow = Boolean(emergency?.active_vehicles?.length);

  useEffect(() => {
    if (!canFollow) setMode((m) => (m === 'follow' ? '3d' : m));
  }, [canFollow]);

  useEffect(() => {
    fetchActiveModel().then((r) => setOldModel(r.model.startsWith('legacy'))).catch(() => setOldModel(false));
    fetchControllerMode().then((r) => setControl(r.mode)).catch(() => setControl(null));
  }, []);

  return (
    <>
      <h1 className="sr-only">Traffic map</h1>
      <section aria-label="Live map" className="relative h-screen min-h-[560px]">
        <LiveMap
          mode={mode}
          insets={{ top: 88, right: 0, bottom: 88, left: 0 }}
          corner={wide ? { width: 240, height: 168 } : { width: 224, height: 148 }}
          foot={wide ? undefined : { width: 214, height: 152 }}
        />
        <MapModeSwitch
          mode={mode}
          onChange={setMode}
          canFollow={canFollow}
          className="enter !absolute bottom-24 left-1/2 -translate-x-1/2 lg:bottom-gutter-md"
        />
        <SumoViewButton className="glass !absolute !bg-surface right-gutter-sm top-24 lg:right-gutter-md lg:top-28" />
      </section>

      <div className="mx-auto grid max-w-[1320px] grid-cols-1 gap-gutter-md px-gutter-md pb-24 pt-gutter-lg lg:grid-cols-2 lg:px-gutter-lg">
        <Reveal className="lg:col-span-2">
          <AddCarsPanel />
        </Reveal>

        <Reveal>
        <Card title="Junctions" className="h-full">
          <MapKey className="mb-gutter-md" />
          <ul>
            {intersections.map((i) => (
              <li key={i.id} className="row border-t border-outline-variant py-gutter-sm">
                <p className="font-bold">{i.name}</p>
                <p className="text-on-surface-variant">
                  {lightWords(i.lights)}, {i.vehicle_count} vehicles,{' '}
                  {i.density.toFixed(1)} per km, {i.congestion_status === 'CONGESTED' ? 'congested' : 'clear'}
                </p>
              </li>
            ))}
            {intersections.length === 0 && <li>Waiting for junction data.</li>}
          </ul>
        </Card>
        </Reveal>

        <Reveal>
        <Card title="How the lights are controlled" className="h-full">
          {control === 'DQN' && oldModel ? (
            <p>The old demo AI model controls the lights.</p>
          ) : control === 'DQN' ? (
            <p>The trained DDQN model chooses every 5 seconds: keep, switch, extend or shorten the green light.</p>
          ) : control === 'RULE_BASED' ? (
            <>
              <p>Rules set the green time from the number of vehicles per km.</p>
              <ul className="mt-gutter-sm list-disc pl-gutter-lg">
                <li>Below 20: 20 s green</li>
                <li>20 to 40: 35 s green</li>
                <li>Above 40: 55 s green</li>
              </ul>
            </>
          ) : (
            <p>Control mode is not known yet.</p>
          )}
        </Card>
        </Reveal>
      </div>
    </>
  );
}
