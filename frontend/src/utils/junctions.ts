// Which junction each monitored lane leads into (mirrors backend/app/core/junctions.py).
export const JUNCTION_LANES: Record<string, string[]> = {
  junctionA: ['lane_A_west_in', 'lane_A_north_in', 'lane_AB_west', 'lane_AD_north'],
  junctionB: ['lane_AB_east', 'lane_B_east_in', 'lane_B_north_in', 'lane_BC_north'],
  junctionC: ['lane_CD_east', 'lane_BC_south', 'lane_C_east_in', 'lane_C_south_in'],
  junctionD: ['lane_D_west_in', 'lane_CD_west', 'lane_AD_south', 'lane_D_south_in'],
};

export const JUNCTION_NAMES: Record<string, string> = {
  junctionA: 'Northwest Square',
  junctionB: 'Northeast Plaza',
  junctionC: 'Southeast Gateway',
  junctionD: 'Southwest Crossing',
};

/** Junction id for a lane id or a junction id, or undefined if unknown. */
export function junctionFor(id: string): string | undefined {
  if (id in JUNCTION_LANES) return id;
  return Object.keys(JUNCTION_LANES).find((j) => JUNCTION_LANES[j].includes(id));
}

/** Readable name, e.g. "Northeast Plaza (B)". Unknown ids are returned as they are. */
export function junctionName(id: string): string {
  if (!id) return 'Unknown Junction';
  const junction = junctionFor(id);
  return junction ? `${JUNCTION_NAMES[junction]} (${junction.slice(-1)})` : id;
}
