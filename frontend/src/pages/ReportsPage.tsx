import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTraffic } from '../context/TrafficContext';
import { fetchPerformance, fetchPerformanceHistory, fetchDensityHistory, fetchJunctionLoad, fetchControllerMode, fetchActiveModel } from '../services/api';
import { useDrawOnce } from '../hooks/useDrawOnce';
import Collapse from '../components/ui/Collapse';
import { junctionName, JUNCTION_LANES } from '../utils/junctions';
import { laneName } from '../utils/labels';
import type { PerformanceResponse, PerformanceSnapshot, DensityReading, DensityHistoryParams, DensityLevel, JunctionLoad } from '../types/traffic';
import Card from '../components/ui/Card';
import PageHeader from '../components/ui/PageHeader';
import Stats from '../components/ui/Stats';
import StateMessage from '../components/ui/StateMessage';
import { primaryButton, quietButton, field } from '../components/ui/buttons';
import { Download, FileText, ChevronDown, ChevronRight } from 'lucide-react';
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend } from 'recharts';

const tooltipStyle = {
  backgroundColor: 'rgb(var(--surface) / 0.96)',
  border: '1px solid rgb(var(--line))',
  borderRadius: '16px',
  color: 'rgb(var(--ink))',
  fontSize: '14px',
};

const axis = {
  stroke: 'rgb(var(--mut))',
  fontSize: 14,
  tickLine: false,
  axisLine: { stroke: 'rgb(var(--line))' },
};

const LEVEL: Record<DensityLevel, { word: string; tone: string }> = {
  LOW: { word: 'Low', tone: 'text-status-low-text' },
  MEDIUM: { word: 'Medium', tone: 'text-status-medium-text' },
  HIGH: { word: 'High', tone: 'text-status-high-text' },
};

const cell = 'whitespace-nowrap px-gutter-md py-gutter-sm tabular-nums';

