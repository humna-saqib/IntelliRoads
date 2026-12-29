import { getAuthHeaders, handleAuthError } from './api';

export type Side = 'fixed' | 'ddqn';
export type TrafficLevel = 'normal' | 'busy' | 'heavy';

export interface CompareJob {
  id: string;
  status: 'running' | 'done' | 'failed';
  progress: number; // 0 to 1
  traffic: TrafficLevel;
  extra_cars: number;
  started_at: number;
  seconds_taken: number | null;
  error: string | null;
}

export interface CompareOptions {
  levels: { id: TrafficLevel; label: string; scale: number; usual_vehicles_at_start: number }[];
  max_vehicles: number;
  seconds: number;
  warmup_seconds: number;
  latest_job: CompareJob | null;
}

type Series = 'avg_wait' | 'stopped' | 'waiting_to_enter' | 'on_road' | 'finished';

/** First second on the road, start in half metres, then one base 36 character of movement per second. */
export type PackedTrack = [number, number, string] | null;

export interface SideResult {
  summary: {
    avg_wait: number;
    longest_wait: number;
    avg_emergency_wait: number | null;
    finished: number;
    not_finished: number;
    waiting_to_enter: number;
  };
  series: Record<Series, number[]>;
  signals: Record<string, [number, string][]>;
  tracks: PackedTrack[];
}

export interface CompareResult extends Record<Side, SideResult> {
  id: string;
  finished_at: number;
  traffic: TrafficLevel;
  label: string;
  scale: number;
  seed: number;
  seconds: number;
  vehicle_count: number;
  extra_cars: { requested: number; added: number; message: string | null };
  verdict: { winner: Side | 'tie'; headline: string };
  note: string;
  map: {
    routes: { id: string; segments: { lane: string; from: [number, number]; to: [number, number] }[] }[];
    types: { id: string; length: number }[];
    signals: Record<string, string[]>;
  };
  vehicles: [number, number][]; // index in map.types, index in map.routes
}

export interface AverageLevel {
  traffic: TrafficLevel;
  label: string;
  scale: number;
  runs: number;
  wait_fixed: number;
  wait_ddqn: number;
  winner: Side | 'tie';
  percent: number;
  seconds_saved: number; // above 0 when DDQN AI waited less
  seconds_saved_spread: number;
  wins_ddqn: number;
  wins_fixed: number;
  ties: number;
}

export interface CompareAverage {
  made_on: string;
  same_model_as_live: boolean;
  levels: AverageLevel[];
}

export class CompareError extends Error {
  constructor(message: string, readonly status: number, readonly job?: CompareJob) {
    super(message);
  }
}

async function request<T>(path: string, signal?: AbortSignal, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/compare${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { ...getAuthHeaders(), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new CompareError('The server did not answer. Check the connection and try again.', 0);
  }
  if (!response.ok) {
    handleAuthError(response);
    const data = await response.json().catch(() => null);
    const text = typeof data?.detail === 'string' ? data.detail : 'The server could not do this. Please try again.';
    throw new CompareError(text, response.status, data?.job);
  }
  return response.json() as Promise<T>;
}

export const fetchCompareOptions = (signal: AbortSignal) => request<CompareOptions>('/options', signal);
export const fetchCompareAverage = (signal: AbortSignal) => request<CompareAverage>('/average', signal);
export const startCompare = (traffic: TrafficLevel, extra_cars: number) =>
  request<CompareJob>('/jobs', undefined, { traffic, extra_cars });
export const fetchCompareJob = (id: string, signal: AbortSignal) => request<CompareJob>(`/jobs/${id}`, signal);
export const fetchCompareResult = (id: string, signal: AbortSignal) => request<CompareResult>(`/jobs/${id}/result`, signal);
