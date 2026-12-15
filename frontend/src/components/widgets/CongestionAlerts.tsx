import React, { useState } from 'react';
import { useTraffic } from '../../context/TrafficContext';
import { resolveCongestionAlert } from '../../services/api';
import Card from '../ui/Card';
import Badge from '../ui/Badge';
import { AlertTriangle, CheckCircle, Clock, Check } from 'lucide-react';

export default function CongestionAlerts() {
  const { congestion } = useTraffic();
  const [resolvingIds, setResolvingIds] = useState<Record<string, boolean>>({});
  const [manuallyResolved, setManuallyResolved] = useState<Record<string, boolean>>({});

  const events = congestion?.events ?? [];
  const activeEvents = events.filter(
    (e) => e.status === 'CONGESTED' && !e.resolved_at && !manuallyResolved[e.id || e.intersection_id]
  );

  const getJunctionName = (id: string) => {
    if (id.includes('A') || id.includes('junctionA')) return 'Intersection A';
    if (id.includes('B') || id.includes('junctionB')) return 'Intersection B';
    if (id.includes('C') || id.includes('junctionC')) return 'Intersection C';
    if (id.includes('D') || id.includes('junctionD')) return 'Intersection D';
    return id;
  };

  const formatTime = (ts: any) => {
    if (!ts) return '';
    if (typeof ts === 'number') {
      return new Date(ts * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    }
    try {
      const date = new Date(ts);
      return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    } catch {
      return String(ts);
    }
  };

  const handleResolve = async (eventIdOrIntersectionId: string) => {
    setResolvingIds((prev) => ({ ...prev, [eventIdOrIntersectionId]: true }));
    try {
      await resolveCongestionAlert(eventIdOrIntersectionId);
      setManuallyResolved((prev) => ({ ...prev, [eventIdOrIntersectionId]: true }));
    } catch (err) {
      console.error('Failed to manually resolve alert:', err);
    } finally {
      setResolvingIds((prev) => ({ ...prev, [eventIdOrIntersectionId]: false }));
    }
  };

  return (
    <Card
      title="Congestion Alerts"
      subtitle="Real-time traffic bottleneck warnings"
      icon={<AlertTriangle size={18} className="text-status-high-text" />}
    >
      <div className="flex items-center justify-between mb-gutter-sm">
        <span className="font-body text-label-sm text-on-surface-variant">Status</span>
        <Badge
          label={`${activeEvents.length} Active`}
          variant={activeEvents.length > 0 ? 'danger' : 'success'}
        />
      </div>

      <div className="space-y-gutter-sm max-h-[300px] overflow-y-auto pr-1">
        {events.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-8 text-on-surface-variant">
            <CheckCircle className="h-8 w-8 text-status-low mb-2" aria-hidden="true" />
            <p className="font-body text-body-md text-on-surface">All lanes clear</p>
          </div>
        ) : (
          events.map((event, index) => {
            const eventKey = event.id || event.intersection_id || `evt-${index}`;
            const isManuallyCleared = manuallyResolved[event.id || event.intersection_id];
            const isActive = event.status === 'CONGESTED' && !event.resolved_at && !isManuallyCleared;
            const isResolving = resolvingIds[event.id || event.intersection_id];

            return (
              <div
                key={`${eventKey}-${index}`}
                className={`p-gutter-sm rounded-DEFAULT border transition-colors duration-state-change ${
                  isActive
                    ? 'bg-status-high/10 border-status-high/40 border-l-4 border-l-status-high animate-pulse-slow'
                    : 'bg-surface-container-high/55 border-on-surface/10 opacity-85'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h4 className="font-label text-label-sm text-on-surface">
                      {getJunctionName(event.intersection_id)}
                      {event.direction && (
                        <span className="ml-2 font-label text-label-sm text-status-medium-text align-middle">
                          {event.direction} approach
                        </span>
                      )}
                    </h4>
                    <p className="font-body text-label-sm text-on-surface-variant tabular-nums mt-0.5">
                      Density: <span className="font-semibold text-on-surface">{event.density_value} veh/km</span> (Threshold: {event.threshold})
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-1.5 shrink-0">
                    <Badge
                      label={isActive ? 'CONGESTED' : 'RESOLVED'}
                      variant={isActive ? 'danger' : 'success'}
                      size="sm"
                    />
                    {isActive && (
                      <button
                        type="button"
                        onClick={() => handleResolve(event.id || event.intersection_id)}
                        disabled={isResolving}
                        className="inline-flex items-center gap-1 min-h-[44px] px-3 rounded-DEFAULT bg-surface-container/75 hover:bg-surface-container-highest text-on-surface font-label text-label-sm border border-on-surface/15 transition-colors disabled:opacity-50"
                        title="Manually override and resolve alert"
                      >
                        <Check size={12} className="text-primary" aria-hidden="true" />
                        {isResolving ? 'Resolving...' : 'Mark Resolved'}
                      </button>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 mt-2 font-body text-label-sm text-on-surface-variant">
                  <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Detected: {formatTime(event.timestamp)}</span>
                  {(event.resolved_at || isManuallyCleared) && (
                    <>
                      <span className="mx-1">•</span>
                      <span>Cleared: {formatTime(event.resolved_at || Date.now() / 1000)}</span>
                    </>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </Card>
  );
}
