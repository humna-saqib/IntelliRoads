import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { AlertTriangle, Play, Scale, Trophy } from 'lucide-react';
import PageHeader from '../components/ui/PageHeader';
import Card from '../components/ui/Card';
import StateMessage from '../components/ui/StateMessage';
import { field, primaryButton, quietButton } from '../components/ui/buttons';
import ComparePlayer, { SIDES } from '../components/compare/ComparePlayer';
import AverageTable, { isClear } from '../components/compare/AverageTable';
import { reducedMotion } from '../hooks/useDrawOnce';
import {
  CompareError, fetchCompareAverage, fetchCompareJob, fetchCompareOptions, fetchCompareResult, startCompare,
  type CompareAverage, type CompareJob, type CompareOptions, type CompareResult, type SideResult, type TrafficLevel,
} from '../services/compare';

/** Whose run it is: started here just now, found when the page opened, or started by someone else. */
type Origin = 'mine' | 'earlier' | 'other';

const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((done) => {
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', () => { clearTimeout(timer); done(); }, { once: true });
  });
const textOf = (error: unknown) => (error instanceof CompareError ? error.message : 'Something went wrong. Please try again.');

const DETAILS: { name: string; value: (s: SideResult['summary']) => string }[] = [
  { name: 'Average wait', value: (s) => `${s.avg_wait.toFixed(1)} s` },
  { name: 'Longest wait', value: (s) => `${s.longest_wait} s` },
  { name: 'Emergency vehicles, average wait', value: (s) => (s.avg_emergency_wait === null ? 'None came' : `${s.avg_emergency_wait.toFixed(1)} s`) },
  { name: 'Finished the trip', value: (s) => String(s.finished) },
  { name: 'Not finished at the end', value: (s) => String(s.not_finished) },
];

