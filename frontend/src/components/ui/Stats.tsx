import Tween from './Tween';

export interface Stat { label: string; value: string | number; note?: string }

/** A row of numbers without boxes, so they do not compete with the content. */
export default function Stats({ items }: { items: Stat[] }) {
  return (
    <dl className="grid grid-cols-2 gap-gutter-md border-b border-t border-b-outline-variant border-t-gold py-gutter-md lg:grid-cols-4">
      {items.map(({ label, value, note }) => (
        <div key={label}>
          <dt className="text-on-surface-variant">{label}</dt>
          <dd className="text-figure"><Tween value={value} /></dd>
          {note && <dd className="text-on-surface-variant">{note}</dd>}
        </div>
      ))}
    </dl>
  );
}
