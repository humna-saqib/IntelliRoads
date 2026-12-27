import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { AlertTriangle, CheckCircle2, Plus } from 'lucide-react';
import { useTraffic } from '../../context/TrafficContext';
import Card from '../ui/Card';
import StateMessage from '../ui/StateMessage';
import { field, primaryButton } from '../ui/buttons';

type VehicleType = 'passenger' | 'motorcycle' | 'bus';
interface Capacity { max_per_add: number; on_road: number; waiting: number; limits: Record<VehicleType, { cap: number; room: number }> }
// An error note keeps the range it was written against, so it can be dropped when that range changes.
type Note = { kind: 'success'; text: string } | { kind: 'error'; text: string; max: number };

const TYPES: { value: VehicleType; label: string; one: string; many: string }[] = [
  { value: 'passenger', label: 'Car', one: 'car', many: 'cars' },
  { value: 'motorcycle', label: 'Motorcycle', one: 'motorcycle', many: 'motorcycles' },
  { value: 'bus', label: 'Bus', one: 'bus', many: 'buses' },
];
const NOT_CONNECTED = 'The simulator is not connected, so vehicles cannot be added.';

const maxFor = (capacity: Capacity, type: VehicleType) => Math.min(capacity.limits[type].room, capacity.max_per_add);

