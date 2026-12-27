import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { RotateCcw, Save } from 'lucide-react';
import { fetchAllThresholds, updateJunctionThresholds, type JunctionThresholds } from '../services/api';
import PageHeader from '../components/ui/PageHeader';
import StateMessage from '../components/ui/StateMessage';
import { field, primaryButton, quietButton } from '../components/ui/buttons';
import { JUNCTION_NAMES, junctionName } from '../utils/junctions';

const FIELDS: { key: keyof JunctionThresholds; label: string; hint: string }[] = [
  { key: 'low_threshold', label: 'Low density limit', hint: 'Below this, density is Low.' },
  {
    key: 'medium_threshold',
    label: 'Medium density limit',
    hint: 'Below this, density is Medium. At or above it, density is High.',
  },
  { key: 'congestion_threshold', label: 'Congestion limit', hint: 'Density above this raises a congestion alert.' },
];

// Text is kept while typing, so a box can be empty or hold a half typed number.
type Draft = Record<keyof JunctionThresholds, string>;
type SaveState = 'idle' | 'saving' | 'saved';

const toDraft = (t: JunctionThresholds): Draft => ({
  low_threshold: String(t.low_threshold),
  medium_threshold: String(t.medium_threshold),
  congestion_threshold: String(t.congestion_threshold),
});

const toValues = (d: Draft): JunctionThresholds => ({
  low_threshold: Number(d.low_threshold),
  medium_threshold: Number(d.medium_threshold),
  congestion_threshold: Number(d.congestion_threshold),
});

/** The server only accepts numbers above 0, with low below medium. */
function validate(values: JunctionThresholds): string {
  if (FIELDS.some(({ key }) => !(Number.isFinite(values[key]) && values[key] > 0))) {
    return 'Every limit must be a number above 0.';
  }
  if (values.low_threshold >= values.medium_threshold) {
    return 'The low limit must be less than the medium limit.';
  }
  return '';
}

