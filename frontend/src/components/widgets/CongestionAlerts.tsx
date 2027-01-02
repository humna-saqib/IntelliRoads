import { useEffect, useState } from 'react';
import { AlertTriangle, Check } from 'lucide-react';
import { useTraffic } from '../../context/TrafficContext';
import { resolveCongestionAlert } from '../../services/api';
import type { CongestionEvent } from '../../types/traffic';
import Card from '../ui/Card';
import Badge from '../ui/Badge';
import StateMessage from '../ui/StateMessage';
import { quietButton } from '../ui/buttons';
import { junctionFor, junctionName } from '../../utils/junctions';
import { laneName } from '../../utils/labels';

const DIRECTIONS = { N: 'from north', S: 'from south', E: 'from east', W: 'from west' };

const keyOf = (event: CongestionEvent) => event.id || event.intersection_id;

function formatTime(ts: string | number) {
  const date = typeof ts === 'number' ? new Date(ts * 1000) : new Date(ts);
  if (isNaN(date.getTime())) return String(ts);
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function Place({ event }: { event: CongestionEvent }) {
  return (
    <>
      <h3 className="text-label-lg">{junctionName(event.intersection_id)}</h3>
      {junctionFor(event.intersection_id) !== event.intersection_id && (
        <p className="text-on-surface-variant">{laneName(event.intersection_id)}</p>
      )}
    </>
  );
}

function Reading({ event }: { event: CongestionEvent }) {
  return (
    <p className="tabular-nums text-on-surface-variant">
      Density <span className="font-bold text-on-surface">{event.density_value.toFixed(1)} veh/km</span>, limit {event.threshold}
      {event.direction ? `, ${DIRECTIONS[event.direction]}` : ''}
    </p>
  );
}

export default function CongestionAlerts() {
  const { congestion, isLoading } = useTraffic();
  const [resolvingIds, setResolvingIds] = useState<Record<string, boolean>>({});
  // Key -> time the operator cleared it, in seconds.
  const [manuallyResolved, setManuallyResolved] = useState<Record<string, number>>({});
  const [outcome, setOutcome] = useState<'success' | 'error' | null>(null);

  useEffect(() => {
    if (!outcome) return undefined;
    const timer = setTimeout(() => setOutcome(null), 4000);
    return () => clearTimeout(timer);
  }, [outcome]);

  const events = congestion?.events ?? [];
  const isActive = (e: CongestionEvent) => e.status === 'CONGESTED' && !e.resolved_at && !manuallyResolved[keyOf(e)];
  const activeCount = events.filter(isActive).length;
  // The server also sends a clear record for every quiet lane. Those are not alerts.
  const alerts = events
    .filter((e) => e.status === 'CONGESTED' || e.resolved_at || manuallyResolved[keyOf(e)])
    .sort((a, b) => Number(isActive(b)) - Number(isActive(a)));
  const clearLanes = events.filter((e) => !alerts.includes(e));

  const handleResolve = async (key: string) => {
    setResolvingIds((prev) => ({ ...prev, [key]: true }));
    setOutcome(null);
    try {
      await resolveCongestionAlert(key);
      setManuallyResolved((prev) => ({ ...prev, [key]: Date.now() / 1000 }));
      setOutcome('success');
    } catch (err) {
      console.error('Failed to manually resolve alert:', err);
      setOutcome('error');
    } finally {
      setResolvingIds((prev) => ({ ...prev, [key]: false }));
    }
  };

  return (
    <Card
      title="Congestion alerts"
      subtitle="Live traffic jam warnings"
      icon={<AlertTriangle size={18} />}
      action={congestion && <Badge label={`${activeCount} active`} variant={activeCount > 0 ? 'danger' : 'success'} />}
    >
      {outcome === 'success' && <StateMessage kind="success">Alert marked resolved.</StateMessage>}
      {outcome === 'error' && <StateMessage kind="error">Could not resolve the alert. Please try again.</StateMessage>}

      {!congestion ? (
        <StateMessage kind={isLoading ? 'loading' : 'empty'}>
          {isLoading ? 'Loading alerts' : 'No alert data yet.'}
        </StateMessage>
      ) : (
        <div className="max-h-[360px] overflow-y-auto">
          {alerts.length === 0 ? (
            <StateMessage kind="success">All lanes clear</StateMessage>
          ) : (
            <ul>
              {alerts.map((event, index) => {
                const key = keyOf(event);
                const active = isActive(event);
                const cleared = event.resolved_at || manuallyResolved[key];
                return (
                  <li key={`${key}-${index}`} className="row border-t border-outline-variant py-gutter-md">
                    <div className="flex items-start justify-between gap-gutter-sm">
                      <div className="min-w-0"><Place event={event} /></div>
                      <Badge label={active ? 'Congested' : 'Resolved'} variant={active ? 'danger' : 'success'} />
                    </div>
                    <Reading event={event} />
                    <p className="tabular-nums text-on-surface-variant">
                      Detected {formatTime(event.timestamp)}
                      {cleared ? (event.status === 'CONGESTED' ? `, marked resolved ${formatTime(cleared)}. The road is still congested.` : `, cleared ${formatTime(cleared)}`) : ''}
                    </p>
                    {active && (
                      <button
                        type="button"
                        className={`${quietButton} mt-gutter-sm w-full`}
                        onClick={() => handleResolve(key)}
                        disabled={resolvingIds[key]}
                      >
                        <Check size={18} aria-hidden="true" />
                        {resolvingIds[key] ? 'Resolving...' : 'Mark resolved'}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {clearLanes.length > 0 && (
            <details className="border-t border-outline-variant">
              <summary className="ghost min-h-[48px] cursor-pointer px-gutter-sm py-gutter-md text-label-lg">
                Clear lanes ({clearLanes.length})
              </summary>
              <ul>
                {clearLanes.map((event, index) => (
                  <li key={`${keyOf(event)}-${index}`} className="row border-t border-outline-variant py-gutter-sm">
                    <Place event={event} />
                    <Reading event={event} />
                    <p className="tabular-nums text-on-surface-variant">Checked {formatTime(event.timestamp)}</p>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </Card>
  );
}
