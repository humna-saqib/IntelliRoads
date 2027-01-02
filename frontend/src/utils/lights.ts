import type { JunctionLights, SignalPhase } from '../types/traffic';

const SIDES = ['east', 'west', 'north', 'south'] as const;

type Lights = JunctionLights | null | undefined;

/** Which road is open, in words. */
export function lightWords(lights: Lights): string {
  if (!lights) return 'Lights not known';
  if (SIDES.some((side) => lights[side] === 'YELLOW')) return 'Changing';
  const open = SIDES.filter((side) => lights[side] === 'GREEN').join(' and ');
  return open ? `${open.charAt(0).toUpperCase()}${open.slice(1)} green` : 'All red';
}

/** One colour for the whole junction: yellow while changing, green while a road is open. */
export function lightPhase(lights: Lights): SignalPhase | undefined {
  if (!lights) return undefined;
  return (['YELLOW', 'GREEN'] as const).find((phase) => SIDES.some((side) => lights[side] === phase)) ?? 'RED';
}
