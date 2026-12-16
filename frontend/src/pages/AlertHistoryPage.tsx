import React, { useEffect, useState, useMemo } from 'react';
import { fetchCongestionHistory } from '../services/api';
import type { CongestionEvent } from '../types/traffic';
import Card from '../components/ui/Card';
import Badge from '../components/ui/Badge';
import LoadingSpinner from '../components/ui/LoadingSpinner';
import { AlertTriangle, Filter, RotateCcw, Clock, MapPin, CheckCircle, ShieldAlert } from 'lucide-react';

export default function AlertHistoryPage() {
  const [loading, setLoading] = useState<boolean>(true);
  const [history, setHistory] = useState<CongestionEvent[]>([]);

  // Filter states
  const [selectedIntersection, setSelectedIntersection] = useState<string>('ALL');
  const [selectedStatus, setSelectedStatus] = useState<string>('ALL');
  const [timeRange, setTimeRange] = useState<string>('ALL');

  const loadHistory = async () => {
    setLoading(true);
    try {
      const params: any = { limit: 500 };
      if (selectedStatus !== 'ALL') params.status = selectedStatus;
      if (selectedIntersection !== 'ALL') params.intersection_id = selectedIntersection;

      const data = await fetchCongestionHistory(params);
      setHistory(data);
    } catch (err) {
      console.error('Failed to fetch congestion history:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadHistory();
  }, [selectedIntersection, selectedStatus]);

  const formatDateTime = (ts: any) => {
    if (!ts) return 'N/A';
    const date = typeof ts === 'number' ? new Date(ts * 1000) : new Date(ts);
    if (isNaN(date.getTime())) return String(ts);
    return date.toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  };

  const getJunctionName = (id: string) => {
    if (!id) return 'Unknown Junction';
    if (id.includes('A') || id.includes('junctionA')) return 'Intersection A (NW Square)';
    if (id.includes('B') || id.includes('junctionB')) return 'Intersection B (NE Plaza)';
    if (id.includes('C') || id.includes('junctionC')) return 'Intersection C (SE Gateway)';
    if (id.includes('D') || id.includes('junctionD')) return 'Intersection D (SW Crossing)';
    return id;
  };

  const filteredHistory = useMemo(() => {
    const nowSec = Date.now() / 1000;

    return history.filter((event) => {
      if (selectedIntersection !== 'ALL') {
        const matchesInter =
          event.intersection_id.toLowerCase().includes(selectedIntersection.toLowerCase());
        if (!matchesInter) return false;
      }

      if (selectedStatus !== 'ALL') {
        const isCongested = (event.status === 'CONGESTED' || (event.status as string) === 'ACTIVE') && !event.resolved_at;
        if (selectedStatus === 'ACTIVE' && !isCongested) return false;
        if (selectedStatus === 'RESOLVED' && isCongested) return false;
      }

      if (timeRange !== 'ALL') {
        const eventTs = typeof event.timestamp === 'number' ? event.timestamp : new Date(event.timestamp).getTime() / 1000;
        if (timeRange === '15M' && nowSec - eventTs > 15 * 60) return false;
        if (timeRange === '1H' && nowSec - eventTs > 60 * 60) return false;
        if (timeRange === '24H' && nowSec - eventTs > 24 * 60 * 60) return false;
      }

      return true;
    });
  }, [history, selectedIntersection, selectedStatus, timeRange]);

  const handleResetFilters = () => {
    setSelectedIntersection('ALL');
    setSelectedStatus('ALL');
    setTimeRange('ALL');
  };

  return (
    <div className="flex flex-col gap-gutter-lg">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-gutter-md bg-surface-container/50 backdrop-blur-xl border border-on-surface/15 glass-card rounded-lg p-gutter-lg">
        <div>
          <h2 className="font-headline text-headline-lg text-on-surface flex items-center gap-gutter-sm">
            <span className="inline-flex items-center justify-center w-9 h-9 rounded-DEFAULT bg-status-medium/15 border border-status-medium/30 text-status-medium-text">
              <ShieldAlert size={18} aria-hidden="true" />
            </span>
            Congestion Alerts History
          </h2>
          <p className="font-body text-label-sm text-on-surface-variant mt-1">
            Historical record of bottleneck events, threshold breaches, and manual resolutions
          </p>
        </div>

        <button
          onClick={loadHistory}
          className="inline-flex items-center justify-center gap-2 min-h-[44px] bg-surface-container-high/70 hover:bg-surface-container-highest text-on-surface font-label text-label-sm px-gutter-md rounded-DEFAULT border border-on-surface/15 transition-colors cursor-pointer"
        >
          <RotateCcw size={14} aria-hidden="true" />
          Refresh History
        </button>
      </div>

      {/* Filter Toolbar */}
      <Card
        title="Filter Alerts"
        subtitle="Search and refine alert records by location, resolution state, and timeframe"
        icon={<Filter size={18} />}
      >
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-gutter-md mt-2">
          <div>
            <label htmlFor="alert-location-filter" className="block font-label text-label-sm text-on-surface-variant uppercase tracking-wider mb-1.5">
              Location / Junction
            </label>
            <select
              id="alert-location-filter"
              value={selectedIntersection}
              onChange={(e) => setSelectedIntersection(e.target.value)}
              className="w-full min-h-[44px] bg-surface-container-low/80 border border-outline-variant text-on-surface text-body-md rounded-DEFAULT px-3 py-2 focus:outline-none focus:border-primary transition-colors"
            >
              <option value="ALL">All Intersections & Lanes</option>
              <option value="junctionA">Intersection A (Northwest)</option>
              <option value="junctionB">Intersection B (Northeast)</option>
              <option value="junctionC">Intersection C (Southeast)</option>
              <option value="junctionD">Intersection D (Southwest)</option>
            </select>
          </div>

          <div>
            <label htmlFor="alert-status-filter" className="block font-label text-label-sm text-on-surface-variant uppercase tracking-wider mb-1.5">
              Alert Status
            </label>
            <select
              id="alert-status-filter"
              value={selectedStatus}
              onChange={(e) => setSelectedStatus(e.target.value)}
              className="w-full min-h-[44px] bg-surface-container-low/80 border border-outline-variant text-on-surface text-body-md rounded-DEFAULT px-3 py-2 focus:outline-none focus:border-primary transition-colors"
            >
              <option value="ALL">All States (Active & Resolved)</option>
              <option value="ACTIVE">Active Congestion Only</option>
              <option value="RESOLVED">Resolved Events Only</option>
            </select>
          </div>

          <div>
            <label htmlFor="alert-time-filter" className="block font-label text-label-sm text-on-surface-variant uppercase tracking-wider mb-1.5">
              Timeframe
            </label>
            <select
              id="alert-time-filter"
              value={timeRange}
              onChange={(e) => setTimeRange(e.target.value)}
              className="w-full min-h-[44px] bg-surface-container-low/80 border border-outline-variant text-on-surface text-body-md rounded-DEFAULT px-3 py-2 focus:outline-none focus:border-primary transition-colors"
            >
              <option value="ALL">All Time</option>
              <option value="15M">Last 15 minutes</option>
              <option value="1H">Last 1 hour</option>
              <option value="24H">Last 24 hours</option>
            </select>
          </div>
        </div>

        <div className="flex justify-end mt-gutter-md pt-3 border-t border-outline-variant/60">
          <button
            onClick={handleResetFilters}
            className="min-h-[44px] px-3 rounded-DEFAULT text-label-sm font-label text-on-surface-variant hover:text-on-surface hover:bg-on-surface/10 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <RotateCcw size={13} aria-hidden="true" />
            Reset Filters
          </button>
        </div>
      </Card>

      {/* History Table Card */}
      <Card
        title={`Alert Records (${filteredHistory.length})`}
        subtitle="Chronological log of detected bottlenecks"
        icon={<AlertTriangle size={18} className="text-status-high-text" />}
      >
        {loading ? (
          <div className="flex py-16 justify-center">
            <LoadingSpinner size="lg" />
          </div>
        ) : filteredHistory.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-on-surface-variant">
            <CheckCircle className="h-10 w-10 text-status-low mb-3" aria-hidden="true" />
            <p className="text-title-md text-on-surface">No alert records match filters</p>
            <p className="text-label-sm text-on-surface-variant mt-1">Try resetting your filters or adjusting the timeframe.</p>
          </div>
        ) : (
          <div className="overflow-x-auto mt-2">
            <table className="w-full text-left border-collapse text-label-sm">
              <thead>
                <tr className="border-b border-on-surface/15 text-on-surface-variant font-semibold uppercase tracking-wider">
                  <th className="py-3 px-4">Event ID</th>
                  <th className="py-3 px-4">Location / Lane</th>
                  <th className="py-3 px-4">Approach</th>
                  <th className="py-3 px-4">Density Reading</th>
                  <th className="py-3 px-4 text-center">Status</th>
                  <th className="py-3 px-4">Detected At</th>
                  <th className="py-3 px-4">Resolved At</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-on-surface/10 text-on-surface">
                {filteredHistory.map((event, idx) => {
                  const isActive = (event.status === 'CONGESTED' || (event.status as string) === 'ACTIVE') && !event.resolved_at;
                  const displayId = event.id ? event.id.substring(0, 18) : `evt-${idx}`;

                  return (
                    <tr key={event.id || `${event.intersection_id}-${idx}`} className="hover:bg-on-surface/5 transition-colors">
                      <td className="py-3.5 px-4 font-mono text-on-surface-variant" title={event.id}>
                        {displayId}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-on-surface flex items-center gap-1.5">
                          <MapPin size={13} className="text-primary shrink-0" aria-hidden="true" />
                          {getJunctionName(event.intersection_id)}
                        </div>
                        <div className="text-label-sm text-on-surface-variant font-mono mt-0.5">{event.intersection_id}</div>
                      </td>
                      <td className="py-3.5 px-4">
                        {event.direction ? (
                          <span className="inline-block px-2 py-0.5 rounded-full text-label-sm font-semibold bg-status-medium/20 text-status-medium-text border border-status-medium/35">
                            {event.direction} Bound
                          </span>
                        ) : (
                          <span className="text-on-surface-variant">—</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 font-mono tabular-nums">
                        <span className={isActive ? 'text-status-high-text font-bold' : 'text-on-surface'}>
                          {event.density_value.toFixed(1)} veh/km
                        </span>
                        <span className="text-on-surface-variant block font-sans">Thresh: {event.threshold}</span>
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        <Badge
                          label={isActive ? 'CONGESTED' : 'RESOLVED'}
                          variant={isActive ? 'danger' : 'success'}
                          size="sm"
                        />
                      </td>
                      <td className="py-3.5 px-4 font-mono text-on-surface-variant whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <Clock size={13} aria-hidden="true" />
                          {formatDateTime(event.timestamp)}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 font-mono text-on-surface-variant whitespace-nowrap">
                        {event.resolved_at ? (
                          formatDateTime(event.resolved_at)
                        ) : (
                          <span className="text-status-high-text font-sans font-semibold">Still Active</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
