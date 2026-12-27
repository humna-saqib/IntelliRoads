import { JUNCTION_NAMES, junctionFor } from './junctions';

/** "lane_AB_east" -> "A to B", "lane_A_west_in" -> "Northwest Square, from west". */
export function laneName(id: string): string {
  if (!id) return 'Unknown road';
  const key = id.replace(/^(lane|edge)_/, '').replace(/_\d+$/, '');
  const link = key.match(/^([A-D])([A-D])_(?:north|south|east|west)$/);
  if (link) {
    const [, first, second] = link;
    // The junction a link lane leads into is its far end.
    const to = junctionFor(`lane_${key}`)?.slice(-1) ?? second;
    return `${to === first ? second : first} to ${to}`;
  }
  const arm = key.match(/^([A-D])_(north|south|east|west)_(in|out)$/);
  if (arm) {
    const [, letter, side, way] = arm;
    return `${JUNCTION_NAMES[`junction${letter}`]}, ${way === 'in' ? 'from' : 'to'} ${side}`;
  }
  return id;
}
