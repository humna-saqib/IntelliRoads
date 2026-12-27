import { useEffect, useState } from 'react';
import { useTraffic } from '../../context/TrafficContext';
import type { IntersectionData, SignalPhase } from '../../types/traffic';
import Badge from '../ui/Badge';
import Card from '../ui/Card';
import { TrafficCone } from 'lucide-react';
import clsx from 'clsx';

interface SignalLightProps {
  phase: SignalPhase;
}

function SignalLight({ phase }: SignalLightProps) {
  return (
    <div
      className="flex flex-col items-center gap-1.5 bg-background/80 border border-outline-variant rounded-DEFAULT p-1.5 shrink-0"
      aria-hidden="true"
    >
      {(['RED', 'YELLOW', 'GREEN'] as SignalPhase[]).map((p) => {
        const isActive = phase === p;
        const colorMap: Record<SignalPhase, string> = {
          RED:    'bg-status-high',
          YELLOW: 'bg-status-medium',
          GREEN:  'bg-status-low',
        };
        const glowMap: Record<SignalPhase, string> = {
          RED:    'signal-red-glow',
          YELLOW: 'signal-yellow-glow',
          GREEN:  'signal-green-glow',
        };
        return (
          <span
            key={p}
            className={clsx(
              'w-3.5 h-3.5 rounded-full transition-all duration-300',
              isActive ? [colorMap[p], glowMap[p]] : 'bg-outline/30',
            )}
          />
        );
      })}
    </div>
  );
}

function Countdown({ seconds }: { seconds: number }) {
  const [remaining, setRemaining] = useState(seconds);

  useEffect(() => {
    setRemaining(seconds);
    const id = setInterval(() => {
      setRemaining((r) => Math.max(0, r - 1));
    }, 1000);
    return () => clearInterval(id);
  }, [seconds]);

  return (
    <div className="text-right shrink-0">
      <span className="font-headline text-headline-md text-on-surface tabular-nums block">{remaining}</span>
      <span className="font-body text-label-sm text-on-surface-variant block">seconds</span>
    </div>
  );
}

export default function SignalStatusGrid() {
  const { intersections, signals } = useTraffic();

  const displayed = intersections.slice(0, 4);

  const getSignal = (id: string) =>
    signals?.signals.find((s) => s.junction_id === id);

  const densityVariant = (level: string) =>
    level === 'HIGH'   ? 'danger'  :
    level === 'MEDIUM' ? 'warning' :
    'success';

  const phaseLabel = (phase: SignalPhase) =>
    phase === 'GREEN' ? 'success' :
    phase === 'RED'   ? 'danger'  :
    'warning';

  return (
    <Card
      title="Signal Control"
      subtitle="Real-time traffic light status"
      icon={<TrafficCone size={18} />}
      gradient
    >
      <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-md">
        {displayed.length === 0 ? (
          <div className="col-span-2 text-center py-8 text-on-surface-variant text-body-md">
            No intersections found
          </div>
        ) : (
          displayed.map((intersection: IntersectionData) => {
            const sig = getSignal(intersection.id);
            return (
              <article
                key={intersection.id}
                className={clsx(
                  'relative flex items-center gap-gutter-md p-gutter-md rounded-md border transition-colors duration-state-change',
                  intersection.congestion_status === 'CONGESTED'
                    ? 'border-status-high/45 bg-status-high/10 animate-pulse-slow'
                    : 'bg-surface-container-high/55 border-on-surface/10 hover:border-on-surface/20',
                )}
              >
                {/* Traffic light visual */}
                <SignalLight phase={intersection.signal} />

                {/* Details */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="font-title text-title-md text-on-surface truncate">
                        {intersection.name}
                      </h3>
                      <span className="font-body text-label-sm text-on-surface-variant block">
                        Junction {intersection.id.replace('junction', '')}
                      </span>
                    </div>
                    {sig && <Countdown seconds={sig.duration_seconds} />}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 mt-2">
                    <Badge label={intersection.signal} variant={phaseLabel(intersection.signal)} size="sm" />
                    <Badge
                      label={intersection.congestion_status}
                      variant={intersection.congestion_status === 'CONGESTED' ? 'danger' : 'success'}
                      size="sm"
                    />
                  </div>

                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    {sig ? (
                      <Badge label={sig.density_level} variant={densityVariant(sig.density_level)} size="sm" />
                    ) : <span />}
                    <span className="font-body text-label-sm text-on-surface-variant tabular-nums">
                      {intersection.vehicle_count} · {intersection.density.toFixed(1)}/km
                    </span>
                  </div>

                  {sig?.reason && (
                    <p
                      className="font-body text-label-sm text-on-surface-variant mt-2 pt-1.5 border-t border-outline-variant/60 truncate"
                      title={sig.reason}
                    >
                      {sig.reason}
                    </p>
                  )}
                </div>
              </article>
            );
          })
        )}
      </div>
    </Card>
  );
}
