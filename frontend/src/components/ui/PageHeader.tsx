import type { ReactNode } from 'react';

/** The one heading of a page, a short line under it, and at most one main action. */
export default function PageHeader({ title, note, action }: { title: string; note?: ReactNode; action?: ReactNode }) {
  return (
    <header className="flex flex-col gap-gutter-md sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="text-display-lg">{title}</h1>
        {note && <p className="mt-gutter-xs text-on-surface-variant">{note}</p>}
      </div>
      {action && <div className="flex flex-wrap gap-gutter-sm">{action}</div>}
    </header>
  );
}
