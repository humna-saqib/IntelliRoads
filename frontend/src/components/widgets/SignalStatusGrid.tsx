import clsx from 'clsx';
import { useTraffic } from '../../context/TrafficContext';
import type { SignalPhase } from '../../types/traffic';
import { laneName } from '../../utils/labels';
import StateMessage from '../ui/StateMessage';

const PHASES: SignalPhase[] = ['RED', 'YELLOW', 'GREEN'];
const LAMP: Record<SignalPhase, string> = {
  RED: 'bg-status-high',
  YELLOW: 'bg-status-medium',
  GREEN: 'bg-status-low',
};

/** Three lamps. The word beside them says the same, so colour is not the only sign. */
function SignalLight({ phase }: { phase: SignalPhase }) {
  return (
    <span className="flex shrink-0 gap-gutter-xs" aria-hidden="true">
      {PHASES.map((p) => (
        <span key={p} className={clsx('h-3 w-3 rounded-full', phase === p ? LAMP[p] : 'bg-outline/25')} />
      ))}
    </span>
  );
}

const sentence = (word: string) => word.charAt(0) + word.slice(1).toLowerCase();

// Controller log text without its internal tags, arrows or raw road ids.
const plainReason = (reason: string) =>
  reason
    .replace(/obs-v2 DQN/g, 'DDQN')
    .replace(/\s*\(Q:[^)]*\)/g, '')
    .replace(/\s*->\s*/g, ' gives ')
    .replace(/\b(?:lane|edge)_\w+/g, (id) => laneName(id));

export default function SignalStatusGrid() {
  const { intersections, signals, isLoading, connectionStatus } = useTraffic();

  const displayed = intersections.slice(0, 4);

  return (
    <section aria-labelledby="signal-control-title">
      <h2 id="signal-control-title" className="text-headline-md">Signal control</h2>
      <p className="mt-gutter-xs text-label-sm text-on-surface-variant">
        Live light status. Seconds show the full phase length.
      </p>

      {displayed.length === 0 ? (
        isLoading ? (
          <StateMessage kind="loading">Loading signals</StateMessage>
        ) : connectionStatus === 'error' ? (
          <StateMessage kind="error">Could not load signals</StateMessage>
        ) : (
          <StateMessage kind="empty">No junctions found</StateMessage>
        )
      ) : (
        <ul className="mt-gutter-md grid grid-cols-1 gap-x-gutter-xl md:grid-cols-2">
          {displayed.map((intersection) => {
            const sig = signals?.signals.find((s) => s.junction_id === intersection.id);
            const congested = intersection.congestion_status === 'CONGESTED';
            return (
              <li key={intersection.id} className="min-w-0 border-t border-outline-variant py-gutter-md">
                <div className="flex items-start justify-between gap-gutter-md">
                  <div className="min-w-0">
                    <h3 className="text-title-md">{intersection.name}</h3>
                    <p className="text-label-sm text-on-surface-variant">
                      Junction {intersection.id.replace('junction', '')}
                    </p>
                  </div>
                  {sig && (
                    <p className="shrink-0 text-right">
                      <span className="block text-headline-md tabular-nums">{Math.round(sig.duration_seconds)} s</span>
                      <span className="block text-label-sm text-on-surface-variant">phase length</span>
                    </p>
                  )}
                </div>

                <div className="mt-gutter-sm flex flex-wrap items-center gap-x-gutter-md gap-y-gutter-xs">
                  <span className="flex items-center gap-gutter-sm font-bold">
                    <SignalLight phase={intersection.signal} />
                    {sentence(intersection.signal)}
                  </span>
                  <span className={clsx('font-bold', congested ? 'text-status-high-text' : 'text-status-low-text')}>
                    {sentence(intersection.congestion_status)}
                  </span>
                </div>

                <p className="mt-gutter-xs text-label-sm tabular-nums text-on-surface-variant">
                  {intersection.vehicle_count} vehicles, {intersection.density.toFixed(1)} per km
                  {sig && `, ${sig.density_level.toLowerCase()} density`}
                </p>

                {sig?.reason && (
                  <p className="mt-gutter-xs break-words text-label-sm text-on-surface-variant">
                    {plainReason(sig.reason)}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
