import { useEffect, useMemo, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { fetchCongestionHistory } from '../services/api';
import type { CongestionEvent, CongestionHistoryParams } from '../types/traffic';
import Badge from '../components/ui/Badge';
import PageHeader from '../components/ui/PageHeader';
import Stats from '../components/ui/Stats';
import StateMessage from '../components/ui/StateMessage';
import { field, primaryButton, quietButton } from '../components/ui/buttons';
import { junctionFor, junctionName, JUNCTION_NAMES } from '../utils/junctions';
import { laneName } from '../utils/labels';

const DIRECTIONS = { N: 'From north', S: 'From south', E: 'From east', W: 'From west' };
const WINDOW_SECONDS: Record<string, number> = { '15M': 15 * 60, '1H': 60 * 60, '24H': 24 * 60 * 60 };

const isActive = (event: CongestionEvent) => event.status === 'CONGESTED' && !event.resolved_at;

function formatDateTime(ts: string | number) {
  const date = typeof ts === 'number' ? new Date(ts * 1000) : new Date(ts);
  if (isNaN(date.getTime())) return String(ts);
  return date.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function resolvedText(event: CongestionEvent) {
  if (event.resolved_at) return formatDateTime(event.resolved_at);
  return isActive(event) ? 'Still active' : 'Not recorded';
}

function Place({ event, fallbackId }: { event: CongestionEvent; fallbackId: string }) {
  const junction = junctionName(event.intersection_id);
  return (
    <>
      <span className="block font-bold">{junction}</span>
      {junctionFor(event.intersection_id) !== event.intersection_id && (
        <span className="block text-label-sm text-on-surface-variant">{laneName(event.intersection_id)}</span>
      )}
      <span className="block break-all text-label-sm text-on-surface-variant" title={event.id}>
        {event.id ? event.id.substring(0, 18) : fallbackId}
      </span>
    </>
  );
}

function StatusBadge({ event }: { event: CongestionEvent }) {
  return isActive(event)
    ? <Badge label="Congested" variant="danger" />
    : <Badge label="Resolved" variant="success" />;
}

export default function AlertHistoryPage() {
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [history, setHistory] = useState<CongestionEvent[]>([]);
  const request = useRef(0);

  const [selectedIntersection, setSelectedIntersection] = useState('ALL');
  const [selectedStatus, setSelectedStatus] = useState('ALL');
  const [timeRange, setTimeRange] = useState('ALL');

  const loadHistory = async () => {
    // Only the newest request may update the page.
    const current = ++request.current;
    setLoading(true);
    setFailed(false);
    try {
      const params: CongestionHistoryParams = { limit: 500 };
      if (selectedStatus !== 'ALL') params.status = selectedStatus;
      if (selectedIntersection !== 'ALL') params.intersection_id = selectedIntersection;

      const data = await fetchCongestionHistory(params);
      if (current === request.current) setHistory(data);
    } catch (err) {
      console.error('Failed to fetch congestion history:', err);
      if (current === request.current) setFailed(true);
    } finally {
      if (current === request.current) setLoading(false);
    }
  };

  useEffect(() => {
    loadHistory();
  }, [selectedIntersection, selectedStatus]);

  const filteredHistory = useMemo(() => {
    const nowSec = Date.now() / 1000;

    return history.filter((event) => {
      if (selectedIntersection !== 'ALL' && junctionFor(event.intersection_id) !== selectedIntersection) return false;
      if (selectedStatus === 'ACTIVE' && !isActive(event)) return false;
      if (selectedStatus === 'RESOLVED' && isActive(event)) return false;

      if (timeRange !== 'ALL') {
        const eventTs = typeof event.timestamp === 'number' ? event.timestamp : new Date(event.timestamp).getTime() / 1000;
        if (nowSec - eventTs > WINDOW_SECONDS[timeRange]) return false;
      }

      return true;
    });
  }, [history, selectedIntersection, selectedStatus, timeRange]);

  const filtered = selectedIntersection !== 'ALL' || selectedStatus !== 'ALL' || timeRange !== 'ALL';

  const resetFilters = () => {
    setSelectedIntersection('ALL');
    setSelectedStatus('ALL');
    setTimeRange('ALL');
  };

  const active = filteredHistory.filter(isActive).length;
  const unknown = loading || (failed && history.length === 0);

  return (
    <div className="flex flex-col gap-gutter-lg">
      <PageHeader
        title="Alerts"
        note="Past and current traffic jams on the roads."
        action={
          <button type="button" className={primaryButton} onClick={loadHistory} disabled={loading}>
            <RotateCcw size={20} aria-hidden="true" />
            Refresh
          </button>
        }
      />

      <Stats
        items={[
          { label: 'Records shown', value: unknown ? '...' : filteredHistory.length, note: 'From the latest 500 at most' },
          { label: 'Still active', value: unknown ? '...' : active },
          { label: 'Resolved', value: unknown ? '...' : filteredHistory.length - active },
        ]}
      />

      <section aria-label="Filters" className="grid grid-cols-1 gap-gutter-md sm:grid-cols-2 lg:grid-cols-4 lg:items-end">
        <label className="flex flex-col gap-gutter-xs text-label-sm text-on-surface-variant">
          Junction
          <select className={field} value={selectedIntersection} onChange={(e) => setSelectedIntersection(e.target.value)}>
            <option value="ALL">All junctions</option>
            {Object.keys(JUNCTION_NAMES).map((id) => (
              <option key={id} value={id}>{junctionName(id)}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-gutter-xs text-label-sm text-on-surface-variant">
          Status
          <select className={field} value={selectedStatus} onChange={(e) => setSelectedStatus(e.target.value)}>
            <option value="ALL">Active and resolved</option>
            <option value="ACTIVE">Active only</option>
            <option value="RESOLVED">Resolved only</option>
          </select>
        </label>
        <label className="flex flex-col gap-gutter-xs text-label-sm text-on-surface-variant">
          Time
          <select className={field} value={timeRange} onChange={(e) => setTimeRange(e.target.value)}>
            <option value="ALL">All time</option>
            <option value="15M">Last 15 minutes</option>
            <option value="1H">Last hour</option>
            <option value="24H">Last 24 hours</option>
          </select>
        </label>
        <button type="button" className={quietButton} onClick={resetFilters} disabled={!filtered}>
          Reset filters
        </button>
      </section>

      <section aria-label="Alert records" className="flex flex-col gap-gutter-sm">
        <h2 className="text-headline-md">Records</h2>
        {failed && (
          <StateMessage
            kind="error"
            action={<button type="button" className={quietButton} onClick={loadHistory}>Try again</button>}
          >
            Could not load alert records.{filteredHistory.length > 0 ? ' Showing the last records received.' : ''}
          </StateMessage>
        )}
        {loading ? (
          <StateMessage kind="loading">Loading alert records</StateMessage>
        ) : filteredHistory.length === 0 ? (
          !failed && (
            <StateMessage
              kind="empty"
              action={filtered && <button type="button" className={quietButton} onClick={resetFilters}>Reset filters</button>}
            >
              {filtered ? 'No records match these filters.' : 'No alerts recorded yet.'}
            </StateMessage>
          )
        ) : (
          <>
            <ul className="lg:hidden">
              {filteredHistory.map((event, idx) => (
                <li key={event.id || `${event.intersection_id}-${idx}`} className="border-t border-outline-variant py-gutter-md">
                  <div className="flex items-start justify-between gap-gutter-sm">
                    <div className="min-w-0"><Place event={event} fallbackId={`Event ${idx + 1}`} /></div>
                    <StatusBadge event={event} />
                  </div>
                  <dl className="mt-gutter-sm grid grid-cols-2 gap-gutter-sm">
                    {[
                      ['Approach', event.direction ? DIRECTIONS[event.direction] : 'Not known'],
                      ['Density', `${event.density_value.toFixed(1)} veh/km`],
                      ['Limit', `${event.threshold} veh/km`],
                      ['Detected', formatDateTime(event.timestamp)],
                      ['Resolved', resolvedText(event)],
                    ].map(([label, value]) => (
                      <div key={label}>
                        <dt className="text-label-sm text-on-surface-variant">{label}</dt>
                        <dd className="tabular-nums">{value}</dd>
                      </div>
                    ))}
                  </dl>
                </li>
              ))}
            </ul>

            <div className="glass hidden rounded-lg p-gutter-sm lg:block">
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead>
                    <tr className="text-label-sm text-on-surface-variant">
                      {['Location', 'Approach', 'Density', 'Status', 'Detected', 'Resolved'].map((head) => (
                        <th key={head} scope="col" className="p-gutter-sm font-medium">{head}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredHistory.map((event, idx) => (
                      <tr key={event.id || `${event.intersection_id}-${idx}`} className="border-t border-outline-variant align-top hover:bg-on-surface/5">
                        <td className="p-gutter-sm"><Place event={event} fallbackId={`Event ${idx + 1}`} /></td>
                        <td className="p-gutter-sm">{event.direction ? DIRECTIONS[event.direction] : 'Not known'}</td>
                        <td className="p-gutter-sm tabular-nums">
                          <span className={`block ${isActive(event) ? 'font-bold text-status-high-text' : ''}`}>
                            {event.density_value.toFixed(1)} veh/km
                          </span>
                          <span className="block text-label-sm text-on-surface-variant">Limit {event.threshold}</span>
                        </td>
                        <td className="p-gutter-sm"><StatusBadge event={event} /></td>
                        <td className="p-gutter-sm tabular-nums">{formatDateTime(event.timestamp)}</td>
                        <td className={`p-gutter-sm tabular-nums ${isActive(event) ? 'font-bold text-status-high-text' : ''}`}>
                          {resolvedText(event)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
