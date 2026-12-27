import Tween from './Tween';

export interface Stat { label: string; value: string | number; note?: string }

/** A row of numbers without boxes, so they do not compete with the content. */
export default function Stats({ items }: { items: Stat[] }) {
  return (
    <dl className="grid grid-cols-2 gap-gutter-md border-y border-outline-variant py-gutter-md lg:flex lg:gap-gutter-xl">
      {items.map(({ label, value, note }) => (
        <div key={label}>
          <dt className="text-label-sm text-on-surface-variant">{label}</dt>
          <dd className="text-headline-lg tabular-nums"><Tween value={value} /></dd>
          {note && <dd className="text-label-sm text-on-surface-variant">{note}</dd>}
        </div>
      ))}
    </dl>
  );
}
