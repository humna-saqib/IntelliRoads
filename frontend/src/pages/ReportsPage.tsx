import React, { useEffect, useRef, useState } from 'react';
import { useTraffic } from '../context/TrafficContext';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { fetchPerformance, fetchPerformanceHistory, fetchDensityHistory, fetchJunctionLoad, fetchControllerMode, fetchActiveModel } from '../services/api';
import { junctionName } from '../utils/junctions';
import type { PerformanceResponse, PerformanceSnapshot, DensityReading, JunctionLoad } from '../types/traffic';
import Card from '../components/ui/Card';
import Badge from '../components/ui/Badge';
import LoadingSpinner from '../components/ui/LoadingSpinner';
import {
  FileText,
  Download,
  TrendingUp,
  Clock,
  Shuffle,
  Layers,
  Activity,
  CheckCircle2,
  FileType,
  ChevronDown,
  ChevronRight,
  Database,
  BarChart2
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  LineChart,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend
} from 'recharts';

export default function ReportsPage() {
  const [timeWindow, setTimeWindow] = useState<number>(30);
  const [loading, setLoading] = useState<boolean>(true);
  const [perfData, setPerfData] = useState<PerformanceResponse | null>(null);

  const [junctionLoad, setJunctionLoad] = useState<JunctionLoad[] | null>(null);
  const [junctionError, setJunctionError] = useState<boolean>(false);
  const [aiStatus, setAiStatus] = useState<string>('Checking...');
  const activeWindow = useRef(timeWindow);
  activeWindow.current = timeWindow;
  const { kpis } = useTraffic();

  // Raw tick history panel state
  const [historyOpen, setHistoryOpen] = useState<boolean>(false);
  const [historyTab, setHistoryTab] = useState<'performance' | 'density'>('performance');
  const [historyLoading, setHistoryLoading] = useState<boolean>(false);
  const [perfHistory, setPerfHistory] = useState<PerformanceSnapshot[]>([]);
  const [densityHistory, setDensityHistory] = useState<DensityReading[]>([]);
  // Density history filters
  const [densityLaneFilter, setDensityLaneFilter] = useState<string>('');
  const [densityLevelFilter, setDensityLevelFilter] = useState<string>('ALL');
  const [densityLimit, setDensityLimit] = useState<number>(50);
  // Performance history filters
  const [perfLimit, setPerfLimit] = useState<number>(50);

  const loadData = async () => {
    try {
      const data = await fetchPerformance(timeWindow);
      setPerfData(data);
      setLoading(false);
    } catch (err) {
      console.error('Failed to fetch performance data:', err);
      setLoading(false);
    }
  };

  const loadJunctionLoad = async () => {
    try {
      const rows = await fetchJunctionLoad(timeWindow);
      if (activeWindow.current !== timeWindow) return; // answer for an old window
      setJunctionLoad(rows);
      setJunctionError(false);
    } catch (err) {
      if (activeWindow.current !== timeWindow) return;
      console.error('Failed to fetch junction data:', err);
      setJunctionError(true);
    }
  };

  const loadAiStatus = async () => {
    try {
      const { mode } = await fetchControllerMode();
      if (mode !== 'DQN') {
        setAiStatus('Rule based (AI off)');
        return;
      }
      const { model } = await fetchActiveModel();
      setAiStatus(model.startsWith('legacy') ? 'AI on (old demo model)' : 'AI on (DDQN model)');
    } catch (err) {
      console.error('Failed to fetch AI status:', err);
      setAiStatus('Not available');
    }
  };

  const loadHistoryData = async () => {
    setHistoryLoading(true);
    try {
      if (historyTab === 'performance') {
        const data = await fetchPerformanceHistory({ limit: perfLimit });
        setPerfHistory(data);
      } else {
        const params: any = { limit: densityLimit };
        if (densityLaneFilter.trim()) params.lane_id = densityLaneFilter.trim();
        if (densityLevelFilter !== 'ALL') params.level = densityLevelFilter;
        const data = await fetchDensityHistory(params);
        setDensityHistory(data);
      }
    } catch (err) {
      console.error('Failed to fetch history data:', err);
    } finally {
      setHistoryLoading(false);
    }
  };

  useEffect(() => {
    setJunctionLoad(null);
    const refresh = () => {
      loadData();
      loadJunctionLoad();
      loadAiStatus();
    };
    refresh();
    const id = setInterval(refresh, 5000);
    return () => clearInterval(id);
  }, [timeWindow]);

  useEffect(() => {
    if (historyOpen) {
      loadHistoryData();
    }
  }, [historyOpen, historyTab, densityLaneFilter, densityLevelFilter, densityLimit, perfLimit]);

  const handleExportCSV = () => {
    if (!perfData || perfData.per_minute.length === 0) return;

    const headers = [
      'Period',
      'Sample Count',
      'Avg Waiting Time (s)',
      'Avg Queue Length',
      'Avg Occupancy (%)',
      'Total Throughput',
      'Total Congestion Events',
      'Total Emergency Activations',
      'Total Signal Decisions',
      'Avg Controller Response Time (ms)',
      'Avg Tick Processing Time (ms)'
    ];

    const rows = perfData.per_minute.map(item => [
      item.period_label,
      item.sample_count,
      item.avg_waiting_time,
      item.avg_queue_length,
      item.avg_occupancy,
      item.total_throughput,
      item.total_congestion_events,
      item.total_emergency_activations,
      item.total_signal_decisions,
      item.avg_controller_response_time_ms,
      item.avg_tick_processing_time_ms
    ]);

    const csvContent = "data:text/csv;charset=utf-8,"
      + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `intelliroads_performance_report_${timeWindow}m.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleExportPDF = () => {
    if (!perfData || perfData.per_minute.length === 0) return;

    const doc = new jsPDF();

    doc.setFontSize(18);
    doc.setTextColor(30, 41, 59);
    doc.text("IntelliRoads - Performance Report", 14, 20);

    doc.setFontSize(10);
    doc.setTextColor(100, 116, 139);
    doc.text(`Generated: ${new Date().toLocaleString()} | Window: Last ${timeWindow} mins`, 14, 27);

    doc.setFontSize(12);
    doc.setTextColor(15, 23, 42);
    doc.text("System Overview Summary", 14, 38);

    const summaryData = [
      ["Avg Waiting Time", perfData.simulation_summary ? `${perfData.simulation_summary.avg_waiting_time.toFixed(1)}s` : `${perfData.current?.avg_waiting_time.toFixed(1) || '0'}s`],
      ["Avg Queue Length", perfData.simulation_summary ? perfData.simulation_summary.avg_queue_length.toFixed(1) : `${perfData.current?.avg_queue_length.toFixed(1) || '0'}`],
      ["Avg Occupancy", perfData.simulation_summary ? `${perfData.simulation_summary.avg_occupancy.toFixed(1)}%` : `${perfData.current?.avg_occupancy.toFixed(1) || '0'}%`],
      ["Total Throughput", `${perfData.simulation_summary ? perfData.simulation_summary.total_throughput : perfData.current?.throughput_total || 0}`],
    ];

    autoTable(doc, {
      startY: 42,
      head: [["Metric", "Value"]],
      body: summaryData,
      theme: 'grid',
      headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255] },
    });

    const finalY = (doc as any).lastAutoTable ? (doc as any).lastAutoTable.finalY + 10 : 90;
    doc.setFontSize(12);
    doc.setTextColor(15, 23, 42);
    doc.text("Per-Minute Performance Breakdown", 14, finalY);

    const headers = [
      'Period',
      'Samples',
      'Wait Time (s)',
      'Queue Len',
      'Occupancy (%)',
      'Throughput',
      'Congestions',
      'Emergencies',
      'Decisions'
    ];

    const rows = perfData.per_minute.map(item => [
      item.period_label.replace('minute_', 'Min '),
      item.sample_count,
      item.avg_waiting_time.toFixed(1),
      item.avg_queue_length.toFixed(1),
      `${item.avg_occupancy.toFixed(1)}%`,
      item.total_throughput,
      item.total_congestion_events,
      item.total_emergency_activations,
      item.total_signal_decisions
    ]);

    autoTable(doc, {
      startY: finalY + 4,
      head: [headers],
      body: rows,
      theme: 'striped',
      headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontSize: 8 },
      bodyStyles: { fontSize: 8 },
    });

    doc.save(`intelliroads_performance_report_${timeWindow}m.pdf`);
  };

  if (loading && !perfData) {
    return (
      <div className="flex h-[80vh] items-center justify-center">
        <LoadingSpinner size="lg" />
      </div>
    );
  }

  const current = perfData?.current;
  const summary = perfData?.simulation_summary;
  const perMinute = perfData?.per_minute || [];

  const chartData = [...perMinute].reverse().map(item => ({
    name: item.period_label.replace('minute_', 'Min '),
    'Wait Time (s)': item.avg_waiting_time,
    'Queue Length': item.avg_queue_length,
    'Occupancy (%)': item.avg_occupancy,
    'Throughput': item.total_throughput,
    'Controller Latency (ms)': item.avg_controller_response_time_ms,
    'Processing Time (ms)': item.avg_tick_processing_time_ms
  }));

  const tooltipStyle = {
    backgroundColor: 'rgba(28, 31, 35, 0.92)',
    border: '1px solid rgba(244, 244, 245, 0.15)',
    borderRadius: '12px',
    color: '#F4F4F5',
    fontSize: '12px',
  };

  return (
    <div className="flex flex-col gap-gutter-lg">
      {/* Header and Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-gutter-md bg-surface-container/50 backdrop-blur-xl border border-on-surface/15 glass-card rounded-lg p-gutter-lg">
        <div>
          <h2 className="font-headline text-headline-lg text-on-surface">Reports & Insights</h2>
          <p className="font-body text-label-sm text-on-surface-variant mt-1">Detailed performance analysis and AI baseline metrics</p>
        </div>

        <div className="flex flex-wrap items-center gap-gutter-sm">
          <select
            aria-label="Report time window"
            value={timeWindow}
            onChange={(e) => setTimeWindow(Number(e.target.value))}
            className="min-h-[44px] bg-surface-container-low/80 border border-outline-variant text-on-surface text-label-sm rounded-DEFAULT px-3 py-2 focus:outline-none focus:border-primary transition-colors"
          >
            <option value={10}>Last 10 minutes</option>
            <option value={30}>Last 30 minutes</option>
            <option value={60}>Last 60 minutes</option>
            <option value={120}>Last 120 minutes</option>
          </select>

          <button
            onClick={handleExportCSV}
            disabled={chartData.length === 0}
            className="inline-flex items-center gap-2 min-h-[44px] bg-primary hover:bg-accent-soft disabled:opacity-50 text-on-primary font-label text-label-sm px-gutter-md rounded-DEFAULT transition-colors duration-state-change cursor-pointer"
          >
            <Download size={14} aria-hidden="true" />
            Export CSV
          </button>

          <button
            onClick={handleExportPDF}
            disabled={chartData.length === 0}
            className="inline-flex items-center gap-2 min-h-[44px] bg-surface-container-high/70 hover:bg-surface-container-highest border border-on-surface/15 disabled:opacity-50 text-on-surface font-label text-label-sm px-gutter-md rounded-DEFAULT transition-colors duration-state-change cursor-pointer"
          >
            <FileType size={14} className="text-status-high-text" aria-hidden="true" />
            Export PDF
          </button>
        </div>
      </div>

      {/* Aggregate Overview Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-gutter-md">
        <div className="bg-surface-container/50 backdrop-blur-xl border border-on-surface/15 glass-card p-gutter-md rounded-lg">
          <div className="flex items-center justify-between">
            <span className="font-label text-label-sm text-on-surface-variant">Avg Waiting Time</span>
            <span className="inline-flex items-center justify-center w-9 h-9 rounded-DEFAULT bg-primary-container/60 border border-primary/30 text-primary">
              <Clock size={16} aria-hidden="true" />
            </span>
          </div>
          <p className="font-display text-display-lg text-status-low-text tabular-nums mt-2">
            {summary ? `${summary.avg_waiting_time.toFixed(1)}s` : (current ? `${current.avg_waiting_time.toFixed(1)}s` : '0.0s')}
          </p>
          <p className="font-body text-label-sm text-on-surface-variant mt-1">Mean wait time per vehicle</p>
        </div>

        <div className="bg-surface-container/50 backdrop-blur-xl border border-on-surface/15 glass-card p-gutter-md rounded-lg">
          <div className="flex items-center justify-between">
            <span className="font-label text-label-sm text-on-surface-variant">Avg Queue Length</span>
            <span className="inline-flex items-center justify-center w-9 h-9 rounded-DEFAULT bg-primary-container/60 border border-primary/30 text-primary">
              <Layers size={16} aria-hidden="true" />
            </span>
          </div>
          <p className="font-display text-display-lg text-accent-soft tabular-nums mt-2">
            {summary ? summary.avg_queue_length.toFixed(1) : (current ? current.avg_queue_length.toFixed(1) : '0.0')}
          </p>
          <p className="font-body text-label-sm text-on-surface-variant mt-1">Average vehicles queued per lane</p>
        </div>

        <div className="bg-surface-container/50 backdrop-blur-xl border border-on-surface/15 glass-card p-gutter-md rounded-lg">
          <div className="flex items-center justify-between">
            <span className="font-label text-label-sm text-on-surface-variant">Avg Occupancy</span>
            <span className="inline-flex items-center justify-center w-9 h-9 rounded-DEFAULT bg-primary-container/60 border border-primary/30 text-primary">
              <Shuffle size={16} aria-hidden="true" />
            </span>
          </div>
          <p className="font-display text-display-lg text-on-surface tabular-nums mt-2">
            {summary ? `${summary.avg_occupancy.toFixed(1)}%` : (current ? `${current.avg_occupancy.toFixed(1)}%` : '0.0%')}
          </p>
          <p className="font-body text-label-sm text-on-surface-variant mt-1">Lanes physical space utilized</p>
        </div>

        <div className="bg-surface-container/50 backdrop-blur-xl border border-on-surface/15 glass-card p-gutter-md rounded-lg">
          <div className="flex items-center justify-between">
            <span className="font-label text-label-sm text-on-surface-variant">Total Throughput</span>
            <span className="inline-flex items-center justify-center w-9 h-9 rounded-DEFAULT bg-primary-container/60 border border-primary/30 text-primary">
              <TrendingUp size={16} aria-hidden="true" />
            </span>
          </div>
          <p className="font-display text-display-lg text-primary tabular-nums mt-2">
            {summary ? summary.total_throughput : (current ? current.throughput_total : '0')}
          </p>
          <p className="font-body text-label-sm text-on-surface-variant mt-1">Vehicles cleared from grid</p>
        </div>
      </div>

      {/* Main Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-gutter-md">
        <Card
          title="Vehicle Queue & Wait Time"
          subtitle="Correlation between wait times and queue sizes"
          icon={<Clock size={18} />}
        >
          <div className="h-[280px] w-full mt-2">
            {chartData.length === 0 ? (
              <div className="flex items-center justify-center h-full text-on-surface-variant text-body-md">
                No historic performance logs stored yet...
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData} margin={{ top: 10, right: 10, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(244, 244, 245, 0.1)" vertical={false} />
                  <XAxis dataKey="name" stroke="#A1A1AA" fontSize={12} tickLine={false} axisLine={{ stroke: '#3F3F46' }} />
                  <YAxis stroke="#A1A1AA" fontSize={12} tickLine={false} axisLine={{ stroke: '#3F3F46' }} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '10px', color: '#A1A1AA' }} />
                  <Line type="monotone" dataKey="Wait Time (s)" stroke="#34D399" strokeWidth={2} activeDot={{ r: 6 }} />
                  <Line type="monotone" dataKey="Queue Length" stroke="#F59E0B" strokeWidth={2} />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </Card>

        <Card
          title="Throughput & Space Utilization"
          subtitle="Completed trips vs physical lane occupancy"
          icon={<TrendingUp size={18} />}
        >
          <div className="h-[280px] w-full mt-2">
            {chartData.length === 0 ? (
              <div className="flex items-center justify-center h-full text-on-surface-variant text-body-md">
                No historic performance logs stored yet...
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 10, right: 10, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(244, 244, 245, 0.1)" vertical={false} />
                  <XAxis dataKey="name" stroke="#A1A1AA" fontSize={12} tickLine={false} axisLine={{ stroke: '#3F3F46' }} />
                  <YAxis stroke="#A1A1AA" fontSize={12} tickLine={false} axisLine={{ stroke: '#3F3F46' }} />
                  <Tooltip contentStyle={tooltipStyle} cursor={{ fill: 'rgba(244, 244, 245, 0.05)' }} />
                  <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '10px', color: '#A1A1AA' }} />
                  <Bar dataKey="Throughput" fill="#34D399" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="Occupancy (%)" fill="#6EE7B7" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </Card>
      </div>

      {/* Latency and System Load Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-gutter-md">
        <Card
          title="Optimization Response Time"
          subtitle="AI control pipeline latency per tick"
          icon={<Activity size={18} />}
          className="lg:col-span-2"
        >
          <div className="h-[220px] w-full mt-2">
            {chartData.length === 0 ? (
              <div className="flex items-center justify-center h-full text-on-surface-variant text-body-md">
                No latency history recorded...
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData} margin={{ top: 10, right: 10, left: -16, bottom: 0 }}>
                  <defs>
                    <linearGradient id="latencyGlow" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#34D399" stopOpacity={0.4} />
                      <stop offset="95%" stopColor="#34D399" stopOpacity={0.0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(244, 244, 245, 0.1)" vertical={false} />
                  <XAxis dataKey="name" stroke="#A1A1AA" fontSize={12} tickLine={false} axisLine={{ stroke: '#3F3F46' }} />
                  <YAxis stroke="#A1A1AA" fontSize={12} tickLine={false} axisLine={{ stroke: '#3F3F46' }} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Legend wrapperStyle={{ fontSize: '12px', color: '#A1A1AA' }} />
                  <Area type="monotone" dataKey="Controller Latency (ms)" stroke="#34D399" strokeWidth={2} fillOpacity={1} fill="url(#latencyGlow)" />
                  <Area type="monotone" dataKey="Processing Time (ms)" stroke="#F59E0B" strokeWidth={1.5} fillOpacity={0} />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </Card>

        {/* Optimization Statistics */}
        <Card
          title="System Optimization Event Logs"
          subtitle="Aggregated system events & adaptations"
          icon={<FileText size={18} />}
        >
          <div className="space-y-4 mt-2">
            <div className="flex items-center justify-between border-b border-outline-variant/60 pb-2.5">
              <span className="text-label-sm text-on-surface-variant">Total Signal Adaptations</span>
              <span className="text-title-md text-on-surface font-mono tabular-nums">
                {summary ? summary.total_signal_decisions : (current ? current.signal_decision_frequency : '0')}
              </span>
            </div>

            <div className="flex items-center justify-between border-b border-outline-variant/60 pb-2.5">
              <span className="text-label-sm text-on-surface-variant">Emergency Priority Overrides</span>
              <span className="text-title-md text-on-surface font-mono tabular-nums flex items-center gap-2">
                <Badge label="Active Priority" variant="info" size="sm" />
                {summary ? summary.total_emergency_activations : (current ? current.emergency_priority_activations : '0')}
              </span>
            </div>

            <div className="flex items-center justify-between border-b border-outline-variant/60 pb-2.5">
              <span className="text-label-sm text-on-surface-variant">Congestion Events Triggered</span>
              <span className="text-title-md text-on-surface font-mono tabular-nums">
                {summary ? summary.total_congestion_events : (current ? current.congestion_event_count : '0')}
              </span>
            </div>

            <div className="flex items-center justify-between pb-1">
              <span className="text-label-sm text-on-surface-variant">AI Model Status</span>
              <span className="text-label-lg text-primary flex items-center gap-1.5">
                <CheckCircle2 size={15} aria-hidden="true" />
                {aiStatus}
              </span>
            </div>
          </div>
        </Card>
      </div>

      {/* Measured load per junction */}
      <Card
        title="Junction Load"
        subtitle={`Last ${timeWindow} minutes${kpis?.data_source === 'MOCK' ? ' · Demo data, not from the simulator' : ''}`}
        icon={<Layers size={18} />}
      >
        {junctionError ? (
          <p role="alert" className="mt-2 text-body-md text-status-high-text">
            Could not load junction data. Retrying.
          </p>
        ) : junctionLoad === null ? (
          <p className="mt-2 text-body-md text-on-surface-variant">Loading junction data...</p>
        ) : junctionLoad.length === 0 ? (
          <p className="mt-2 text-body-md text-on-surface-variant">No readings in this time window.</p>
        ) : (
          <div className="overflow-x-auto mt-2">
            <table className="w-full text-left border-collapse text-label-sm">
              <thead>
                <tr className="border-b border-on-surface/15 text-on-surface-variant font-semibold uppercase sm:tracking-wider">
                  <th className="py-3 px-1 sm:px-4">Junction</th>
                  <th className="py-3 px-1 sm:px-4 text-right">Wait<span className="hidden sm:inline"> Avg</span> (s)</th>
                  <th className="py-3 px-1 sm:px-4 text-right">Queued<span className="hidden sm:inline"> Vehicles (Avg)</span></th>
                  <th className="py-3 px-1 sm:px-4 text-right">Density<span className="hidden sm:inline"> Avg (veh/km)</span><span className="block normal-case sm:hidden">veh/km</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-on-surface/10 text-on-surface">
                {junctionLoad.map((row) => (
                  <tr key={row.junction_id} className="hover:bg-on-surface/5 transition-colors">
                    <td className="py-3.5 px-1 sm:px-4">{junctionName(row.junction_id)}</td>
                    <td className="py-3.5 px-1 sm:px-4 text-right font-mono tabular-nums">{row.avg_waiting_time.toFixed(1)}</td>
                    <td className="py-3.5 px-1 sm:px-4 text-right font-mono tabular-nums">{row.avg_queue_length.toFixed(1)}</td>
                    <td className="py-3.5 px-1 sm:px-4 text-right font-mono tabular-nums">{row.avg_density.toFixed(1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Raw Tick History – collapsible panel */}
      <div className="bg-surface-container/50 backdrop-blur-xl border border-on-surface/15 glass-card rounded-lg overflow-hidden">
        <button
          id="raw-tick-history-toggle"
          onClick={() => setHistoryOpen(!historyOpen)}
          className="w-full min-h-[56px] flex items-center justify-between px-gutter-lg py-gutter-md hover:bg-on-surface/5 transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-gutter-sm">
            <span className="inline-flex items-center justify-center w-8 h-8 rounded-DEFAULT bg-primary-container/60 border border-primary/30 text-primary">
              <Database size={16} aria-hidden="true" />
            </span>
            <div className="text-left">
              <p className="font-headline text-title-md text-on-surface">Raw Tick History</p>
              <p className="font-body text-label-sm text-on-surface-variant mt-0.5">Per-tick performance snapshots &amp; per-lane density readings from SQLite</p>
            </div>
          </div>
          <span className="text-on-surface-variant">
            {historyOpen ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
          </span>
        </button>

        {historyOpen && (
          <div className="px-gutter-lg pb-gutter-lg">
            {/* Tab switcher */}
            <div className="flex flex-wrap gap-gutter-sm mb-gutter-md border-b border-outline-variant/60 pb-3">
              <button
                id="history-tab-performance"
                onClick={() => setHistoryTab('performance')}
                className={`inline-flex items-center gap-1.5 min-h-[44px] text-label-sm font-label px-gutter-md rounded-DEFAULT border transition-colors cursor-pointer ${
                  historyTab === 'performance'
                    ? 'bg-primary/15 border-primary/35 text-primary'
                    : 'border-transparent text-on-surface-variant hover:text-on-surface hover:bg-on-surface/10'
                }`}
              >
                <Activity size={14} aria-hidden="true" />
                Performance Ticks
              </button>
              <button
                id="history-tab-density"
                onClick={() => setHistoryTab('density')}
                className={`inline-flex items-center gap-1.5 min-h-[44px] text-label-sm font-label px-gutter-md rounded-DEFAULT border transition-colors cursor-pointer ${
                  historyTab === 'density'
                    ? 'bg-primary/15 border-primary/35 text-primary'
                    : 'border-transparent text-on-surface-variant hover:text-on-surface hover:bg-on-surface/10'
                }`}
              >
                <BarChart2 size={14} aria-hidden="true" />
                Density Readings
              </button>
            </div>

            {/* Performance history tab */}
            {historyTab === 'performance' && (
              <div>
                <div className="flex flex-wrap items-center gap-gutter-sm mb-gutter-md">
                  <label htmlFor="perf-history-limit" className="font-label text-label-sm text-on-surface-variant uppercase tracking-wider">Limit</label>
                  <select
                    id="perf-history-limit"
                    value={perfLimit}
                    onChange={(e) => setPerfLimit(Number(e.target.value))}
                    className="min-h-[44px] bg-surface-container-low/80 border border-outline-variant text-on-surface text-label-sm rounded-DEFAULT px-3 py-1.5 focus:outline-none focus:border-primary transition-colors"
                  >
                    <option value={25}>25 rows</option>
                    <option value={50}>50 rows</option>
                    <option value={100}>100 rows</option>
                    <option value={200}>200 rows</option>
                  </select>
                  <button
                    id="perf-history-refresh"
                    onClick={loadHistoryData}
                    className="ml-auto min-h-[44px] text-label-sm font-label text-on-surface bg-surface-container-high/70 hover:bg-surface-container-highest border border-on-surface/15 px-gutter-md rounded-DEFAULT transition-colors cursor-pointer"
                  >
                    Refresh
                  </button>
                </div>

                {historyLoading ? (
                  <div className="flex justify-center py-10"><LoadingSpinner size="md" /></div>
                ) : perfHistory.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-10 text-on-surface-variant">
                    <Activity className="h-8 w-8 text-on-surface-variant mb-2" aria-hidden="true" />
                    <p className="text-body-md">No performance tick data yet — start the simulation.</p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-label-sm">
                      <thead>
                        <tr className="border-b border-on-surface/15 text-on-surface-variant font-semibold uppercase tracking-wider">
                          <th className="py-2.5 px-3">Timestamp</th>
                          <th className="py-2.5 px-3">Sim Time (s)</th>
                          <th className="py-2.5 px-3">Wait (s)</th>
                          <th className="py-2.5 px-3">Queue</th>
                          <th className="py-2.5 px-3">Occupancy (%)</th>
                          <th className="py-2.5 px-3">Throughput (total)</th>
                          <th className="py-2.5 px-3">Congestion Events</th>
                          <th className="py-2.5 px-3">Controller (ms)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-on-surface/10 text-on-surface">
                        {perfHistory.map((row, idx) => (
                          <tr key={idx} className="hover:bg-on-surface/5 transition-colors">
                            <td className="py-2.5 px-3 font-mono text-on-surface-variant">
                              {new Date(row.timestamp * 1000).toLocaleTimeString()}
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums">{row.sim_time.toFixed(1)}</td>
                            <td className="py-2.5 px-3 font-mono tabular-nums">{row.avg_waiting_time.toFixed(2)}</td>
                            <td className="py-2.5 px-3 font-mono tabular-nums">{row.avg_queue_length.toFixed(2)}</td>
                            <td className="py-2.5 px-3 font-mono tabular-nums">{row.avg_occupancy.toFixed(2)}</td>
                            <td className="py-2.5 px-3 font-mono tabular-nums">{row.throughput_total}</td>
                            <td className="py-2.5 px-3 font-mono tabular-nums">{row.congestion_event_count}</td>
                            <td className="py-2.5 px-3 font-mono tabular-nums">{row.controller_response_time_ms.toFixed(2)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* Density history tab */}
            {historyTab === 'density' && (
              <div>
                <div className="flex flex-wrap items-end gap-gutter-sm mb-gutter-md">
                  <div>
                    <label htmlFor="density-history-lane-filter" className="block font-label text-label-sm text-on-surface-variant uppercase tracking-wider mb-1">Lane ID</label>
                    <input
                      id="density-history-lane-filter"
                      type="text"
                      placeholder="e.g. lane_A_west_in"
                      value={densityLaneFilter}
                      onChange={(e) => setDensityLaneFilter(e.target.value)}
                      className="min-h-[44px] bg-surface-container-low/80 border border-outline-variant text-on-surface placeholder-on-surface-variant/60 text-label-sm rounded-DEFAULT px-3 py-1.5 focus:outline-none focus:border-primary transition-colors w-44"
                    />
                  </div>
                  <div>
                    <label htmlFor="density-history-level-filter" className="block font-label text-label-sm text-on-surface-variant uppercase tracking-wider mb-1">Level</label>
                    <select
                      id="density-history-level-filter"
                      value={densityLevelFilter}
                      onChange={(e) => setDensityLevelFilter(e.target.value)}
                      className="min-h-[44px] bg-surface-container-low/80 border border-outline-variant text-on-surface text-label-sm rounded-DEFAULT px-3 py-1.5 focus:outline-none focus:border-primary transition-colors"
                    >
                      <option value="ALL">All Levels</option>
                      <option value="LOW">LOW</option>
                      <option value="MEDIUM">MEDIUM</option>
                      <option value="HIGH">HIGH</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="density-history-limit" className="block font-label text-label-sm text-on-surface-variant uppercase tracking-wider mb-1">Limit</label>
                    <select
                      id="density-history-limit"
                      value={densityLimit}
                      onChange={(e) => setDensityLimit(Number(e.target.value))}
                      className="min-h-[44px] bg-surface-container-low/80 border border-outline-variant text-on-surface text-label-sm rounded-DEFAULT px-3 py-1.5 focus:outline-none focus:border-primary transition-colors"
                    >
                      <option value={25}>25 rows</option>
                      <option value={50}>50 rows</option>
                      <option value={100}>100 rows</option>
                      <option value={200}>200 rows</option>
                    </select>
                  </div>
                  <button
                    id="density-history-refresh"
                    onClick={loadHistoryData}
                    className="ml-auto min-h-[44px] text-label-sm font-label text-on-surface bg-surface-container-high/70 hover:bg-surface-container-highest border border-on-surface/15 px-gutter-md rounded-DEFAULT transition-colors cursor-pointer"
                  >
                    Refresh
                  </button>
                </div>

                {historyLoading ? (
                  <div className="flex justify-center py-10"><LoadingSpinner size="md" /></div>
                ) : densityHistory.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-10 text-on-surface-variant">
                    <BarChart2 className="h-8 w-8 text-on-surface-variant mb-2" aria-hidden="true" />
                    <p className="text-body-md">No density history yet — start the simulation or adjust filters.</p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-label-sm">
                      <thead>
                        <tr className="border-b border-on-surface/15 text-on-surface-variant font-semibold uppercase tracking-wider">
                          <th className="py-2.5 px-3">Timestamp</th>
                          <th className="py-2.5 px-3">Sim Time (s)</th>
                          <th className="py-2.5 px-3">Lane ID</th>
                          <th className="py-2.5 px-3">Vehicles</th>
                          <th className="py-2.5 px-3">Density (veh/km)</th>
                          <th className="py-2.5 px-3 text-center">Level</th>
                          <th className="py-2.5 px-3">Queue</th>
                          <th className="py-2.5 px-3">Avg Wait (s)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-on-surface/10 text-on-surface">
                        {densityHistory.map((row, idx) => (
                          <tr key={idx} className="hover:bg-on-surface/5 transition-colors">
                            <td className="py-2.5 px-3 font-mono text-on-surface-variant">
                              {new Date(row.timestamp * 1000).toLocaleTimeString()}
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums">{row.sim_time.toFixed(1)}</td>
                            <td className="py-2.5 px-3 font-mono text-primary">{row.lane_id}</td>
                            <td className="py-2.5 px-3 font-mono tabular-nums">{row.vehicle_count}</td>
                            <td className="py-2.5 px-3 font-mono tabular-nums">{row.density.toFixed(2)}</td>
                            <td className="py-2.5 px-3 text-center">
                              <span className={`inline-block px-2 py-0.5 rounded-full text-label-sm font-semibold ${
                                row.level === 'HIGH'
                                  ? 'bg-status-high/20 text-status-high-text border border-status-high/35'
                                  : row.level === 'MEDIUM'
                                  ? 'bg-status-medium/20 text-status-medium-text border border-status-medium/35'
                                  : 'bg-status-low/20 text-status-low-text border border-status-low/35'
                              }`}>
                                {row.level}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums">{row.queue_length}</td>
                            <td className="py-2.5 px-3 font-mono tabular-nums">{row.avg_waiting_time.toFixed(2)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
