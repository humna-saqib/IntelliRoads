import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, Trophy } from 'lucide-react';
import type { CompareResult, Side, SideResult } from '../../services/compare';
import { MapKey } from '../map/LiveMap';
import { VehicleDefs } from '../map/vehicles';
import type { Zoom } from '../map/useMapZoom';
import { primaryButton, quietButton } from '../ui/buttons';
import PlaybackMap from './PlaybackMap';
import { SPEEDS, openRecording, usePlayer } from './playback';
import { loadDrawings } from './sprites';

export const SIDES: { side: Side; label: string }[] = [
  { side: 'fixed', label: 'Fixed timing' },
  { side: 'ddqn', label: 'DDQN AI' },
];

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const spoken = (s: number) => `${Math.floor(s / 60)} minutes ${s % 60} seconds`;

/** The live numbers of one side at this second. */
function liveNumbers({ series }: SideResult, second: number) {
  const outside = series.waiting_to_enter[second];
  return [
    { name: 'Average wait so far', value: `${series.avg_wait[second].toFixed(1)} s` },
    { name: 'Stopped vehicles now', value: series.stopped[second], note: outside ? `and ${outside} waiting to enter` : undefined },
    { name: 'Vehicles finished', value: series.finished[second] },
  ];
}

/** Two maps, one clock: the same traffic under both kinds of light control. */
export default function ComparePlayer({ result, autoPlay }: { result: CompareResult; autoPlay: boolean }) {
  const player = usePlayer(result.seconds, autoPlay);
  const [zoom, setZoom] = useState<Zoom>({ k: 1, x: 0, y: 0 });
  const zoomState = useMemo((): [Zoom, typeof setZoom] => [zoom, setZoom], [zoom]);
  const recordings = useMemo(() => ({ fixed: openRecording(result, 'fixed'), ddqn: openRecording(result, 'ddqn') }), [result]);

  const uid = `cmp${useId().replace(/:/g, '')}`;
  const art = useRef<SVGSVGElement>(null);
  const [drawings, setDrawings] = useState<Map<string, HTMLImageElement> | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let here = true;
    loadDrawings(art.current!.querySelector('defs')!, uid).then((d) => here && setDrawings(d), () => here && setFailed(true));
    return () => { here = false; };
  }, [uid]);

  const { second } = player;
  const numbers = SIDES.map(({ side, label }) => ({ side, label, values: liveNumbers(result[side], second) }));
  const PlayIcon = player.playing ? Pause : Play;
  return (
    <section aria-label="Playback" className="flex flex-col gap-gutter-md">
      <svg ref={art} width="0" height="0" className="absolute" aria-hidden="true"><VehicleDefs uid={uid} /></svg>

      <div className="glass !sticky top-20 z-20 flex flex-wrap items-center gap-gutter-sm rounded-lg p-gutter-sm lg:top-24">
        <button type="button" aria-label={player.playing ? 'Pause' : 'Play'} className={`${primaryButton} !px-gutter-md sm:min-w-[112px]`} onClick={player.toggle}>
          <PlayIcon size={20} aria-hidden="true" />
          <span className="hidden sm:inline">{player.playing ? 'Pause' : 'Play'}</span>
        </button>
        <button type="button" aria-label="Restart" className={`${quietButton} !px-gutter-md`} onClick={player.restart}>
          <RotateCcw size={20} aria-hidden="true" />
          <span className="hidden sm:inline">Restart</span>
        </button>
        <div className="order-1 flex w-full min-w-0 items-center gap-gutter-md px-gutter-sm md:order-none md:w-auto md:flex-1">
          <input
            type="range"
            aria-label="Time"
            min={0}
            max={result.seconds}
            step={1}
            value={second}
            onChange={(e) => player.seek(Number(e.target.value))}
            aria-valuetext={`${spoken(second)} of ${spoken(result.seconds)}`}
            className="h-11 min-w-0 flex-1 cursor-pointer accent-primary"
          />
          <span className="whitespace-nowrap tabular-nums" aria-hidden="true">{clock(second)} / {clock(result.seconds)}</span>
        </div>
        <div role="group" aria-label="Playback speed" className="seg flex-1 md:flex-none">
          {SPEEDS.map((s) => (
            <button key={s} type="button" aria-pressed={player.speed === s} onClick={() => player.setSpeed(s)} className="flex-1">
              {s}x
            </button>
          ))}
        </div>
      </div>

      {failed && <p role="alert" className="font-bold text-status-high-text">The vehicles could not be drawn in this browser. The numbers below are still right.</p>}

      {/* On a phone the maps are low, so both are in view together, and share one table of numbers. */}
      <div className="grid grid-cols-1 gap-gutter-sm md:grid-cols-2 md:gap-gutter-md">
        {numbers.map(({ side, label, values }) => (
          <section key={side} aria-label={label} className="glass flex min-w-0 flex-col overflow-hidden rounded-lg">
            <div className="flex min-h-[32px] items-center justify-between gap-gutter-sm px-gutter-md md:min-h-[48px] md:py-gutter-sm">
              <h2 className="text-label-lg font-semibold md:text-headline-sm">{label}</h2>
              {result.verdict.winner === side && (
                <span className="flex items-center gap-gutter-xs font-semibold text-status-low-text">
                  <Trophy size={20} aria-hidden="true" /> Less waiting
                </span>
              )}
            </div>
            <div className="h-[clamp(150px,calc((100vh-384px)/2),200px)] md:h-[clamp(300px,calc(100vh-320px),560px)]">
              <PlaybackMap label={label} recording={recordings[side]} now={player.now} onFrame={player.onFrame} drawings={drawings} zoomState={zoomState} />
            </div>
            <dl className="hidden grid-cols-3 gap-gutter-sm p-gutter-md md:grid">
              {values.map(({ name, value, note }) => (
                <div key={name}>
                  <dt className="min-h-[48px] text-on-surface-variant xl:min-h-0">{name}</dt>
                  <dd className="text-headline-md tabular-nums">{value}</dd>
                  {/* The line is always there, so nothing below moves when vehicles start to wait outside. */}
                  <dd className="min-h-[40px] text-label-sm xl:min-h-[20px] text-on-surface-variant">{note}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>

      <div className="glass overflow-hidden rounded-lg md:hidden">
        <table className="w-full table-fixed text-left">
          <thead>
            <tr className="border-b border-outline-variant">
              <th scope="col" className="p-gutter-sm font-normal text-on-surface-variant">Live numbers</th>
              {numbers.map(({ side, label }) => <th key={side} scope="col" className="p-gutter-sm text-right font-semibold">{label}</th>)}
            </tr>
          </thead>
          <tbody>
            {numbers[0].values.map(({ name }, row) => (
              <tr key={name} className="border-b border-outline-variant last:border-b-0">
                <th scope="row" className="p-gutter-sm font-normal">{name}</th>
                {numbers.map(({ side, values }) => (
                  <td key={side} className="p-gutter-sm text-right align-top font-semibold tabular-nums">
                    {values[row].value}
                    {'note' in values[row] && <span className="block min-h-[40px] text-label-sm font-normal text-on-surface-variant">{values[row].note}</span>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="text-on-surface-variant">Choose A, B, C or D on a map to see that junction close up on both maps.</p>
      <MapKey>
        <li className="flex items-center gap-gutter-xs">
          <svg width="16" height="16" viewBox="-8 -8 16 16" aria-hidden="true"><circle r="6.5" fill="none" stroke="#1668e3" strokeWidth="2" /></svg>
          Blue ring: emergency vehicle
        </li>
        {[
          { word: 'Green arrow: go', d: 'M4 2L14 8L4 14Z', tone: 'low' },
          { word: 'Yellow bar: change', d: 'M5 2H11V14H5Z', tone: 'medium' },
          { word: 'Red bar: stop', d: 'M5 2H11V14H5Z', tone: 'high' },
        ].map(({ word, d, tone }) => (
          <li key={tone} className="flex items-center gap-gutter-xs">
            <svg width="16" height="16" aria-hidden="true"><path d={d} stroke="#232a33" style={{ fill: `rgb(var(--${tone}))` }} /></svg>
            {word}
          </li>
        ))}
      </MapKey>
    </section>
  );
}
