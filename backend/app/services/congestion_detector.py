"""
IntelliRoads – Congestion detector service.

Evaluates per-lane density against a fixed threshold and maintains
an internal event log so resolutions can be tracked.
"""

from __future__ import annotations

import time
import uuid
from typing import Dict, List, Optional

from app.core.threshold_config import ThresholdConfigService
from app.models.congestion import CongestionEvent, CongestionResponse, CongestionStatus
from app.models.density import DensityResponse
from app.utils.logger import get_logger

logger = get_logger(__name__)

# ---------------------------------------------------------------------------
# CD-02: lane_id -> compass direction of approach, derived from each lane's
# geometry in sumo/network/intelliroads.net.xml (which side of the
# intersection the lane approaches from).
# ---------------------------------------------------------------------------
_LANE_DIRECTION: Dict[str, str] = {
    "lane_A_west_in": "W",
    "lane_A_north_in": "N",
    "lane_AB_west": "E",
    "lane_AD_north": "S",
    
    "lane_AB_east": "W",
    "lane_B_north_in": "N",
    "lane_B_east_in": "E",
    "lane_BC_north": "S",
    
    "lane_CD_east": "W",
    "lane_BC_south": "N",
    "lane_C_east_in": "E",
    "lane_C_south_in": "S",
    
    "lane_D_west_in": "W",
    "lane_AD_south": "N",
    "lane_CD_west": "E",
    "lane_D_south_in": "S",
}

# After a person marked an alert resolved, the road must be clear for this long
# without a break before it can get a new alert. One reading is one simulated second.
# The longest light cycle is 130 s (two greens of 60 s, two yellows of 5 s), and a
# queue goes up and down once in each cycle, so a shorter time would be one red light.
CLEAR_SECONDS: int = 150