export default function ComparePage() {
  const [options, setOptions] = useState<CompareOptions | null>(null);
  const [optionsError, setOptionsError] = useState<string | null>(null);
  const [average, setAverage] = useState<CompareAverage | null>(null);
  const [averageFailed, setAverageFailed] = useState(false);
  const [traffic, setTraffic] = useState<TrafficLevel>('normal');
  const [extra, setExtra] = useState('0');
  const [starting, setStarting] = useState(false);
  const [running, setRunning] = useState<{ job: CompareJob; origin: Origin } | null>(null);
  const [lost, setLost] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ result: CompareResult; origin: Origin } | null>(null);
  const page = useRef(new AbortController());
  const turn = useRef(0); // only the newest run may change the page
  const [opening, setOpening] = useState(false);
  const resultBox = useRef<HTMLElement>(null);

  /** Waits for a run to finish and shows it. Short breaks in the connection are waited out. */
  const follow = useCallback(async (job: CompareJob, origin: Origin) => {
    const { signal } = page.current;
    turn.current += 1;
    const mine = turn.current;
    const over = () => signal.aborted || mine !== turn.current;
    let now = job;
    let misses = 0;
    if (now.status === 'running') setRunning({ job: now, origin });
    else setOpening(true);
    while (!over()) {
      try {
        if (now.status === 'done') {
          const result = await fetchCompareResult(now.id, signal);
          if (!over()) setDone({ result, origin });
          break;
        }
        if (now.status === 'failed') throw new CompareError(now.error ?? 'The comparison did not finish. Please try again.', 409);
        await pause(1000, signal);
        now = await fetchCompareJob(now.id, signal);
        if (over()) return;
        misses = 0;
        setLost(false);
        if (now.status === 'running') setRunning({ job: now, origin });
      } catch (problem) {
        if (over()) return;
        const status = problem instanceof CompareError ? problem.status : -1;
        misses += 1;
        if ((status === 0 || status >= 500) && misses < 20) {
          setLost(true);
          await pause(1000, signal);
          continue;
        }
        // An old run that is gone is not worth a message when the page opens.
        if (origin !== 'earlier' || job.status === 'running') setError(textOf(problem));
        break;
      }
    }
    if (over()) return;
    setLost(false);
    setOpening(false);
    setRunning(null);
  }, []);

  const loadAverage = useCallback(() => {
    const { signal } = page.current;
    setAverageFailed(false);
    fetchCompareAverage(signal).then(setAverage, () => signal.aborted || setAverageFailed(true));
  }, []);

  const loadOptions = useCallback(() => {
    const { signal } = page.current;
    setOptionsError(null);
    fetchCompareOptions(signal).then((o) => {
      setOptions(o);
      if (o.latest_job && o.latest_job.status !== 'failed') follow(o.latest_job, 'earlier');
    }, (problem) => signal.aborted || setOptionsError(textOf(problem)));
  }, [follow]);

  useEffect(() => {
    page.current = new AbortController();
    loadOptions();
    loadAverage();
    return () => page.current.abort();
  }, [loadOptions, loadAverage]);

  // A finished run is brought into view, unless it was only found when the page opened.
  useEffect(() => {
    if (!done || done.origin === 'earlier') return;
    resultBox.current?.focus({ preventScroll: true });
    resultBox.current?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
  }, [done]);

  const level = options?.levels.find((l) => l.id === traffic);
  const max = options?.max_vehicles ?? 200;
  const room = Math.max(0, max - (level?.usual_vehicles_at_start ?? 0));
  const cars = extra.trim() === '' ? 0 : Number(extra);
  const invalid = !(Number.isInteger(cars) && cars >= 0 && cars <= max);
  const busy = starting || running !== null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || invalid) return;
    const { signal } = page.current;
    turn.current += 1;
    setOpening(false);
    setStarting(true);
    setError(null);
    setDone(null);
    try {
      const job = await startCompare(traffic, cars);
      if (!signal.aborted) follow(job, 'mine');
    } catch (problem) {
      if (signal.aborted) return;
      if (problem instanceof CompareError && problem.job) follow(problem.job, 'other');
      else setError(textOf(problem));
    } finally {
      if (!signal.aborted) setStarting(false);
    }
  }

  const labelOf = (id: TrafficLevel) => options?.levels.find((l) => l.id === id)?.label ?? id;
  const describe = (job: CompareJob) => `${labelOf(job.traffic)} traffic${job.extra_cars ? ` with ${job.extra_cars} extra cars` : ''}`;
  const percent = running ? Math.round(running.job.progress * 100) : 0;

  const result = done?.result;
  const winner = result?.verdict.winner;
  // The server writes "Winner. Numbers." The first sentence is the heading.
  const [, title, detail] = /^(.*?)\. (.*)$/s.exec(result?.verdict.headline ?? '') ?? ['', result?.verdict.headline ?? '', ''];
  const usual = average?.levels.find((l) => l.traffic === result?.traffic);

  return (
    <div className="flex flex-col gap-gutter-xl">
      <PageHeader title="Compare" note="Fixed timing and DDQN AI control the same traffic. See which one makes vehicles wait less." />

      <Card title="Choose the traffic">
        {options ? (
          <form onSubmit={submit} noValidate className="grid grid-cols-1 gap-gutter-md lg:grid-cols-[auto_minmax(160px,240px)_auto] lg:items-end lg:justify-start">
            <div>
              <span id="compare-traffic" className="mb-gutter-xs block">Traffic</span>
              <div role="group" aria-labelledby="compare-traffic" className="seg">
                {options.levels.map((l) => (
                  <button key={l.id} type="button" aria-pressed={traffic === l.id} onClick={() => setTraffic(l.id)} className="flex-1 !px-gutter-xs sm:whitespace-nowrap sm:!px-gutter-md">
                    {l.label} {l.scale}x
                  </button>
                ))}
              </div>
            </div>
            <label className="block">
              <span className="mb-gutter-xs block">Extra cars (optional)</span>
              <input
                type="number"
                inputMode="numeric"
                min={0}
                max={max}
                step={1}
                value={extra}
                onChange={(e) => setExtra(e.target.value)}
                aria-invalid={invalid}
                aria-describedby="compare-extra-help"
                className={field}
              />
            </label>
            <button type="submit" className={`${primaryButton} ${busy || invalid ? 'opacity-60' : ''}`} aria-disabled={busy || invalid}>
              <Play size={20} aria-hidden="true" />
              Start comparison
            </button>
            <p id="compare-extra-help" className={`lg:col-span-3 ${invalid ? 'font-bold text-status-high-text' : 'text-on-surface-variant'}`}>
              {invalid
                ? `Enter a whole number from 0 to ${max}.`
                : room > 0
                  ? `Extra cars are added up to ${max} vehicles in total. ${level?.label} traffic usually has room for about ${room}.`
                  : `${level?.label} traffic usually has more than ${max} vehicles already, so extra cars usually cannot be added.`}
            </p>
          </form>
        ) : optionsError ? (
          <StateMessage kind="error" action={<button type="button" className={quietButton} onClick={loadOptions}>Try again</button>}>
            {optionsError}
          </StateMessage>
        ) : (
          <StateMessage kind="loading">Loading the choices</StateMessage>
        )}
      </Card>

      {error && (
        <p role="alert" className="flex gap-gutter-sm font-bold text-status-high-text">
          <AlertTriangle size={20} className="mt-0.5 shrink-0" aria-hidden="true" />
          {error}
        </p>
      )}

      {busy && (
        <Card title={running?.origin === 'other' ? 'Another comparison is already running' : 'Running both sides'}>
          <p role="status">
            {running?.origin === 'other'
              ? `It uses ${describe(running.job)}. You will see its result here. After that you can start your own.`
              : `${running ? describe(running.job) : 'The run'} is being simulated twice, once with each light control. This usually takes less than a minute.`}
          </p>
          <div className="mt-gutter-md flex items-center gap-gutter-md">
            <div
              role="progressbar"
              aria-label="Progress of the comparison"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={percent}
              className="h-2 flex-1 overflow-hidden rounded-full bg-surface-container-high"
            >
              <div className="bar-grow h-full rounded-full bg-primary" style={{ width: `${percent}%` }} />
            </div>
            <span className="w-12 text-right font-semibold tabular-nums" aria-hidden="true">{percent}%</span>
          </div>
          {lost && <p role="status" className="mt-gutter-sm font-bold text-status-medium-text">The connection was lost. Trying again.</p>}
        </Card>
      )}

      {!busy && !done && !error && options && (opening
        ? <StateMessage kind="loading">Loading the last run</StateMessage>
        : <StateMessage kind="empty">No comparison yet. Choose the traffic and press Start comparison.</StateMessage>
      )}

      {result && done && (
        <>
          <section
            ref={resultBox}
            tabIndex={-1}
            aria-label="Result"
            className="scroll-mt-24 border-y border-b-outline-variant border-t-gold py-gutter-md focus:outline-none lg:scroll-mt-28"
          >
            <p className="text-on-surface-variant">
              {done.origin === 'mine' ? 'Your run' : done.origin === 'other' ? 'The run that was already going' : 'The last run'}, {result.label} traffic
              {result.extra_cars.added > 0 && ` with ${result.extra_cars.added} extra cars`}, {result.vehicle_count} vehicles in {Math.round(result.seconds / 60)} minutes,
              made at {new Date(result.finished_at * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </p>
            <h2 className="mt-gutter-xs flex items-start gap-gutter-sm text-headline-lg">
              {winner === 'tie'
                ? <Scale size={28} className="mt-0.5 shrink-0 text-on-surface-variant" aria-hidden="true" />
                : <Trophy size={28} className="mt-0.5 shrink-0 text-gold" aria-hidden="true" />}
              {winner === 'tie' ? 'No clear difference in this run' : title}
            </h2>
            <p className="mt-gutter-xs text-headline-sm font-semibold">{detail}</p>
            <p className="mt-gutter-sm max-w-[75ch] text-on-surface-variant">
              {done.origin === 'earlier' ? result.note.replace(' made just now', '') : result.note}
              {usual && ` There, DDQN AI won ${usual.wins_ddqn} of ${usual.runs} runs with ${usual.label} traffic${isClear(usual) ? '.' : ', and the difference was small.'}`}
            </p>
            {result.extra_cars.message && (
              <p className="mt-gutter-sm flex gap-gutter-sm font-bold text-status-medium-text">
                <AlertTriangle size={20} className="mt-0.5 shrink-0" aria-hidden="true" />
                {result.extra_cars.message}
              </p>
            )}
          </section>

          <ComparePlayer key={result.id} result={result} autoPlay={done.origin !== 'earlier'} />

          <Card title="This run at the end">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-outline-variant text-on-surface-variant">
                  <th scope="col" className="py-gutter-sm pr-gutter-sm font-semibold">Result</th>
                  {SIDES.map(({ side, label }) => <th key={side} scope="col" className="px-gutter-sm py-gutter-sm text-right font-semibold">{label}</th>)}
                </tr>
              </thead>
              <tbody>
                {DETAILS.map(({ name, value }) => (
                  <tr key={name} className="border-b border-outline-variant last:border-b-0">
                    <th scope="row" className="py-gutter-sm pr-gutter-sm font-normal">{name}</th>
                    {SIDES.map(({ side }) => <td key={side} className="px-gutter-sm py-gutter-sm text-right font-semibold tabular-nums">{value(result[side].summary)}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </>
      )}

      <AverageTable average={average} failed={averageFailed} onRetry={loadAverage} />
    </div>
  );
}
