import { useEffect, useState } from 'react';
import { fetchPrediction } from '../../services/api';
import type { JunctionEstimate, Prediction } from '../../types/prediction';
import { junctionName } from '../../utils/junctions';
import Badge from '../ui/Badge';
import Card from '../ui/Card';
import StateMessage from '../ui/StateMessage';

const REFRESH_MS = 10_000; // the server makes a new estimate every 10 seconds

const COLUMNS: { head: string; cell: (j: JunctionEstimate) => string }[] = [
  { head: 'Density now', cell: (j) => `${j.now.toFixed(1)} per km` },
  { head: 'Expected in 2 minutes', cell: (j) => `${j.expected.toFixed(1)} per km` },
  { head: 'Compared with the last minute', cell: (j) => j.change[0].toUpperCase() + j.change.slice(1) },
];

function Rows({ junctions }: { junctions: JunctionEstimate[] }) {
  return (
    <>
      <ul className="mt-gutter-md md:hidden">
        {junctions.map((j) => (
          <li key={j.id} className="border-t border-outline-variant py-gutter-sm">
            <p className="font-bold">{junctionName(j.id)}</p>
            <dl>
              {COLUMNS.map(({ head, cell }) => (
                <div key={head} className="flex justify-between gap-gutter-md">
                  <dt className="text-on-surface-variant">{head}</dt>
                  <dd className="text-right tabular-nums">{cell(j)}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
      <table className="mt-gutter-md hidden w-full text-left md:table">
        <thead>
          <tr className="border-b border-outline-variant text-on-surface-variant">
            {['Junction', ...COLUMNS.map((c) => c.head)].map((h) => (
              <th key={h} scope="col" className="px-gutter-sm py-gutter-sm font-semibold">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {junctions.map((j) => (
            <tr key={j.id} className="border-b border-outline-variant last:border-b-0">
              <th scope="row" className="px-gutter-sm py-gutter-sm font-bold">{junctionName(j.id)}</th>
              {COLUMNS.map(({ head, cell }) => (
                <td key={head} className="px-gutter-sm py-gutter-sm tabular-nums">{cell(j)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function verdict(error: number, simple: number) {
  if (error === simple) return 'Both were equally close.';
  return error < simple ? 'The estimate was closer.' : 'The simple guess was closer.';
}

function Closeness({ accuracy }: { accuracy: Prediction['accuracy'] }) {
  return (
    <section className="mt-gutter-lg border-t border-outline-variant pt-gutter-md">
      <h3 className="text-label-lg">How close was it?</h3>
      {accuracy ? (
        <>
          <p className="max-w-[75ch] text-on-surface-variant">
            Average error of the last {accuracy.minutes === 1 ? 'minute' : `${accuracy.minutes} minutes`}, in vehicles per km. Lower is
            better. Each estimate is compared with what really happened 2 minutes later.
          </p>
          <dl className="mt-gutter-sm grid grid-cols-2 gap-gutter-md md:max-w-[480px]">
            <div>
              <dt className="text-on-surface-variant">Our estimate</dt>
              <dd className="text-figure">{accuracy.error.toFixed(1)}</dd>
            </div>
            <div>
              <dt className="text-on-surface-variant">Simple guess: stays as now</dt>
              <dd className="text-figure">{accuracy.simple_error.toFixed(1)}</dd>
            </div>
          </dl>
          <p className="mt-gutter-sm">{verdict(accuracy.error, accuracy.simple_error)}</p>
        </>
      ) : (
        <p className="text-on-surface-variant">No estimate has been checked yet. The first check comes 2 to 3 minutes after the first estimate.</p>
      )}
    </section>
  );
}

/** Information only: it never warns, and it changes nothing on the map, the alerts or the lights. */
export default function TrafficEstimate() {
  const [data, setData] = useState<Prediction | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let open = true;
    const load = () =>
      fetchPrediction()
        .then((next) => { if (open) { setData(next); setFailed(false); } })
        .catch(() => { if (open) setFailed(true); });
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => { open = false; clearInterval(timer); };
  }, []);

  return (
    <Card
      title="Expected in 2 minutes"
      subtitle="Vehicles per km on the busiest road of each junction"
      action={<Badge label="Estimate" />}
    >
      {failed ? (
        <StateMessage kind="empty">The estimate could not be loaded. We will try again in a few seconds.</StateMessage>
      ) : !data ? (
        <StateMessage kind="loading">Loading the estimate</StateMessage>
      ) : (
        <>
          <p className="max-w-[75ch]">{data.note}</p>
          {data.status === 'ready' ? (
            <>
              <Rows junctions={data.junctions} />
              <p className="mt-gutter-sm max-w-[75ch] text-on-surface-variant">{data.reading}</p>
              {data.made_at !== null && (
                <p className="mt-gutter-sm tabular-nums text-on-surface-variant">
                  Estimate made at {new Date(data.made_at * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                </p>
              )}
            </>
          ) : (
            <StateMessage kind={data.status === 'collecting' ? 'loading' : 'empty'}>{data.message}</StateMessage>
          )}
          {data.status !== 'unavailable' && <Closeness accuracy={data.accuracy} />}
        </>
      )}
    </Card>
  );
}
