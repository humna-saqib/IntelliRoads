import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Cpu, SlidersHorizontal, Loader2, AlertTriangle } from 'lucide-react';
import clsx from 'clsx';
import Card from '../ui/Card';
import { fetchControllerMode, setControllerMode, type ControllerMode } from '../../services/api';

const POLL_INTERVAL_MS = 5000;

const MODES: { value: ControllerMode; label: string; description: string; icon: React.ReactNode }[] = [
  {
    value: 'RULE_BASED',
    label: 'Rule-Based',
    description: 'Fixed-threshold signal logic',
    icon: <SlidersHorizontal size={15} />,
  },
  {
    value: 'DQN',
    label: 'DDQN (AI)',
    description: 'Trained reinforcement-learning agent',
    icon: <Cpu size={15} />,
  },
];

export default function ControlModePanel() {
  const [mode, setMode] = useState<ControllerMode | null>(null);
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await fetchControllerMode();
      setMode(res.mode);
      setError(null);
    } catch {
      setError('Unable to reach controller mode service.');
    }
  }, []);

  useEffect(() => {
    refresh();
    pollRef.current = setInterval(refresh, POLL_INTERVAL_MS);
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [refresh]);

  const handleSwitch = async (target: ControllerMode) => {
    if (target === mode || switching) return;
    setSwitching(true);
    setError(null);
    const previousMode = mode;
    try {
      const res = await setControllerMode(target);
      setMode(res.mode);
    } catch {
      setError(`Failed to switch to ${target === 'DQN' ? 'DDQN' : 'Rule-Based'} mode. Still running previous mode.`);
      setMode(previousMode);
    } finally {
      setSwitching(false);
    }
  };

  return (
    <Card
      title="Signal Control Mode"
      subtitle="Active traffic signal controller"
      icon={<Cpu size={18} />}
    >
      <div className="flex flex-col gap-gutter-sm">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm">
          {MODES.map((m) => {
            const active = mode === m.value;
            return (
              <button
                key={m.value}
                type="button"
                disabled={switching || mode === null}
                onClick={() => handleSwitch(m.value)}
                aria-pressed={active}
                className={clsx(
                  'relative flex flex-col items-start gap-1 min-h-[44px] rounded-md border p-gutter-sm text-left transition-colors duration-state-change',
                  'disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer',
                  active
                    ? 'bg-primary/15 border-primary/50'
                    : 'bg-surface-container-high/55 border-on-surface/10 hover:border-primary/40',
                )}
              >
                <div className="flex items-center gap-1.5 w-full">
                  <span className={clsx(active ? 'text-primary' : 'text-on-surface-variant')} aria-hidden="true">
                    {m.icon}
                  </span>
                  <span className={clsx('font-label text-label-lg', active ? 'text-primary' : 'text-on-surface')}>
                    {m.label}
                  </span>
                  {active && (
                    <span className="ml-auto inline-flex items-center gap-1 font-label text-label-sm uppercase text-primary">
                      <span className="h-1.5 w-1.5 rounded-full bg-primary animate-pulse" aria-hidden="true" />
                      Active
                    </span>
                  )}
                </div>
                <span className="font-body text-label-sm text-on-surface-variant block mt-0.5">{m.description}</span>
              </button>
            );
          })}
        </div>

        {switching && (
          <div className="flex items-center gap-1.5 font-body text-label-sm text-on-surface-variant">
            <Loader2 size={14} className="animate-spin text-primary" aria-hidden="true" />
            Switching controller mode…
          </div>
        )}

        {error && (
          <div className="flex items-center gap-1.5 font-body text-label-sm text-status-high-text">
            <AlertTriangle size={14} aria-hidden="true" />
            {error}
          </div>
        )}

        {mode === null && !error && (
          <div className="flex items-center gap-1.5 font-body text-label-sm text-on-surface-variant">
            <Loader2 size={14} className="animate-spin text-primary" aria-hidden="true" />
            Loading current mode…
          </div>
        )}
      </div>
    </Card>
  );
}
