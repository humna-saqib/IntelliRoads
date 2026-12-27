import clsx from 'clsx';
import type { MapMode } from './LiveMap';

const LABELS: { value: MapMode; label: string }[] = [
  { value: '3d', label: '3D' },
  { value: '2d', label: '2D' },
  { value: 'follow', label: 'Follow' },
];

export default function MapModeSwitch({ mode, onChange, canFollow, className }: {
  mode: MapMode;
  onChange: (m: MapMode) => void;
  canFollow: boolean;
  className?: string;
}) {
  return (
    <div role="group" aria-label="Map view" className={clsx('glass flex gap-gutter-xs rounded-full p-gutter-xs', className)}>
      {LABELS.map(({ value, label }) => (
        <button
          key={value}
          type="button"
          onClick={() => onChange(value)}
          disabled={value === 'follow' && !canFollow}
          aria-pressed={mode === value}
          title={value === 'follow' && !canFollow ? 'Works when an emergency vehicle is on the road' : undefined}
          className={clsx(
            'min-h-[44px] rounded-full px-gutter-md text-label-lg disabled:opacity-40',
            mode === value ? 'bg-primary text-on-primary' : 'text-on-surface',
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