async function request(path: string, body?: unknown): Promise<Response> {
  const token = localStorage.getItem('intelliroads_token');
  const response = await fetch(`/api/scenario${path}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      Accept: 'application/json',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (response.status === 401) {
    localStorage.removeItem('intelliroads_token');
    window.dispatchEvent(new Event('intelliroads:unauthorized'));
  }
  return response;
}

/** Add vehicles to the running simulation and watch how the signal controller copes. */
export default function AddCarsPanel() {
  const { kpis } = useTraffic();
  const [capacity, setCapacity] = useState<Capacity | null>(null);
  const [problem, setProblem] = useState<'offline' | 'failed' | null>(null);
  const [count, setCount] = useState('10');
  const [type, setType] = useState<VehicleType>('passenger');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note | null>(null);

  const refresh = useCallback(async (): Promise<Capacity | null> => {
    try {
      const response = await request('/capacity');
      if (!response.ok) {
        setProblem(response.status === 409 ? 'offline' : 'failed');
        return null;
      }
      const data: Capacity = await response.json();
      setCapacity(data);
      setProblem(null);
      return data;
    } catch {
      setProblem('failed');
      return null;
    }
  }, []);

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 2000);
    return () => clearInterval(timer);
  }, [refresh]);

  const limit = capacity?.limits[type];
  const max = capacity ? maxFor(capacity, type) : 0;
  const full = limit?.room === 0;
  const blocked = problem !== null || full;
  const load = capacity ? capacity.on_road + capacity.waiting : 0;
  // Other types with a higher limit may still have room, so the type stays selectable.
  const others = capacity ? TYPES.filter((t) => capacity.limits[t.value].room > 0).map((t) => t.many) : [];
  const chosen = TYPES.find((t) => t.value === type)!;
  const number = Number(count);
  const invalid = !blocked && capacity !== null && !(Number.isInteger(number) && number >= 1 && number <= max);

  // A refusal or range error written for an earlier range would contradict the help text.
  useEffect(() => {
    if (note?.kind === 'error' && note.max !== max) setNote(null);
  }, [note, max]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || blocked || !capacity) return;
    if (invalid) {
      setNote({ kind: 'error', text: `Enter a whole number from 1 to ${max}.`, max });
      return;
    }
    setBusy(true);
    setNote(null);
    let result: { ok: boolean; text: string };
    try {
      const response = await request('/inject', { count: number, vehicle_type: type });
      const data = await response.json().catch(() => ({}));
      if (response.ok) {
        result = { ok: true, text: `Added ${data.added} ${data.added === 1 ? chosen.one : chosen.many}. They enter the road over the next few seconds.` };
      } else {
        result = {
          ok: false,
          text: response.status === 409 ? NOT_CONNECTED : typeof data.detail === 'string' ? data.detail : 'The vehicles could not be added. Try again.',
        };
      }
    } catch {
      result = { ok: false, text: 'The server did not answer. Check the connection and try again.' };
    }
    const latest = await refresh();
    setNote(result.ok
      ? { kind: 'success', text: result.text }
      : { kind: 'error', text: result.text, max: latest ? maxFor(latest, type) : max });
    setBusy(false);
  }

  return (
    <Card title="Add cars" subtitle="Add traffic and watch how the signals respond.">
      {!capacity && !problem && <StateMessage kind="loading">Checking room on the road</StateMessage>}
      {problem && (
        <p role="alert" className="mb-gutter-md flex gap-gutter-sm font-bold text-status-high-text">
          <AlertTriangle size={20} className="mt-0.5 shrink-0" aria-hidden="true" />
          {problem === 'offline' ? NOT_CONNECTED : 'Could not read the room on the road. Trying again.'}
        </p>
      )}
      {capacity && limit && (
        <>
          <dl className="grid grid-cols-2 gap-gutter-md">
            <div>
              <dt className="text-label-sm text-on-surface-variant">Vehicles</dt>
              <dd className="text-headline-md tabular-nums">{load} in total</dd>
              <dd className="text-label-sm">Limit for adding {chosen.many}: {limit.cap}</dd>
              <dd className="text-label-sm text-on-surface-variant">{capacity.on_road} on road, {capacity.waiting} waiting to enter</dd>
            </div>
            <div>
              <dt className="text-label-sm text-on-surface-variant">Average wait now</dt>
              <dd className="text-headline-md tabular-nums">{kpis ? `${kpis.average_wait_time.toFixed(1)} s` : '...'}</dd>
              <dd className="text-label-sm text-on-surface-variant">For vehicles on the road</dd>
            </div>
          </dl>

          <form onSubmit={submit} noValidate className="mt-gutter-lg">
            <fieldset disabled={problem !== null} className="grid grid-cols-1 gap-gutter-md disabled:opacity-60 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
              <label className="block">
                <span className="mb-gutter-xs block text-label-sm">Number to add</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={Math.max(max, 1)}
                  step={1}
                  value={count}
                  disabled={full}
                  onChange={(e) => { setCount(e.target.value); setNote(null); }}
                  aria-invalid={invalid}
                  aria-describedby={problem ? undefined : 'add-cars-help'}
                  className={field}
                />
              </label>
              <label className="block">
                <span className="mb-gutter-xs block text-label-sm">Vehicle type</span>
                <select value={type} onChange={(e) => { setType(e.target.value as VehicleType); setNote(null); }} className={field}>
                  {TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                </select>
              </label>
              <button type="submit" className={`${primaryButton} disabled:opacity-60`} disabled={full} aria-disabled={busy}>
                <Plus size={20} aria-hidden="true" />
                {busy ? 'Adding' : 'Add'}
              </button>
            </fieldset>
          </form>

          {!problem && (
            <p id="add-cars-help" className={`mt-gutter-sm text-label-sm ${invalid ? 'font-bold text-status-high-text' : 'text-on-surface-variant'}`}>
              {full
                ? `Limit reached. Adding ${chosen.many} stops at ${limit.cap} vehicles. ${others.length ? `You can still add ${others.join(' or ')}.` : 'Normal traffic still arrives, so the count can go higher.'}`
                : `Enter a number from 1 to ${max}. There is room for ${limit.room} more, and each add is at most ${capacity.max_per_add}.${type === 'bus' ? ' Buses have a lower limit because they take more road.' : ''}`}
            </p>
          )}
        </>
      )}
      <div role="status" aria-live="polite">
        {/* An old refusal would contradict the limit or offline message. */}
        {note && !(blocked && note.kind === 'error') && (
          <p className={`mt-gutter-md flex gap-gutter-sm font-bold ${note.kind === 'success' ? 'text-status-low-text' : 'text-status-high-text'}`}>
            {note.kind === 'success'
              ? <CheckCircle2 size={20} className="mt-0.5 shrink-0" aria-hidden="true" />
              : <AlertTriangle size={20} className="mt-0.5 shrink-0" aria-hidden="true" />}
            {note.text}
          </p>
        )}
      </div>
    </Card>
  );
}