class CongestionDetector:
    """
    Detects and tracks congestion events for monitored lanes / intersections.

    A lane is declared **CONGESTED** when its density exceeds
    :attr:`CONGESTION_THRESHOLD` vehicles/km.  Once density drops below
    the threshold the event is *resolved* (``resolved_at`` is set) and
    removed from the active set.

    An alert that a person marked resolved stays closed while the road stays
    full. The road is still reported as CONGESTED, with ``resolved_at`` set,
    until it was clear for :data:`CLEAR_SECONDS`.

    Attributes
    ----------
    CONGESTION_THRESHOLD : float
        Density (veh/km) above which a lane is considered congested.
    """

    CONGESTION_THRESHOLD: float = 40.0

    def __init__(self, threshold_config: Optional[ThresholdConfigService] = None) -> None:
        self._active_events: Dict[str, CongestionEvent] = {}
        # Alerts a person marked resolved, and how long each road is clear since.
        self._resolved_events: Dict[str, CongestionEvent] = {}
        self._clear_seconds: Dict[str, int] = {}
        # Optional per-junction threshold overrides (Settings feature).
        # Falls back to CONGESTION_THRESHOLD for every lane if not supplied,
        # i.e. unchanged behavior from before this was configurable.
        self._threshold_config = threshold_config
        logger.info(
            f"CongestionDetector initialised "
            f"(threshold={self.CONGESTION_THRESHOLD} veh/km)."
        )

    def _threshold_for(self, lane_id: str) -> float:
        if self._threshold_config is not None:
            return self._threshold_config.get_for_lane(lane_id).congestion_threshold
        return self.CONGESTION_THRESHOLD

    # ------------------------------------------------------------------
    # Public API
    # ------------------------------------------------------------------

    def detect(self, density_response: DensityResponse) -> CongestionResponse:
        """
        Evaluate all lane densities and update the active-event register.

        Parameters
        ----------
        density_response : DensityResponse
            Latest density snapshot from :class:`DensityCalculator`.

        Returns
        -------
        CongestionResponse
            All events (active and newly resolved within this tick).
        """
        current_events: List[CongestionEvent] = []
        now = time.time()

        for lane in density_response.lanes:
            event = self.detect_for_intersection(lane.lane_id, lane.density)
            current_events.append(event)

        total_congested = sum(
            1
            for e in current_events
            if e.status == CongestionStatus.CONGESTED
        )

        logger.debug(
            f"detect(): {total_congested} congested lane(s) of "
            f"{len(density_response.lanes)} monitored."
        )

        return CongestionResponse(
            events=current_events,
            total_congested=total_congested,
            timestamp=now,
        )

    def detect_for_intersection(
        self, intersection_id: str, density: float
    ) -> CongestionEvent:
        """
        Check a single intersection/lane for congestion and update state.

        Parameters
        ----------
        intersection_id : str
            Lane or intersection identifier.
        density : float
            Current density in veh/km.

        Returns
        -------
        CongestionEvent
        """
        now = time.time()
        threshold = self._threshold_for(intersection_id)
        is_over_threshold = density > threshold
        direction = _LANE_DIRECTION.get(intersection_id)

        if intersection_id in self._resolved_events:
            if is_over_threshold:
                self._clear_seconds[intersection_id] = 0
                resolved = self._resolved_events[intersection_id].model_copy(
                    update={"density_value": density, "threshold": threshold}
                )
                self._resolved_events[intersection_id] = resolved
                return resolved
            self._clear_seconds[intersection_id] += 1
            if self._clear_seconds[intersection_id] >= CLEAR_SECONDS:
                del self._resolved_events[intersection_id]

        if is_over_threshold:
            if intersection_id not in self._active_events:
                # New congestion event with unique ID
                event_id = f"evt_{intersection_id}_{uuid.uuid4().hex[:8]}"
                event = CongestionEvent(
                    id=event_id,
                    intersection_id=intersection_id,
                    status=CongestionStatus.CONGESTED,
                    density_value=density,
                    threshold=threshold,
                    timestamp=now,
                    resolved_at=None,
                    direction=direction,
                )
                self._active_events[intersection_id] = event
                logger.warning(
                    f"Congestion DETECTED at {intersection_id} [id={event_id}] "
                    f"(direction={direction or 'unknown'}): "
                    f"density={density:.1f} veh/km "
                    f"(threshold={threshold})"
                )
            else:
                # Update density on existing event
                existing = self._active_events[intersection_id]
                updated = existing.model_copy(
                    update={"density_value": density, "resolved_at": None}
                )
                self._active_events[intersection_id] = updated
            return self._active_events[intersection_id]
        else:
            if intersection_id in self._active_events:
                # Resolve existing event
                existing = self._active_events.pop(intersection_id)
                resolved_event = existing.model_copy(
                    update={
                        "status": CongestionStatus.CLEAR,
                        "density_value": density,
                        "resolved_at": now,
                    }
                )
                logger.info(
                    f"Congestion RESOLVED at {intersection_id}: "
                    f"density={density:.1f} veh/km"
                )
                return resolved_event
            else:
                # No event – return a clean CLEAR record
                return CongestionEvent(
                    id=f"clr_{intersection_id}",
                    intersection_id=intersection_id,
                    status=CongestionStatus.CLEAR,
                    density_value=density,
                    threshold=threshold,
                    timestamp=now,
                    resolved_at=None,
                    direction=direction,
                )

    def resolve_event(
        self, event_id_or_intersection_id: str, keep_closed: bool = True
    ) -> Optional[CongestionEvent]:
        """
        Manually resolve an active congestion event by event ID or intersection/lane ID.

        With *keep_closed* the road gets no new alert until it was really clear.
        Resolving the same alert again returns the first result.
        """
        def find(events: Dict[str, CongestionEvent]) -> Optional[str]:
            return next((k for k, ev in events.items() if event_id_or_intersection_id in (k, ev.id)), None)

        target_key = find(self._active_events)
        if target_key is not None:
            resolved = self._active_events.pop(target_key).model_copy(update={"resolved_at": time.time()})
            if keep_closed:
                self._resolved_events[target_key] = resolved
                self._clear_seconds[target_key] = 0
            logger.info(
                f"Congestion MANUALLY RESOLVED at {target_key} (id={resolved.id})"
            )
        else:
            target_key = find(self._resolved_events)
            if target_key is None:
                return None
            resolved = self._resolved_events[target_key]
        return resolved.model_copy(update={"status": CongestionStatus.CLEAR})

    def is_congested(self, lane_id: str) -> bool:
        """
        Return ``True`` if *lane_id* currently has an active congestion event.

        Parameters
        ----------
        lane_id : str

        Returns
        -------
        bool
        """
        return lane_id in self._active_events

    def get_all_active(self) -> List[CongestionEvent]:
        """
        Return all currently active (unresolved) congestion events.

        Returns
        -------
        List[CongestionEvent]
        """
        return list(self._active_events.values())

