"""
IntelliRoads - The real light of every road into a junction.

``signals`` only says whether a junction is in a green or a yellow phase. This
reads the colour each road has in SUMO, named by the side the traffic comes from.

Call it after the simulation step and before a controller acts. SUMO changes its
lights at the start of a step, so this is the colour the vehicles had while they
drove to the places they are in now. A change made by a controller later in the
same tick only matters for the next movement, and the next reading has it.
"""

from __future__ import annotations

from typing import Any, Dict, Iterable, List

from app.models.signal import SignalPhaseType
from app.utils.logger import get_logger

logger = get_logger(__name__)

Lights = Dict[str, str]     # side -> GREEN / YELLOW / RED

_COLOURS = {
    "G": SignalPhaseType.GREEN.value, "g": SignalPhaseType.GREEN.value,
    "Y": SignalPhaseType.YELLOW.value, "y": SignalPhaseType.YELLOW.value,
    "r": SignalPhaseType.RED.value,
}


class ApproachLights:
    def __init__(self, conn: Any, junction_ids: Iterable[str]) -> None:
        self._conn = conn
        self._junctions = tuple(junction_ids)
        self._links: Dict[str, Dict[str, int]] = {}     # junction -> side -> link index

    def read(self) -> Dict[str, Lights]:
        """Junction -> lights. A junction that cannot be read is left out."""
        lights: Dict[str, Lights] = {}
        for junction in self._junctions:
            try:
                if junction not in self._links:
                    self._links[junction] = self._find_links(junction)
                state = self._conn.trafficlight.getRedYellowGreenState(junction)
                lights[junction] = {side: _COLOURS[state[i]] for side, i in self._links[junction].items()}
            except Exception as exc:  # noqa: BLE001 - never crash the live loop
                logger.warning(f"Could not read the lights of {junction}: {exc!r}")
        return lights

    def _find_links(self, junction: str) -> Dict[str, int]:
        """Every road has one lane and only goes straight on, so it has one link."""
        sides: Dict[str, int] = {}
        for index, links in enumerate(self._conn.trafficlight.getControlledLinks(junction)):
            if links:
                sides[_comes_from(self._conn.lane.getShape(links[0][0]))] = index
        if len(sides) != 4:
            raise ValueError(f"expected 4 roads, found {sorted(sides)}")
        return sides


def _comes_from(shape: List[Any]) -> str:
    """The side a lane comes from, by its direction at the stop line."""
    (x0, y0), (x1, y1) = shape[-2][:2], shape[-1][:2]
    dx, dy = x1 - x0, y1 - y0
    if abs(dx) > abs(dy):
        return "west" if dx > 0 else "east"
    return "south" if dy > 0 else "north"
