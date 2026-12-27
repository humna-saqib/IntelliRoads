import type { ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Inbox, Loader2 } from 'lucide-react';

type Kind = 'loading' | 'empty' | 'error' | 'success';

const ICON = { loading: Loader2, empty: Inbox, error: AlertTriangle, success: CheckCircle2 };
const TONE = {
  loading: 'text-on-surface-variant',
  empty: 'text-on-surface-variant',
  error: 'text-status-high-text',
  success: 'text-status-low-text',
};

/** The same loading, empty, error and success states on every page. */
export default function StateMessage({ kind, children, action }: { kind: Kind; children: ReactNode; action?: ReactNode }) {
  const Icon = ICON[kind];
  return (
    <div role={kind === 'error' ? 'alert' : 'status'} className="flex flex-col items-center gap-gutter-sm py-gutter-xl text-center">
      <Icon size={32} className={`${TONE[kind]} ${kind === 'loading' ? 'animate-spin' : ''}`} aria-hidden="true" />
      <p className={TONE[kind]}>{children}</p>
      {action}
    </div>
  );
}
