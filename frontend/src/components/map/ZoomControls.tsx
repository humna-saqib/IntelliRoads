import { Minus, Plus, RotateCcw } from 'lucide-react';
import clsx from 'clsx';

export const ZOOM_CONTROLS = { width: 52, height: 148 };

export default function ZoomControls({ onIn, onOut, onReset, canIn, canOut, canReset, style }: {
  onIn: () => void;
  onOut: () => void;
  onReset: () => void;
  canIn: boolean;
  canOut: boolean;
  canReset: boolean;
  style: React.CSSProperties;
}) {
  const buttons = [
    { label: 'Zoom in', Icon: Plus, run: onIn, can: canIn },
    { label: 'Zoom out', Icon: Minus, run: onOut, can: canOut },
    { label: 'Reset zoom', Icon: RotateCcw, run: onReset, can: canReset },
  ];
  return (
    <div data-map-ui role="group" aria-label="Map zoom" className="glass !absolute flex flex-col gap-gutter-xs rounded-full p-gutter-xs" style={style}>
      {buttons.map(({ label, Icon, run, can }) => (
        // aria-disabled, not disabled, so keyboard focus is not lost at a limit.
        <button
          key={label}
          type="button"
          aria-label={label}
          title={label}
          aria-disabled={!can}
          onClick={can ? run : undefined}
          className={clsx('flex h-11 w-11 !px-0 items-center justify-center rounded-full text-on-surface', !can && 'cursor-default opacity-40')}
        >
          <Icon size={20} aria-hidden="true" />
        </button>
      ))}
    </div>
  );
}