/** One chart, one unit. */
function Trend({ title, data, lines }: {
  title: string;
  data: Record<string, string | number>[];
  lines: { key: string; colour: string; dash?: string }[];
}) {
  const drawing = useDrawOnce(data.length > 1);
  return (
    <Card title={title} className="min-w-0">
      <div className="h-[240px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="rgb(var(--line) / 0.6)" vertical={false} />
            <XAxis dataKey="name" minTickGap={16} {...axis} />
            <YAxis {...axis} />
            <Tooltip contentStyle={tooltipStyle} />
            {lines.length > 1 && <Legend wrapperStyle={{ fontSize: '14px', color: 'rgb(var(--mut))' }} />}
            {lines.map((l) => (
              <Line key={l.key} isAnimationActive={drawing} animationDuration={450} type="monotone" dataKey={l.key} stroke={l.colour} strokeWidth={2} strokeDasharray={l.dash} />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </Card>
  );
}

/** A table that scrolls inside its own box. */
function ScrollTable({ label, heads, children }: { label: string; heads: string[]; children: ReactNode }) {
  return (
    <div role="region" aria-label={label} tabIndex={0} className="max-h-[480px] overflow-auto rounded-md border border-outline-variant">
      <table className="w-full border-collapse text-left text-label-sm">
        <thead className="sticky top-0 bg-surface-container">
          <tr className="text-on-surface-variant">
            {heads.map((h) => <th key={h} scope="col" className={cell}>{h}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-outline-variant">{children}</tbody>
      </table>
    </div>
  );
}

export default function ReportsPage() {
  const [timeWindow, setTimeWindow] = useState<number>(30);
  const [loading, setLoading] = useState<boolean>(true);
  const [perfData, setPerfData] = useState<PerformanceResponse | null>(null);
  const [perfError, setPerfError] = useState<boolean>(false);
  const [historyError, setHistoryError] = useState<boolean>(false);

  const [junctionLoad, setJunctionLoad] = useState<JunctionLoad[] | null>(null);
  const [junctionError, setJunctionError] = useState<boolean>(false);
  const [aiStatus, setAiStatus] = useState<string>('Checking...');
  const activeWindow = useRef(timeWindow);
  activeWindow.current = timeWindow;
  const { kpis } = useTraffic();
  const historyOpened = useRef(false);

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
      if (activeWindow.current !== timeWindow) return; // answer for an old window
      setPerfData(data);
      setPerfError(false);
      setLoading(false);
    } catch (err) {
      if (activeWindow.current !== timeWindow) return;
      setPerfError(true);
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
    setHistoryError(false);
    try {
      if (historyTab === 'performance') {
        const data = await fetchPerformanceHistory({ limit: perfLimit });
        setPerfHistory(data);
      } else {
        const params: DensityHistoryParams = { limit: densityLimit };
        if (densityLaneFilter.trim()) params.lane_id = densityLaneFilter.trim();
        if (densityLevelFilter !== 'ALL') params.level = densityLevelFilter;
        const data = await fetchDensityHistory(params);
        setDensityHistory(data);
      }
    } catch (err) {
      console.error('Failed to fetch history data:', err);
      setHistoryError(true);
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

  const handleExportPDF = async () => {
    if (!perfData || perfData.per_minute.length === 0) return;

    // The PDF library is large, so it is fetched only when someone exports.
    let jsPDF: typeof import('jspdf').default;
    let autoTable: typeof import('jspdf-autotable').default;
    try {
      [{ default: jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
    } catch {
      window.alert('The PDF export could not be loaded. Reload the page and try again.');
      return;
    }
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

  const current = perfData?.current;
  const summary = perfData?.simulation_summary;
  const perMinute = perfData?.per_minute || [];
  const noExport = perMinute.length === 0;

  // The server already sends the oldest minute first.
  const chartData = perMinute.map(item => ({
    name: item.period_label.replace('minute_', 'Min '),
    'Wait time': item.avg_waiting_time,
    'Queue length': item.avg_queue_length,
    'Occupancy': item.avg_occupancy,
    'Vehicles finished': item.total_throughput,
    'Controller': item.avg_controller_response_time_ms,
    'Whole step': item.avg_tick_processing_time_ms
  }));
  const only = chartData[0];

  const none = 'No data';
  const source = summary ?? current;

  const laneOptions = Array.from(new Set([
    ...Object.values(JUNCTION_LANES).flat(),
    ...densityHistory.map((row) => row.lane_id),
    ...(densityLaneFilter ? [densityLaneFilter] : []),
  ]));

  const historyState = historyLoading ? (
    <StateMessage kind="loading">Loading history</StateMessage>
  ) : historyError ? (
    <StateMessage kind="error" action={<button type="button" className={quietButton} onClick={loadHistoryData}>Try again</button>}>
      Could not load history.
    </StateMessage>
  ) : null;

  const limitOptions = [25, 50, 100, 200].map((n) => <option key={n} value={n}>{n} rows</option>);

  return (
    <div className="flex flex-col gap-[48px]">
      <div className="flex flex-col gap-gutter-lg">
        <PageHeader
          title="Reports"
          note={`Traffic results and system speed. Control: ${aiStatus}`}
          action={
            <>
              <button type="button" onClick={handleExportPDF} disabled={noExport} className={primaryButton}>
                <FileText size={20} aria-hidden="true" />
                Export PDF
              </button>
              <button type="button" onClick={handleExportCSV} disabled={noExport} className={quietButton}>
                <Download size={20} aria-hidden="true" />
                Export CSV
              </button>
            </>
          }
        />
        <label className="flex flex-col gap-gutter-xs text-label-sm text-on-surface-variant sm:w-64">
          Time window
          <select value={timeWindow} onChange={(e) => setTimeWindow(Number(e.target.value))} className={field}>
            <option value={10}>Last 10 minutes</option>
            <option value={30}>Last 30 minutes</option>
            <option value={60}>Last 60 minutes</option>
            <option value={120}>Last 120 minutes</option>
          </select>
        </label>
      </div>

      {loading && !perfData ? (
        <StateMessage kind="loading">Loading report</StateMessage>
      ) : !perfData ? (
        <StateMessage kind="error">Could not load the report. Retrying.</StateMessage>
      ) : (
        <>
          <section aria-labelledby="totals-title" className="flex flex-col gap-gutter-md">
            <h2 id="totals-title" className="text-headline-md">
              {summary ? 'Whole run so far' : 'Latest reading'}
            </h2>
            {perfError && <StateMessage kind="error">Could not refresh. Showing the last data received.</StateMessage>}
            <Stats items={[
              { label: 'Average wait', value: source ? `${source.avg_waiting_time.toFixed(1)} s` : none, note: 'Per vehicle' },
              { label: 'Average queue', value: source ? source.avg_queue_length.toFixed(1) : none, note: 'Vehicles per lane' },
              { label: 'Average occupancy', value: source ? `${source.avg_occupancy.toFixed(1)}%` : none, note: 'Lane space in use' },
              { label: 'Vehicles finished', value: summary ? summary.total_throughput : current ? current.throughput_total : none, note: 'Left the road grid' },
            ]} />
            <Stats items={[
              { label: 'Signal changes', value: summary ? summary.total_signal_decisions : current ? current.signal_decision_frequency : none },
              { label: 'Emergency priority', value: summary ? summary.total_emergency_activations : current ? current.emergency_priority_activations : none, note: 'Times turned on' },
              { label: 'Congestion events', value: summary ? summary.total_congestion_events : current ? current.congestion_event_count : none },
            ]} />
          </section>

          <section aria-labelledby="trends-title" className="flex flex-col gap-gutter-md">
            <h2 id="trends-title" className="text-headline-md">Minute by minute</h2>
            {chartData.length === 0 ? (
              <StateMessage kind="empty">No minute history yet. Start the simulation.</StateMessage>
            ) : chartData.length === 1 ? (
              <>
                <p className="text-on-surface-variant">{only.name} only. Charts appear after two minutes of data.</p>
                <Stats items={[
                  { label: 'Wait time', value: `${only['Wait time'].toFixed(1)} s` },
                  { label: 'Queue length', value: only['Queue length'].toFixed(1) },
                  { label: 'Occupancy', value: `${only['Occupancy'].toFixed(1)}%` },
                  { label: 'Vehicles finished', value: only['Vehicles finished'] },
                  { label: 'Controller time', value: `${only['Controller']} ms` },
                  { label: 'Whole step time', value: `${only['Whole step']} ms` },
                ]} />
              </>
            ) : (
              <div className="grid grid-cols-1 gap-gutter-md lg:grid-cols-2">
                <Trend title="Wait time (seconds)" data={chartData} lines={[{ key: 'Wait time', colour: 'rgb(var(--accent))' }]} />
                <Trend title="Queue length (vehicles)" data={chartData} lines={[{ key: 'Queue length', colour: 'rgb(var(--accent))' }]} />
                <Trend title="Vehicles finished" data={chartData} lines={[{ key: 'Vehicles finished', colour: 'rgb(var(--accent))' }]} />
                <Trend title="Occupancy (%)" data={chartData} lines={[{ key: 'Occupancy', colour: 'rgb(var(--accent))' }]} />
                <div className="min-w-0 lg:col-span-2">
                  <Trend
                    title="Response time (ms)"
                    data={chartData}
                    lines={[
                      { key: 'Controller', colour: 'rgb(var(--accent))' },
                      { key: 'Whole step', colour: 'rgb(var(--mut))', dash: '6 4' },
                    ]}
                  />
                </div>
              </div>
            )}
          </section>
        </>
      )}

      {/* Measured load per junction */}
      <section aria-labelledby="junction-title" className="flex flex-col gap-gutter-md">
        <div>
          <h2 id="junction-title" className="text-headline-md">Junction load</h2>
          <p className="text-label-sm text-on-surface-variant">
            Last {timeWindow} minutes{kpis?.data_source === 'MOCK' ? '. Demo data, not from the simulator' : ''}
          </p>
        </div>
        {junctionError ? (
          <StateMessage kind="error">Could not load junction data. Retrying.</StateMessage>
        ) : junctionLoad === null ? (
          <StateMessage kind="loading">Loading junction data</StateMessage>
        ) : junctionLoad.length === 0 ? (
          <StateMessage kind="empty">No readings in this time window.</StateMessage>
        ) : (
          <>
            <ul className="divide-y divide-outline-variant border-y border-outline-variant sm:hidden">
              {junctionLoad.map((row) => (
                <li key={row.junction_id} className="py-gutter-md">
                  <p className="text-label-lg">{junctionName(row.junction_id)}</p>
                  <dl className="mt-gutter-sm grid grid-cols-3 gap-gutter-sm">
                    {[
                      ['Wait (s)', row.avg_waiting_time],
                      ['Queued', row.avg_queue_length],
                      ['Vehicles per km', row.avg_density],
                    ].map(([label, value]) => (
                      <div key={label as string}>
                        <dt className="text-label-sm text-on-surface-variant">{label}</dt>
                        <dd className="tabular-nums">{(value as number).toFixed(1)}</dd>
                      </div>
                    ))}
                  </dl>
                </li>
              ))}
            </ul>
            <table className="hidden w-full border-collapse text-left sm:table">
              <thead>
                <tr className="border-b border-outline-variant text-label-sm text-on-surface-variant">
                  <th scope="col" className="py-gutter-sm">Junction</th>
                  <th scope="col" className="py-gutter-sm text-right">Average wait (s)</th>
                  <th scope="col" className="py-gutter-sm text-right">Queued vehicles (average)</th>
                  <th scope="col" className="py-gutter-sm text-right">Density (vehicles per km)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {junctionLoad.map((row) => (
                  <tr key={row.junction_id}>
                    <td className="py-gutter-md">{junctionName(row.junction_id)}</td>
                    <td className="py-gutter-md text-right tabular-nums">{row.avg_waiting_time.toFixed(1)}</td>
                    <td className="py-gutter-md text-right tabular-nums">{row.avg_queue_length.toFixed(1)}</td>
                    <td className="py-gutter-md text-right tabular-nums">{row.avg_density.toFixed(1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </section>

      {/* Raw history, closed until asked for */}
      <section aria-labelledby="history-title" className="flex flex-col border-t border-outline-variant pt-gutter-md">
        <h2 id="history-title">
          <button
            type="button"
            id="raw-tick-history-toggle"
            aria-expanded={historyOpen}
            onClick={() => { historyOpened.current = true; setHistoryOpen(!historyOpen); }}
            className="flex min-h-[48px] w-full items-center justify-between gap-gutter-md text-left"
          >
            <span>
              <span className="block text-headline-md">Raw history</span>
              <span className="block text-label-sm text-on-surface-variant">Every simulation step and lane reading saved in the database</span>
            </span>
            {historyOpen ? <ChevronDown size={20} aria-hidden="true" /> : <ChevronRight size={20} aria-hidden="true" />}
          </button>
        </h2>

        <Collapse open={historyOpen}>
        {historyOpened.current && (
          <div className="flex flex-col gap-gutter-md p-gutter-xs pt-gutter-md">
            <div className="flex flex-wrap gap-gutter-sm">
              {([['performance', 'System readings'], ['density', 'Lane readings']] as const).map(([tab, label]) => (
                <button
                  key={tab}
                  type="button"
                  id={`history-tab-${tab}`}
                  aria-pressed={historyTab === tab}
                  onClick={() => setHistoryTab(tab)}
                  className={`${quietButton} ${historyTab === tab ? '!border-primary bg-primary/10' : ''}`}
                >
                  {label}
                </button>
              ))}
            </div>

            {historyTab === 'performance' && (
              <>
                <div className="flex flex-wrap items-end justify-between gap-gutter-sm">
                  <label className="flex flex-col gap-gutter-xs text-label-sm text-on-surface-variant">
                    Rows
                    <select id="perf-history-limit" value={perfLimit} onChange={(e) => setPerfLimit(Number(e.target.value))} className={field}>
                      {limitOptions}
                    </select>
                  </label>
                  <button type="button" id="perf-history-refresh" onClick={loadHistoryData} className={quietButton}>Refresh</button>
                </div>

                {historyState ?? (perfHistory.length === 0 ? (
                  <StateMessage kind="empty">No system readings yet. Start the simulation.</StateMessage>
                ) : (
                  <ScrollTable
                    label="System readings"
                    heads={['Time', 'Sim time (s)', 'Wait (s)', 'Queue', 'Occupancy (%)', 'Vehicles finished (total)', 'Congestion events', 'Controller (ms)']}
                  >
                    {perfHistory.map((row, idx) => (
                      <tr key={idx}>
                        <td className={cell}>{new Date(row.timestamp * 1000).toLocaleTimeString()}</td>
                        <td className={cell}>{row.sim_time.toFixed(1)}</td>
                        <td className={cell}>{row.avg_waiting_time.toFixed(2)}</td>
                        <td className={cell}>{row.avg_queue_length.toFixed(2)}</td>
                        <td className={cell}>{row.avg_occupancy.toFixed(2)}</td>
                        <td className={cell}>{row.throughput_total}</td>
                        <td className={cell}>{row.congestion_event_count}</td>
                        <td className={cell}>{row.controller_response_time_ms.toFixed(2)}</td>
                      </tr>
                    ))}
                  </ScrollTable>
                ))}
              </>
            )}

            {historyTab === 'density' && (
              <>
                <div className="grid grid-cols-1 items-end gap-gutter-sm sm:flex sm:flex-wrap">
                  <label className="flex flex-col gap-gutter-xs text-label-sm text-on-surface-variant sm:w-72">
                    Lane
                    <select id="density-history-lane-filter" value={densityLaneFilter} onChange={(e) => setDensityLaneFilter(e.target.value)} className={field}>
                      <option value="">All lanes</option>
                      {laneOptions.map((id) => <option key={id} value={id}>{laneName(id)}</option>)}
                    </select>
                  </label>
                  <label className="flex flex-col gap-gutter-xs text-label-sm text-on-surface-variant">
                    Level
                    <select id="density-history-level-filter" value={densityLevelFilter} onChange={(e) => setDensityLevelFilter(e.target.value)} className={field}>
                      <option value="ALL">All levels</option>
                      <option value="LOW">Low</option>
                      <option value="MEDIUM">Medium</option>
                      <option value="HIGH">High</option>
                    </select>
                  </label>
                  <label className="flex flex-col gap-gutter-xs text-label-sm text-on-surface-variant">
                    Rows
                    <select id="density-history-limit" value={densityLimit} onChange={(e) => setDensityLimit(Number(e.target.value))} className={field}>
                      {limitOptions}
                    </select>
                  </label>
                  <button type="button" id="density-history-refresh" onClick={loadHistoryData} className={`${quietButton} sm:ml-auto`}>Refresh</button>
                </div>

                {historyState ?? (densityHistory.length === 0 ? (
                  <StateMessage kind="empty">No lane readings found. Start the simulation or change the filters.</StateMessage>
                ) : (
                  <ScrollTable
                    label="Lane readings"
                    heads={['Time', 'Sim time (s)', 'Lane', 'Vehicles', 'Density (vehicles per km)', 'Level', 'Queue', 'Average wait (s)']}
                  >
                    {densityHistory.map((row, idx) => (
                      <tr key={idx}>
                        <td className={cell}>{new Date(row.timestamp * 1000).toLocaleTimeString()}</td>
                        <td className={cell}>{row.sim_time.toFixed(1)}</td>
                        <td className={cell}>{laneName(row.lane_id)}</td>
                        <td className={cell}>{row.vehicle_count}</td>
                        <td className={cell}>{row.density.toFixed(2)}</td>
                        <td className={`${cell} font-bold ${LEVEL[row.level]?.tone ?? ''}`}>{LEVEL[row.level]?.word ?? row.level}</td>
                        <td className={cell}>{row.queue_length}</td>
                        <td className={cell}>{row.avg_waiting_time.toFixed(2)}</td>
                      </tr>
                    ))}
                  </ScrollTable>
                ))}
              </>
            )}
          </div>
        )}
        </Collapse>
      </section>
    </div>
  );
}
