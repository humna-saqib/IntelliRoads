import type { ReactNode } from 'react';

/** Smooth open and close. Closed content is hidden from the keyboard and screen readers. */
export default function Collapse({ open, id, children }: { open: boolean; id?: string; children: ReactNode }) {
  return (
    <div id={id} className="collapse-box" data-open={open}>
      <div>{children}</div>
    </div>
  );
}