export default function SettingsPage() {
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [original, setOriginal] = useState<Record<string, JunctionThresholds>>({});
  const [form, setForm] = useState<Record<string, Draft>>({});
  const [saveState, setSaveState] = useState<Record<string, SaveState>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [selected, setSelected] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setLoadFailed(false);
    try {
      const data = await fetchAllThresholds();
      setOriginal(data);
      setForm(Object.fromEntries(Object.entries(data).map(([id, t]) => [id, toDraft(t)])));
    } catch (err) {
      console.error('Failed to fetch thresholds:', err);
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const junctions = Object.keys(form).sort();
  const current = form[selected] ? selected : junctions[0];

  const isDirty = (id: string) => FIELDS.some(({ key }) => form[id][key].trim() === '' || Number(form[id][key]) !== original[id][key]);

  const setError = (id: string, message: string) => setErrors((prev) => ({ ...prev, [id]: message }));
  const setState = (id: string, state: SaveState) => setSaveState((prev) => ({ ...prev, [id]: state }));

  const handleChange = (id: string, key: keyof JunctionThresholds, value: string) => {
    setForm((prev) => ({ ...prev, [id]: { ...prev[id], [key]: value } }));
    setError(id, '');
    setState(id, 'idle');
  };

  const handleReset = (id: string) => {
    setForm((prev) => ({ ...prev, [id]: toDraft(original[id]) }));
    setError(id, '');
    setState(id, 'idle');
  };

  const handleSave = async (event: FormEvent, id: string) => {
    event.preventDefault();
    const values = toValues(form[id]);
    const problem = validate(values);
    setError(id, problem);
    if (problem) return;
    setState(id, 'saving');
    try {
      const saved = await updateJunctionThresholds(id, values);
      setOriginal((prev) => ({ ...prev, [id]: saved }));
      setForm((prev) => ({ ...prev, [id]: toDraft(saved) }));
      setState(id, 'saved');
      setTimeout(() => {
        setSaveState((prev) => (prev[id] === 'saved' ? { ...prev, [id]: 'idle' } : prev));
      }, 4000);
    } catch (err) {
      console.error(`Failed to save thresholds for ${id}:`, err);
      setError(id, 'Could not save. Please try again.');
      setState(id, 'idle');
    }
  };

  const header = <PageHeader title="Settings" note="Set the density and congestion limits for each junction." />;

  if (loading || loadFailed || !current) {
    return (
      <div className="flex flex-col gap-gutter-lg">
        {header}
        {loading ? (
          <StateMessage kind="loading">Loading settings</StateMessage>
        ) : (
          <StateMessage
            kind={loadFailed ? 'error' : 'empty'}
            action={
              <button type="button" className={primaryButton} onClick={load}>
                Try again
              </button>
            }
          >
            {loadFailed ? 'Could not load settings.' : 'No junctions to set up yet.'}
          </StateMessage>
        )}
      </div>
    );
  }

  const draft = form[current];
  const dirty = isDirty(current);
  const state = saveState[current] ?? 'idle';
  const saving = state === 'saving';
  const error = errors[current];

  return (
    <div className="flex flex-col gap-gutter-lg">
      {header}

      <div role="group" aria-label="Choose a junction" className="grid grid-cols-2 gap-gutter-sm lg:grid-cols-4">
        {junctions.map((id) => (
          <button
            key={id}
            type="button"
            aria-pressed={id === current}
            onClick={() => setSelected(id)}
            className={`min-h-[64px] rounded-md border px-gutter-md py-gutter-sm text-left ${
              id === current ? 'border-primary bg-primary/10' : 'border-outline-variant hover:bg-on-surface/5'
            }`}
          >
            <span className="block text-label-lg">{JUNCTION_NAMES[id] ?? id}</span>
            <span className={`block text-label-sm ${isDirty(id) ? 'text-status-medium-text' : 'text-on-surface-variant'}`}>
              {isDirty(id) ? 'Not saved' : 'No changes'}
            </span>
          </button>
        ))}
      </div>

      <form noValidate onSubmit={(e) => handleSave(e, current)} className="glass w-full max-w-2xl rounded-xl p-gutter-lg">
        <h2 className="text-headline-md">{junctionName(current)}</h2>
        <p className="mt-gutter-xs text-label-sm text-on-surface-variant">All limits are in vehicles per km.</p>

        <div className="mt-gutter-lg flex flex-col gap-gutter-lg">
          {FIELDS.map(({ key, label, hint }) => {
            const id = `${current}-${key}`;
            return (
              <div key={id}>
                <label htmlFor={id} className="mb-gutter-xs block text-label-lg">
                  {label}
                </label>
                <input
                  id={id}
                  type="number"
                  inputMode="decimal"
                  step="0.1"
                  min="0.1"
                  value={draft[key]}
                  disabled={saving}
                  aria-describedby={`${id}-hint`}
                  onChange={(e) => handleChange(current, key, e.target.value)}
                  className={`${field} tabular-nums`}
                />
                <p id={`${id}-hint`} className="mt-gutter-xs text-label-sm text-on-surface-variant">
                  {hint}
                </p>
              </div>
            );
          })}
        </div>

        {error && <StateMessage kind="error">{error}</StateMessage>}
        {state === 'saved' && <StateMessage kind="success">Saved for {JUNCTION_NAMES[current] ?? current}.</StateMessage>}

        <div className="mt-gutter-lg flex flex-col gap-gutter-sm sm:flex-row">
          <button type="submit" className={primaryButton} disabled={!dirty || saving}>
            <Save size={20} aria-hidden="true" />
            {saving ? 'Saving' : 'Save changes'}
          </button>
          <button type="button" className={quietButton} disabled={!dirty || saving} onClick={() => handleReset(current)}>
            <RotateCcw size={20} aria-hidden="true" />
            Reset
          </button>
        </div>
      </form>
    </div>
  );
}
