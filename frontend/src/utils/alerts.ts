import type { CongestionResponse, EmergencyResponse, EmergencyVehicleState } from '../types/traffic';
import { JUNCTION_NAMES, junctionFor } from './junctions';

/** A junction that gets busy again within this time (seconds) is still the same jam. */
const SAME_JAM_SECONDS = 30;
/** After a message, a junction gets no other message for this time (seconds). */
const QUIET_SECONDS = 120;

/** All jammed roads of one junction. Times are server times in seconds. */
export interface Jam {
  junction: string;
  since: number;
  /** Jammed lane -> server event id. */
  lanes: Record<string, string>;
  /** Lanes the user marked resolved. */
  known: string[];
  seen: boolean;
  /** The message was shown, or none is needed. */
  told: boolean;
  /** Time of the last message for this junction, also for earlier jams. */
  toldAt: number | null;
  endedAt: number | null;
}

export interface AlertState {
  /** Time of the last snapshot, 0 before the first one. */
  last: number;
  jams: Record<string, Jam>;
  seenVehicles: string[];
  /** Event ids already seen or resolved before a page reload. */
  stored: string[];
  message: { id: string; junction: string } | null;
}

export type AlertAction =
  | { type: 'snapshot'; congestion: CongestionResponse }
  | { type: 'seen'; vehicles: string[] }
  | { type: 'resolved'; lane: string }
  | { type: 'dismiss' };

export const nameOf = (junction: string) => JUNCTION_NAMES[junction] ?? junction;
export const roads = (jam: Jam) => {
  const n = Object.keys(jam.lanes).length;
  return `${n} ${n === 1 ? 'road' : 'roads'}`;
};
export const messageText = (jam: Jam) => `${nameOf(jam.junction)} is congested, ${roads(jam)}`;
export const isNewJam = (jam: Jam) =>
  jam.endedAt === null && !jam.seen && Object.keys(jam.lanes).some((lane) => !jam.known.includes(lane));
export const vehicleKey = (v: EmergencyVehicleState) => `${v.vehicle_id}@${v.first_detected_at}`;
export const vehiclesOf = (emergency: EmergencyResponse | null) => emergency?.active_vehicles ?? [];

export function startState(stored: string[]): AlertState {
  return { last: 0, jams: {}, seenVehicles: stored, stored, message: null };
}

const resolvedKey = (id: string) => `resolved ${id}`;

/** What to remember, so a page reload does not make seen alerts new again. */
export function seenIds(state: AlertState): string[] {
  return [
    ...state.seenVehicles,
    ...Object.values(state.jams).flatMap((jam) =>
      Object.entries(jam.lanes)
        .filter(([lane]) => jam.seen || jam.known.includes(lane))
        .map(([, id]) => (jam.seen ? id : resolvedKey(id)))),
  ];
}

function applySnapshot(state: AlertState, { events, timestamp }: CongestionResponse): AlertState {
  // The first REST answer can arrive after a newer live message.
  const age = state.last - timestamp;
  if (age >= 0 && age < 10) return state;

  const active: Record<string, { since: number; lanes: Record<string, string> }> = {};
  for (const e of events) {
    if (e.status !== 'CONGESTED' || e.resolved_at) continue;
    const junction = junctionFor(e.intersection_id) ?? e.intersection_id;
    const since = typeof e.timestamp === 'number' ? e.timestamp : new Date(e.timestamp).getTime() / 1000;
    const group = (active[junction] ??= { since, lanes: {} });
    group.since = Math.min(group.since, since);
    group.lanes[e.intersection_id] = e.id ?? e.intersection_id;
  }

  const jams = { ...state.jams };
  for (const [junction, jam] of Object.entries(jams)) {
    if (!active[junction] && jam.endedAt === null) jams[junction] = { ...jam, lanes: {}, endedAt: timestamp };
  }
  for (const [junction, { since, lanes }] of Object.entries(active)) {
    const old = state.jams[junction];
    const sameEvent = old && Object.keys(lanes).some((lane) => old.lanes[lane] === lanes[lane]);
    // Without a clear reading or a known event, only a jam that started long after the last data is a new one.
    const same = old && (sameEvent || (old.endedAt === null
      ? since - state.last < QUIET_SECONDS
      : since - old.endedAt < SAME_JAM_SECONDS));
    if (same) {
      // "Mark resolved" on a road that is still full opens a new event, but the jam did not start again.
      const resolved = old.endedAt === null && Object.keys(lanes).some((lane) => old.lanes[lane] && old.known.includes(lane));
      jams[junction] = { ...old, lanes, since: sameEvent || resolved ? old.since : since, endedAt: null };
    } else {
      const known = Object.keys(lanes).filter((lane) => state.stored.includes(lanes[lane]) || state.stored.includes(resolvedKey(lanes[lane])));
      // Jams that were there when the page opened are counted, but get no message.
      const toldAt = state.last ? old?.toldAt ?? null : timestamp;
      jams[junction] = {
        junction, since, lanes, known,
        seen: Object.values(lanes).some((id) => state.stored.includes(id)),
        told: toldAt !== null && Math.abs(timestamp - toldAt) < QUIET_SECONDS,
        toldAt,
        endedAt: null,
      };
    }
  }
  const message = state.message && jams[state.message.junction].endedAt === null ? state.message : null;
  return { ...state, last: timestamp, jams, message };
}

/** Shows the oldest jam that has no message yet. Jams that ended or were seen while waiting get none. */
function showNext(state: AlertState): AlertState {
  if (state.message) return state;
  const [next] = Object.values(state.jams).filter((jam) => !jam.told && isNewJam(jam)).sort((a, b) => a.since - b.since);
  if (!next) return state;
  return {
    ...state,
    jams: { ...state.jams, [next.junction]: { ...next, told: true, toldAt: state.last } },
    message: { id: `${next.junction} ${state.last}`, junction: next.junction },
  };
}

export function alertReducer(state: AlertState, action: AlertAction): AlertState {
  switch (action.type) {
    case 'snapshot':
      return showNext(applySnapshot(state, action.congestion));
    case 'seen':
      return {
        ...state,
        seenVehicles: action.vehicles,
        jams: Object.fromEntries(Object.entries(state.jams).map(([j, jam]) => [j, jam.endedAt === null ? { ...jam, seen: true } : jam])),
      };
    case 'resolved': {
      const jam = Object.values(state.jams).find((j) => j.endedAt === null && j.lanes[action.lane]);
      if (!jam) return state;
      const marked = { ...jam, known: [...new Set([...jam.known, action.lane])] };
      const done = state.message?.junction === jam.junction && !isNewJam(marked);
      return showNext({
        ...state,
        jams: { ...state.jams, [jam.junction]: marked },
        message: done ? null : state.message,
      });
    }
    case 'dismiss':
      return showNext({ ...state, message: null });
  }
}

export function timeAgo(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'} ago`;
  const hours = Math.floor(minutes / 60);
  return `${hours} ${hours === 1 ? 'hour' : 'hours'} ago`;
}
