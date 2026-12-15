import React, { useEffect, useState, useCallback } from 'react';
import { fetchAllThresholds, updateJunctionThresholds, type JunctionThresholds } from '../services/api';
import LoadingSpinner from '../components/ui/LoadingSpinner';
import { Settings2, Save, RotateCcw, CheckCircle, AlertTriangle } from 'lucide-react';

const JUNCTION_LABELS: Record<string, string> = {
  junctionA: 'Junction A',
  junctionB: 'Junction B',
  junctionC: 'Junction C',
  junctionD: 'Junction D',
};

type FormState = Record<string, JunctionThresholds>;
type SaveState = Record<string, 'idle' | 'saving' | 'saved' | 'error'>;

export default function SettingsPage() {
  const [loading, setLoading] = useState(true);
  const [original, setOriginal] = useState<FormState>({});
  const [form, setForm] = useState<FormState>({});
  const [saveState, setSaveState] = useState<SaveState>({});
  const [errors, setErrors] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchAllThresholds();
      setOriginal(data);
      setForm(data);
    } catch (err) {
      console.error('Failed to fetch thresholds:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleChange = (junctionId: string, field: keyof JunctionThresholds, value: string) => {
    const num = parseFloat(value);
    setForm((prev) => ({
      ...prev,
      [junctionId]: { ...prev[junctionId], [field]: isNaN(num) ? 0 : num },
    }));
    setSaveState((prev) => ({ ...prev, [junctionId]: 'idle' }));
  };

  const isDirty = (junctionId: string) =>
    JSON.stringify(form[junctionId]) !== JSON.stringify(original[junctionId]);

  const handleReset = (junctionId: string) => {
    setForm((prev) => ({ ...prev, [junctionId]: original[junctionId] }));
    setErrors((prev) => ({ ...prev, [junctionId]: '' }));
    setSaveState((prev) => ({ ...prev, [junctionId]: 'idle' }));
  };

  const handleSave = async (junctionId: string) => {
    const values = form[junctionId];
    if (values.low_threshold >= values.medium_threshold) {
      setErrors((prev) => ({
        ...prev,
        [junctionId]: 'Low threshold must be less than medium threshold.',
      }));
      return;
    }
    setErrors((prev) => ({ ...prev, [junctionId]: '' }));
    setSaveState((prev) => ({ ...prev, [junctionId]: 'saving' }));
    try {
      const saved = await updateJunctionThresholds(junctionId, values);
      setOriginal((prev) => ({ ...prev, [junctionId]: saved }));
      setForm((prev) => ({ ...prev, [junctionId]: saved }));
      setSaveState((prev) => ({ ...prev, [junctionId]: 'saved' }));
      setTimeout(() => {
        setSaveState((prev) => ({ ...prev, [junctionId]: 'idle' }));
      }, 2000);
    } catch (err) {
      console.error(`Failed to save thresholds for ${junctionId}:`, err);
      setErrors((prev) => ({
        ...prev,
        [junctionId]: 'Failed to save — please try again.',
      }));
      setSaveState((prev) => ({ ...prev, [junctionId]: 'error' }));
    }
  };

  if (loading) {
    return <LoadingSpinner label="Loading threshold settings…" center />;
  }

  return (
    <div className="flex flex-col gap-gutter-lg">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-gutter-md bg-surface-container/50 backdrop-blur-xl border border-on-surface/15 glass-card rounded-lg p-gutter-lg">
        <div>
          <h2 className="font-headline text-headline-lg text-on-surface flex items-center gap-gutter-sm">
            <span className="inline-flex items-center justify-center w-9 h-9 rounded-DEFAULT bg-primary-container/60 border border-primary/30 text-primary">
              <Settings2 size={18} aria-hidden="true" />
            </span>
            Intersection Settings
          </h2>
          <p className="font-body text-label-sm text-on-surface-variant mt-1">
            Configure density and congestion thresholds per intersection
          </p>
        </div>
      </div>

      {/* Per-junction threshold cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-gutter-md">
        {Object.keys(form)
          .sort()
          .map((junctionId) => {
            const values = form[junctionId];
            const dirty = isDirty(junctionId);
            const state = saveState[junctionId] ?? 'idle';
            const error = errors[junctionId];

            return (
              <div
                key={junctionId}
                className="bg-surface-container/50 backdrop-blur-xl border border-on-surface/15 glass-card rounded-lg p-gutter-lg"
              >
                <div className="flex items-center justify-between mb-gutter-md">
                  <h3 className="font-headline text-title-md text-on-surface">
                    {JUNCTION_LABELS[junctionId] ?? junctionId}
                  </h3>
                  {!dirty && state === 'idle' && (
                    <span className="font-label text-label-sm text-on-surface-variant uppercase tracking-wide">
                      No unsaved changes
                    </span>
                  )}
                </div>

                <div className="space-y-3">
                  <ThresholdField
                    id={`${junctionId}-low`}
                    label="Low density threshold"
                    hint="Below this, density is LOW (veh/km)"
                    value={values.low_threshold}
                    onChange={(v) => handleChange(junctionId, 'low_threshold', v)}
                  />
                  <ThresholdField
                    id={`${junctionId}-medium`}
                    label="Medium density threshold"
                    hint="Below this, density is MEDIUM; at/above is HIGH (veh/km)"
                    value={values.medium_threshold}
                    onChange={(v) => handleChange(junctionId, 'medium_threshold', v)}
                  />
                  <ThresholdField
                    id={`${junctionId}-congestion`}
                    label="Congestion threshold"
                    hint="Density above this triggers a congestion alert (veh/km)"
                    value={values.congestion_threshold}
                    onChange={(v) => handleChange(junctionId, 'congestion_threshold', v)}
                  />
                </div>

                {error && (
                  <div className="flex items-center gap-1.5 mt-3 text-label-sm text-status-high-text">
                    <AlertTriangle size={14} aria-hidden="true" />
                    {error}
                  </div>
                )}

                <div className="flex items-center gap-gutter-sm mt-gutter-md">
                  <button
                    type="button"
                    disabled={!dirty || state === 'saving'}
                    onClick={() => handleSave(junctionId)}
                    className="inline-flex items-center gap-1.5 min-h-[44px] px-gutter-md rounded-DEFAULT font-label text-label-sm bg-primary/15 text-primary border border-primary/40 hover:bg-primary/25 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    {state === 'saved' ? <CheckCircle size={14} aria-hidden="true" /> : <Save size={14} aria-hidden="true" />}
                    {state === 'saving' ? 'Saving…' : state === 'saved' ? 'Saved' : 'Save changes'}
                  </button>
                  <button
                    type="button"
                    disabled={!dirty}
                    onClick={() => handleReset(junctionId)}
                    className="inline-flex items-center gap-1.5 min-h-[44px] px-gutter-md rounded-DEFAULT font-label text-label-sm text-on-surface-variant hover:text-on-surface hover:bg-on-surface/10 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    <RotateCcw size={14} aria-hidden="true" />
                    Reset
                  </button>
                </div>
              </div>
            );
          })}
      </div>
    </div>
  );
}

function ThresholdField({
  id,
  label,
  hint,
  value,
  onChange,
}: {
  id: string;
  label: string;
  hint: string;
  value: number;
  onChange: (value: string) => void;
}) {
  return (
    <div>
      <label htmlFor={id} className="block font-label text-label-sm text-on-surface mb-1">{label}</label>
      <input
        id={id}
        type="number"
        step="0.1"
        min="0"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full min-h-[44px] px-3 py-2 rounded-DEFAULT bg-surface-container-low/80 border border-outline-variant text-body-md text-on-surface focus:outline-none focus:border-primary transition-colors"
      />
      <p className="font-body text-label-sm text-on-surface-variant mt-1">{hint}</p>
    </div>
  );
}
