import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import clsx from 'clsx';
import { fetchControllerMode, setControllerMode, type ControllerMode } from '../../services/api';

const POLL_INTERVAL_MS = 5000;

const MODES: { value: ControllerMode; label: string }[] = [
  { value: 'RULE_BASED', label: 'Rules' },
  { value: 'DQN', label: 'DDQN AI' }, // 'DQN' is the API's name for this mode
];

/** Which controller runs the lights, with the switch to change it. */
export default function ControlModePanel({ onStatus }: { onStatus?: (label: string, unreadable: boolean) => void }) {
  const [mode, setMode] = useState<ControllerMode | null>(null);
  const [switching, setSwitching] = useState(false);
  // A failed read means the mode shown may be out of date. A failed switch does not.
  const [unreadable, setUnreadable] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await fetchControllerMode();
      setMode(res.mode);
      setUnreadable(false);
      setError(null);
    } catch {
      setUnreadable(true);
      setError('Cannot read the controller mode.');
    }
  }, []);

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [refresh]);

  useEffect(() => {
    const current = MODES.find((m) => m.value === mode);
    onStatus?.(current?.label ?? '', unreadable);
  }, [mode, unreadable, onStatus]);

  const handleSwitch = async (target: ControllerMode) => {
    if (target === mode || switching) return;
    setSwitching(true);
    setError(null);
    try {
      const res = await setControllerMode(target);
      setMode(res.mode);
      setUnreadable(false);
    } catch {
      setError(`Could not switch to ${target === 'DQN' ? 'DDQN AI' : 'Rules'}. Nothing changed.`);
    } finally {
      setSwitching(false);
    }
  };

  return (
    <div>
      <div role="group" aria-label="Who controls the lights" className="flex gap-gutter-xs rounded-full border border-outline-variant p-gutter-xs">
        {MODES.map((m) => (
          <button
            key={m.value}
            type="button"
            disabled={switching || mode === null}
            onClick={() => handleSwitch(m.value)}
            aria-pressed={mode === m.value}
            className={clsx(
              'min-h-[44px] flex-1 rounded-full px-gutter-md text-label-lg disabled:cursor-not-allowed disabled:opacity-60',
              mode === m.value ? 'bg-primary text-on-primary' : 'text-on-surface',
            )}
          >
            {m.label}
          </button>
        ))}
      </div>
      {(switching || (mode === null && !error)) && (
        <p className="mt-gutter-sm flex items-center gap-gutter-sm text-label-sm text-on-surface-variant">
          <Loader2 size={16} className="animate-spin" aria-hidden="true" />
          {switching ? 'Switching' : 'Loading mode'}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-gutter-sm flex items-center gap-gutter-sm text-label-sm text-status-high-text">
          <AlertTriangle size={16} aria-hidden="true" />
          {error}
        </p>
      )}
    </div>
  );
}
