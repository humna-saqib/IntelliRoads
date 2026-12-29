import type { AverageLevel, CompareAverage } from '../../services/compare';
import Card from '../ui/Card';
import StateMessage from '../ui/StateMessage';
import { quietButton } from '../ui/buttons';

const NAME = { ddqn: 'DDQN AI', fixed: 'Fixed timing' };
const seconds = (v: number) => `${v.toFixed(1)} s`;

/** A gain smaller than the normal swing between runs is not called a clear win. */
export const isClear = (l: AverageLevel) => l.winner !== 'tie' && Math.abs(l.seconds_saved) > l.seconds_saved_spread;

const lead = (l: AverageLevel) => (l.winner === 'tie' ? 'No clear difference' : `${NAME[l.winner]}, ${l.percent.toFixed(0)}% less`);
const wins = (l: AverageLevel) => `DDQN AI ${l.wins_ddqn}, fixed ${l.wins_fixed}${l.ties ? `, tie ${l.ties}` : ''}`;
const meaning = (l: AverageLevel) =>
  l.winner === 'tie' ? 'About the same' : isClear(l) ? `Clear win for ${NAME[l.winner]}` : 'Small lead, one run can go either way';

const COLUMNS: { head: string; cell: (l: AverageLevel) => string }[] = [
  { head: 'Fixed timing wait', cell: (l) => seconds(l.wait_fixed) },
  { head: 'DDQN AI wait', cell: (l) => seconds(l.wait_ddqn) },
  { head: 'Less waiting', cell: lead },
  { head: 'Runs won', cell: wins },
  { head: 'What it means', cell: meaning },
];

export default function AverageTable({ average, failed, onRetry }: {
  average: CompareAverage | null;
  failed: boolean;
  onRetry: () => void;
}) {
  return (
    <Card title="Average of 10 runs">
      {average ? (
        <>
          <p className="max-w-[75ch]">
            One run can be lucky. So we ran each traffic level 10 times before, each time with different traffic, and took the
            average. The wait is the time each vehicle stood still or waited to enter. Lower is better.
          </p>
          {!average.same_model_as_live && (
            <p className="mt-gutter-sm font-bold text-status-medium-text">
              This average was made with an earlier AI model, not the one in use now.
            </p>
          )}
          <ul className="mt-gutter-md lg:hidden">
            {average.levels.map((l) => (
              <li key={l.traffic} className="border-t border-outline-variant py-gutter-sm">
                <p className="font-bold">{l.label} ({l.scale}x)</p>
                <dl>
                  {COLUMNS.map(({ head, cell }) => (
                    <div key={head} className="flex justify-between gap-gutter-md">
                      <dt className="shrink-0 text-on-surface-variant">{head}</dt>
                      <dd className="text-right">{cell(l)}</dd>
                    </div>
                  ))}
                </dl>
              </li>
            ))}
          </ul>
          <table className="mt-gutter-md hidden w-full text-left lg:table">
            <thead>
              <tr className="border-b border-outline-variant text-on-surface-variant">
                {['Traffic', ...COLUMNS.map((c) => c.head)].map((h) => (
                  <th key={h} scope="col" className="px-gutter-sm py-gutter-sm font-semibold">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {average.levels.map((l) => (
                <tr key={l.traffic} className="border-b border-outline-variant last:border-b-0">
                  <th scope="row" className="whitespace-nowrap px-gutter-sm py-gutter-sm font-bold">{l.label} ({l.scale}x)</th>
                  {COLUMNS.map(({ head, cell }) => (
                    <td key={head} className="px-gutter-sm py-gutter-sm tabular-nums">{cell(l)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : failed ? (
        <StateMessage kind="error" action={<button type="button" className={quietButton} onClick={onRetry}>Try again</button>}>
          The average could not be loaded.
        </StateMessage>
      ) : (
        <StateMessage kind="loading">Loading the average</StateMessage>
      )}
    </Card>
  );
}
