import clsx from 'clsx';

type Variant = 'success' | 'warning' | 'danger' | 'info' | 'neutral';
type Size    = 'sm' | 'md';

interface BadgeProps {
  label:    string;
  variant?: Variant;
  size?:    Size;
  pulse?:   boolean;
}

const variantStyles: Record<Variant, string> = {
  success: 'bg-status-low/20 text-status-low-text border border-status-low/35',
  warning: 'bg-status-medium/20 text-status-medium-text border border-status-medium/35',
  danger:  'bg-status-high/20 text-status-high-text border border-status-high/35',
  info:    'bg-primary/15 text-primary border border-primary/35',
  neutral: 'bg-surface-container-high/70 text-on-surface-variant border border-on-surface/15',
};

const sizeStyles: Record<Size, string> = {
  sm: 'px-2 py-0.5 text-label-sm font-label',
  md: 'px-2.5 py-0.5 text-label-sm font-label',
};

export default function Badge({ label, variant = 'neutral', size = 'md', pulse = false }: BadgeProps) {
  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1 rounded-full tracking-wide uppercase whitespace-nowrap',
        variantStyles[variant],
        sizeStyles[size],
        pulse && 'animate-pulse',
      )}
    >
      {label}
    </span>
  );
}
