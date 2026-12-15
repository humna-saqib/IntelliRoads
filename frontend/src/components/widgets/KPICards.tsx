import { Car, AlertTriangle, Crosshair, Timer } from 'lucide-react';
import { useTraffic } from '../../context/TrafficContext';
import clsx from 'clsx';

interface KPICard {
  key:        keyof import('../../types/traffic').KPIData;
  label:      string;
  icon:       React.ReactNode;
  iconBox:    string;
  valueColor: string;
  format:     (v: number) => string;
}

const CARDS: KPICard[] = [
  {
    key:        'total_vehicles',
    label:      'Total Vehicles',
    icon:       <Car size={18} aria-hidden="true" />,
    iconBox:    'bg-primary-container/60 border border-primary/30 text-primary',
    valueColor: 'text-accent-soft',
    format:     (v) => v.toLocaleString(),
  },
  {
    key:        'active_intersections',
    label:      'Active Junctions',
    icon:       <Crosshair size={18} aria-hidden="true" />,
    iconBox:    'bg-primary-container/60 border border-primary/30 text-primary',
    valueColor: 'text-on-surface',
    format:     (v) => v.toString(),
  },
  {
    key:        'average_wait_time',
    label:      'Avg Wait Time',
    icon:       <Timer size={18} aria-hidden="true" />,
    iconBox:    'bg-primary-container/60 border border-primary/30 text-primary',
    valueColor: 'text-status-low-text',
    format:     (v) => `${v.toFixed(1)}s`,
  },
  {
    key:        'active_alerts',
    label:      'Active Alerts',
    icon:       <AlertTriangle size={18} aria-hidden="true" />,
    iconBox:    'bg-status-high/15 border border-status-high/30 text-status-high-text',
    valueColor: 'text-status-high-text',
    format:     (v) => v.toString(),
  },
];

function AnimatedNumber({ value, format }: { value: number; format: (v: number) => string }) {
  return <span className="tabular-nums transition-opacity duration-300">{format(value)}</span>;
}

export default function KPICards() {
  const { kpis } = useTraffic();

  return (
    <section aria-label="KPI summary" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-gutter-md">
      {CARDS.map(({ key, label, icon, iconBox, valueColor, format }) => {
        const value = kpis ? (kpis[key] as number) : 0;
        return (
          <article
            key={key}
            className={clsx(
              'bg-surface-container/50 backdrop-blur-xl border border-on-surface/15 glass-card rounded-lg p-gutter-md',
              'flex flex-col justify-between gap-gutter-md transition-colors duration-state-change',
            )}
          >
            <div className="flex items-center justify-between">
              <span className={clsx('inline-flex items-center justify-center w-9 h-9 rounded-DEFAULT', iconBox)}>
                {icon}
              </span>
              <span className="w-1.5 h-1.5 rounded-full bg-on-surface animate-pulse" aria-hidden="true" />
            </div>

            <div>
              <div className={clsx('font-display text-display-lg block', valueColor)}>
                <AnimatedNumber value={value} format={format} />
              </div>
              <span className="font-label text-label-sm text-on-surface block mt-0.5">{label}</span>

              {key === 'average_wait_time' && kpis && (
                <span className="font-body text-label-sm text-on-surface-variant block mt-0.5">
                  Speed: {kpis.average_speed.toFixed(1)} m/s avg
                </span>
              )}
              {key === 'total_vehicles' && kpis && (
                <span className="font-body text-label-sm text-on-surface-variant block mt-0.5">
                  Congestion: {kpis.congestion_percentage.toFixed(0)}%
                </span>
              )}
            </div>
          </article>
        );
      })}
    </section>
  );
}
