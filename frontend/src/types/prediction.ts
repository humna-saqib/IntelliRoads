export interface JunctionEstimate {
  id: string;
  now: number;
  expected: number;
  change: 'about the same' | 'a little more' | 'a little less';
}

export interface Prediction {
  status: 'ready' | 'collecting' | 'unavailable';
  message: string;
  note: string;
  reading: string; // how to read the numbers; empty unless status is "ready"
  made_at: number | null;
  junctions: JunctionEstimate[]; // empty unless status is "ready"
  accuracy: { checks: number; minutes: number; error: number; simple_error: number } | null;
}
