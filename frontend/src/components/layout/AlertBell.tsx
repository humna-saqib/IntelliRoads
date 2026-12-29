import { useEffect, useLayoutEffect, useReducer, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { AlertTriangle, Bell, Siren, X } from 'lucide-react';
import clsx from 'clsx';
import { useTraffic } from '../../context/TrafficContext';
import {
  alertReducer, isNewJam, messageText, nameOf, roads, seenIds, startState, timeAgo, vehicleKey, vehiclesOf,
} from '../../utils/alerts';
import { junctionFor } from '../../utils/junctions';
import StateMessage from '../ui/StateMessage';

const MESSAGE_MS = 5000;
const SHOWN = 5;
const BELL_ID = 'alert-bell';
export const SEEN_KEY = 'intelliroads_seen_alerts';

function loadState() {
  try {
    return startState(JSON.parse(sessionStorage.getItem(SEEN_KEY) ?? '[]'));
  } catch {
    return startState([]);
  }
}

const vehicleWord = (type: string) =>
  type === 'UNKNOWN' ? 'Emergency vehicle' : type === 'FIRETRUCK' ? 'Fire truck' : type === 'POLICE' ? 'Police car' : type.charAt(0) + type.slice(1).toLowerCase();

/** One message. The time stops while the mouse or the keyboard focus is on it. */
function Message({ text, hidden, onDone, onClose }: { text: string; hidden: boolean; onDone: () => void; onClose: () => void }) {
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const left = useRef(MESSAGE_MS);
  const paused = !hidden && (hover || focus);
  const box = useRef<HTMLDivElement>(null);

  // The message can go away while the keyboard is on it. Then the bell gets the focus.
  useLayoutEffect(() => {
    const el = box.current;
    return () => {
      if (el?.contains(document.activeElement)) document.getElementById(BELL_ID)?.focus({ preventScroll: true });
    };
  }, [hidden]);

  useEffect(() => {
    if (paused) return undefined;
    const start = Date.now();
    const timer = setTimeout(onDone, left.current);
    return () => {
      clearTimeout(timer);
      left.current = Math.max(1000, left.current - (Date.now() - start));
    };
  }, [paused, onDone]);

  // The open list already shows it, so then it is only read out.
  if (hidden) return <p className="sr-only">{text}</p>;
  return (
    <div
      ref={box}
      className="enter flex min-h-[52px] items-center gap-gutter-sm rounded border border-status-high bg-surface pl-gutter-sm max-[379px]:gap-0"
      onPointerEnter={(e) => e.pointerType === 'mouse' && setHover(true)}
      onPointerLeave={() => setHover(false)}
      onFocus={() => setFocus(true)}
      onBlur={() => setFocus(false)}
      onKeyDown={(e) => e.key === 'Escape' && onClose()}
    >
      <AlertTriangle size={20} aria-hidden="true" className="shrink-0 text-status-high-text max-[379px]:hidden lg:max-xl:hidden" />
      <p className="flex-1 font-semibold leading-[22px] [text-wrap:balance]">{text}</p>
      <button type="button" onClick={onClose} aria-label="Close message" title="Close" className="ghost inline-flex h-11 w-11 shrink-0 items-center justify-center">
        <X size={20} aria-hidden="true" />
      </button>
    </div>
  );
}

/** The bell, its list, and the message. The message covers only `children`, the plain status texts of the top bar. */
export default function AlertBell({ onOpen, children }: { onOpen: () => void; children: ReactNode }) {
  const { congestion, emergency, isConnected, isLoading, connectionStatus, lastUpdate } = useTraffic();
  const [state, dispatch] = useReducer(alertReducer, undefined, loadState);
  const [open, setOpen] = useState(false);
  const [, tick] = useState(0);
  const { pathname } = useLocation();
  const root = useRef<HTMLDivElement>(null);
  const bell = useRef<HTMLButtonElement>(null);
  const [dismiss] = useState(() => () => dispatch({ type: 'dismiss' }));

  // Before the first simulation step the server sends an empty object.
  useEffect(() => {
    if (congestion?.events) dispatch({ type: 'snapshot', congestion });
  }, [congestion]);

  useEffect(() => {
    const onResolved = (e: Event) => dispatch({ type: 'resolved', lane: (e as CustomEvent<string>).detail });
    window.addEventListener('intelliroads:resolved', onResolved);
    return () => window.removeEventListener('intelliroads:resolved', onResolved);
  }, []);

  const jams = Object.values(state.jams).filter((jam) => jam.endedAt === null);
  const vehicles = vehiclesOf(emergency);
  const count = jams.filter(isNewJam).length + vehicles.filter((v) => !state.seenVehicles.includes(vehicleKey(v))).length;

  // Opening marks everything as seen, also what arrives while the list is open.
  useEffect(() => {
    if (open && count > 0) dispatch({ type: 'seen', vehicles: vehiclesOf(emergency).map(vehicleKey) });
  }, [open, count, emergency]);

  const seen = JSON.stringify(seenIds(state));
  useEffect(() => {
    if (!state.last) return;
    try {
      sessionStorage.setItem(SEEN_KEY, seen);
    } catch {
      /* storage blocked: remembered until the page is reloaded */
    }
  }, [seen, state.last]);

  useEffect(() => setOpen(false), [pathname]);

  useEffect(() => {
    if (!open) return undefined;
    const onClick = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      bell.current?.focus();
    };
    // Keeps the times and the "no new data" note right when the feed stops.
    const timer = setInterval(() => tick((n) => n + 1), 1000);
    document.addEventListener('click', onClick, true);
    document.addEventListener('keydown', onKey);
    return () => {
      clearInterval(timer);
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('keydown', onKey);
      // Not when the user moved on to another control.
      if (!document.activeElement || document.activeElement === document.body) bell.current?.focus({ preventScroll: true });
    };
  }, [open]);

  const toggle = () => {
    if (!open) onOpen();
    dismiss();
    setOpen(!open);
  };
  const closeMessage = () => {
    dismiss();
    bell.current?.focus({ preventScroll: true });
  };

  // Server time now, so a wrong clock on this computer does not change the ages.
  const now = state.last + (lastUpdate ? (Date.now() - lastUpdate) / 1000 : 0);
  const items = [
    ...jams.map((jam) => ({
      key: jam.junction, jam: true, since: jam.since, title: nameOf(jam.junction), text: `Traffic jam, ${roads(jam)}`,
    })),
    ...vehicles.map((v) => {
      const junction = junctionFor(v.junction_id ?? v.lane_id);
      const word = vehicleWord(v.vehicle_type);
      return {
        key: vehicleKey(v), jam: false, since: v.first_detected_at,
        title: junction ? nameOf(junction) : 'On the road',
        text: junction ? `${word} heading here` : `${word}, not near a junction`,
      };
    }),
  ].sort((a, b) => b.since - a.since);

  const loaded = Boolean(congestion?.events);
  const stale = lastUpdate !== null && Date.now() - lastUpdate > 10_000;
  const lost = (!isConnected && connectionStatus !== 'connecting') || stale;
  const lostText = stale || !loaded ? 'Live feed lost. This list may be old.' : 'Live feed lost. Refreshing every 3 s.';
  const label = `Alert list, ${count || 'none'} new`;

  return (
    <>
      <div className="flex flex-1 items-center justify-end gap-gutter-sm self-stretch lg:relative">
        {/* Faded, not removed, so half covered words never show and screen readers do not read them again. */}
        <div className={clsx('flex items-center gap-gutter-sm', state.message && !open && 'max-[1519px]:opacity-0')}>{children}</div>
        {/* Always on the page, so screen readers notice new text. It stays inside the top bar, so it covers no button. */}
        <div role="status" className="absolute left-gutter-sm right-[68px] top-1/2 ml-auto -translate-y-1/2 lg:left-0 lg:right-0 sm:max-w-[360px] lg:ml-0 lg:max-w-[300px]">
          {state.message && (
            <Message key={state.message.id} text={messageText(state.jams[state.message.junction])} hidden={open} onDone={dismiss} onClose={closeMessage} />
          )}
        </div>
      </div>
      <div
        ref={root}
        onBlur={(e) => {
          if (e.relatedTarget && !root.current?.contains(e.relatedTarget)) setOpen(false);
        }}
      >
        <button
          ref={bell}
          id={BELL_ID}
          type="button"
          onClick={toggle}
          aria-label={label}
          title={label}
          aria-expanded={open}
          aria-controls={open ? 'alert-list' : undefined}
          className="ghost relative flex h-11 w-11 shrink-0 items-center justify-center"
        >
          <Bell size={20} aria-hidden="true" />
          {count > 0 && (
            <span aria-hidden="true" className="absolute right-0 top-0 flex h-5 min-w-5 items-center justify-center rounded-full bg-status-high px-1 text-label-sm font-bold tabular-nums text-on-status-high">
              {count > 9 ? '9+' : count}
            </span>
          )}
        </button>

        {open && (
          <section
            id="alert-list"
            aria-label="Latest alerts"
            className="enter glass !absolute inset-x-0 top-full mt-gutter-sm flex max-h-[calc(100dvh-176px)] flex-col rounded-xl sm:left-auto sm:w-[384px] lg:max-h-[calc(100dvh-104px)]"
          >
            <h2 className="px-gutter-md pb-gutter-sm pt-gutter-md text-headline-sm">Latest alerts</h2>
            {lost && loaded && (
              <p role="status" className="px-gutter-md pb-gutter-sm font-bold text-status-high-text">{lostText}</p>
            )}
            <div className="min-h-0 overflow-y-auto">
              {!loaded ? (
                <StateMessage kind={isLoading ? 'loading' : 'error'}>
                  {isLoading ? 'Loading alerts' : 'Live feed lost. No alerts could be loaded.'}
                </StateMessage>
              ) : items.length === 0 ? (
                !lost && <StateMessage kind="success">No alerts right now</StateMessage>
              ) : (
                <ul>
                  {items.slice(0, SHOWN).map((item) => {
                    const Icon = item.jam ? AlertTriangle : Siren;
                    return (
                      <li key={item.key} className="flex gap-gutter-md border-t border-outline-variant px-gutter-md py-gutter-sm">
                        <Icon size={20} aria-hidden="true" className={clsx('mt-0.5 shrink-0', item.jam ? 'text-status-high-text' : 'text-emergency')} />
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold">{item.title}</p>
                          <p className={item.jam ? 'text-status-high-text' : 'text-emergency'}>{item.text}</p>
                        </div>
                        <p className="shrink-0 tabular-nums text-on-surface-variant">{timeAgo(now - item.since)}</p>
                      </li>
                    );
                  })}
                </ul>
              )}
              {items.length > SHOWN && (
                <p className="border-t border-outline-variant px-gutter-md py-gutter-sm text-on-surface-variant">{items.length - SHOWN} more not shown here</p>
              )}
            </div>
            <Link
              to="/alerts"
              onClick={() => setOpen(false)}
              className="ghost flex min-h-[48px] shrink-0 items-center justify-center border-t border-outline-variant text-label-lg text-primary underline underline-offset-4"
            >
              See all alerts
            </Link>
          </section>
        )}
      </div>

    </>
  );
}
