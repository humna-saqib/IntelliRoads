import clsx from 'clsx';

type Status = 'online' | 'offline' | 'warning' | 'connecting';

interface StatusIndicatorProps {
  status:    Status;
  label?:    string;
  size?:     'sm' | 'md' | 'lg';
}

const colorMap: Record<Status, { dot: string; ring: string; label: string }> = {
  online:     { dot: 'bg-status-low',    ring: 'bg-status-low/30',    label: 'text-status-low-text'    },
  offline:    { dot: 'bg-status-high',   ring: 'bg-status-high/30',   label: 'text-status-high-text'   },
  warning:    { dot: 'bg-status-medium', ring: 'bg-status-medium/30', label: 'text-status-medium-text' },
  connecting: { dot: 'bg-primary',       ring: 'bg-primary/30',       label: 'text-primary'            },
};

const sizeMap = {
  sm:  { dot: 'w-2 h-2',   ring: 'w-3.5 h-3.5', text: 'text-label-sm' },
  md:  { dot: 'w-2.5 h-2.5', ring: 'w-4 h-4',   text: 'text-body-md'  },
  lg:  { dot: 'w-3 h-3',   ring: 'w-6 h-6',   text: 'text-title-md' },
};

export default function StatusIndicator({ status, label, size = 'md' }: StatusIndicatorProps) {
  const colors = colorMap[status];
  const sizes  = sizeMap[size];

  return (
    <div className="flex items-center gap-2">
      {/* Pulsing ring */}
      <div className="relative flex items-center justify-center">
        <span
          className={clsx(
            'absolute rounded-full animate-ping opacity-75',
            colors.ring,
            sizes.ring,
          )}
        />
        <span className={clsx('relative rounded-full', colors.dot, sizes.dot)} />
      </div>
      {label && (
        <span className={clsx('font-label', colors.label, sizes.text)}>
          {label}
        </span>
      )}
    </div>
  );
}
