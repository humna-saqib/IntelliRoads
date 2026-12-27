"""
IntelliRoads - which junction each monitored lane leads into.

A connector lane belongs to the junction it approaches: ``lane_AB_east``
runs from A to B, so it belongs to junction B.
"""

from __future__ import annotations

from typing import Dict, List

JUNCTION_LANES: Dict[str, List[str]] = {
    "junctionA": ["lane_A_west_in", "lane_A_north_in", "lane_AB_west", "lane_AD_north"],
    "junctionB": ["lane_AB_east", "lane_B_east_in", "lane_B_north_in", "lane_BC_north"],
    "junctionC": ["lane_CD_east", "lane_BC_south", "lane_C_east_in", "lane_C_south_in"],
    "junctionD": ["lane_D_west_in", "lane_CD_west", "lane_AD_south", "lane_D_south_in"],
}

LANE_TO_JUNCTION: Dict[str, str] = {
    lane: junction for junction, lanes in JUNCTION_LANES.items() for lane in lanes
}
