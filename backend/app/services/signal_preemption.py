"""
IntelliRoads - Emergency signal preemption.

Changes the real SUMO lights for an approaching emergency vehicle.

Safety rules (same as the signal safety layer):
* a green is never ended before ``min_green_s``;
* yellow is never shortened or skipped;
* phases only advance in programme order.

``MAX_HOLD_S`` limits how long emergency vehicles, one or many, may hold the
same green. Then the lights change and the cross road gets ``CROSS_GREEN_S``
before that direction can be preempted again.

Use once per simulation step: ``plan()`` before the normal controller (so it
leaves these junctions alone), then ``apply()`` after it.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Dict, Iterable, Set, Tuple

from app.models.signal import SignalPhaseType

from app.utils.logger import get_logger

logger = get_logger(__name__)

DETECT_DISTANCE_M = 250.0   # worst case needs 20 s (yellow, min green, yellow) at 10 m/s
MIN_GREEN_S = 10.0
MAX_HOLD_S = 90.0
HOLD_STEP_S = 5.0
CROSS_GREEN_S = 30.0        # a normal programme green


@dataclass
class Target:
    vehicle_id: str
    link_index: int
    distance_m: float


class SignalPreemption:
    def __init__(self, conn: Any, junction_ids: Iterable[str]) -> None:
        self._conn = conn
        self._junctions: Tuple[str, ...] = tuple(junction_ids)
        self._reset()

    def _reset(self) -> None:
        self._phase: Dict[str, Tuple[int, float]] = {}   # junction -> (phase, start time)
        self._targets: Dict[str, Target] = {}
        self._green_states: Dict[Tuple[str, int], str] = {}
        self._hold: Dict[str, float] = {}                # junction -> current green held since
        self._cooldown: Dict[str, int] = {}              # junction -> green phase that hit the limit
        self._last_time = 0.0

    def next_junctions(self, vehicle_ids: Iterable[str]) -> Dict[str, Tuple[str, int, float]]:
        """vehicle id -> (next signalised junction, link index, distance in metres)."""
        result: Dict[str, Tuple[str, int, float]] = {}
        for vid in vehicle_ids:
            try:
                upcoming = self._conn.vehicle.getNextTLS(vid)
            except Exception as exc:  # noqa: BLE001 - vehicle may have just left
                logger.debug(f"getNextTLS failed for {vid}: {exc}")
                continue
            if upcoming and upcoming[0][0] in self._junctions:
                junction, index, distance = upcoming[0][:3]
                result[vid] = (junction, int(index), float(distance))
        return result

    @property
    def held_junctions(self) -> Set[str]:
        """Junctions the normal controller must not touch this step."""
        return set(self._targets) | set(self._cooldown)

    def plan(self, approaching: Dict[str, Tuple[str, int, float]], sim_time: float) -> Dict[str, Target]:
        """Choose one vehicle per junction. Returns junction -> target."""
        if sim_time < self._last_time:   # simulation was restarted
            self._reset()
        self._last_time = sim_time
        self._observe(sim_time)

        targets: Dict[str, Target] = {}
        for vid, (junction, index, distance) in sorted(approaching.items(), key=lambda item: item[1][2]):
            if distance > DETECT_DISTANCE_M or self._blocked(junction, index):
                continue
            current = self._targets.get(junction)
            # Stay with the vehicle already being served; otherwise take the nearest.
            if junction not in targets or (current and current.vehicle_id == vid):
                targets[junction] = Target(vid, index, distance)

        for junction in set(self._targets) - set(targets):
            self._release(junction, sim_time)
        self._targets = targets
        return targets

    def apply(self, sim_time: float) -> Dict[str, SignalPhaseType]:
        """Drive the lights. Returns junction -> real colour of the vehicle's link."""
        shown: Dict[str, SignalPhaseType] = {}
        for junction, target in list(self._targets.items()):
            try:
                self._drive(junction, target, sim_time)
                colour = self._conn.trafficlight.getRedYellowGreenState(junction)[target.link_index]
            except Exception as exc:  # noqa: BLE001 - never crash the live loop
                logger.error(f"Preemption failed at {junction}: {exc}")
                colour = "r"
            shown[junction] = (
                SignalPhaseType.GREEN if colour in "Gg"
                else SignalPhaseType.YELLOW if colour in "yY"
                else SignalPhaseType.RED
            )
        return shown

    def _observe(self, sim_time: float) -> None:
        for junction in self._junctions:
            try:
                tl = self._conn.trafficlight
                phase = int(tl.getPhase(junction))
                if junction not in self._phase:
                    start = float(tl.getNextSwitch(junction)) - float(tl.getPhaseDuration(junction))
                    self._phase[junction] = (phase, min(max(start, 0.0), sim_time))
                elif self._phase[junction][0] != phase:
                    old_phase, started = self._phase[junction]
                    state = self._green_states.get((junction, old_phase))
                    blocked = self._cooldown.get(junction)
                    # The cross road's green has just ended: the block is over.
                    if state and blocked is not None and old_phase != blocked:
                        del self._cooldown[junction]
                    self._phase[junction] = (phase, sim_time)
                    self._hold.pop(junction, None)          # a new phase, a new clock
                state = tl.getRedYellowGreenState(junction)
                if "y" not in state.lower():
                    self._green_states[(junction, phase)] = state
                    blocked = self._cooldown.get(junction)
                    if blocked is not None and phase != blocked and sim_time - self._phase[junction][1] >= CROSS_GREEN_S:
                        del self._cooldown[junction]
            except Exception as exc:  # noqa: BLE001
                logger.warning(f"Could not read signal {junction}: {exc}")

    def _drive(self, junction: str, target: Target, sim_time: float) -> None:
        tl = self._conn.trafficlight
        state = tl.getRedYellowGreenState(junction)
        phase, start = self._phase[junction]
        elapsed = sim_time - start

        if state[target.link_index] in "Gg":
            held = self._hold.get(junction)
            if held is None:            # the clock belongs to the green, not the vehicle
                held = self._hold[junction] = sim_time
            if sim_time - held < MAX_HOLD_S:
                tl.setPhaseDuration(junction, max(HOLD_STEP_S, MIN_GREEN_S - elapsed))
                return
            logger.warning(f"Preemption limit reached at {junction}; giving the cross road a green.")
            self._cooldown[junction] = phase
            self._next_phase(junction, phase)
            return

        if "y" not in state.lower() and elapsed >= MIN_GREEN_S:
            self._next_phase(junction, phase)

    def _next_phase(self, junction: str, phase: int) -> None:
        tl = self._conn.trafficlight
        programs = tl.getAllProgramLogics(junction)
        current = tl.getProgram(junction)
        logic = next((p for p in programs if p.programID == current), programs[0])
        tl.setPhase(junction, (phase + 1) % len(logic.phases))   # the programme's own yellow

    def _blocked(self, junction: str, link_index: int) -> bool:
        """True while this direction must wait for the cross road."""
        phase = self._cooldown.get(junction)
        if phase is None:
            return False
        logic_state = self._green_states.get((junction, phase), "")
        return logic_state[link_index : link_index + 1] in ("G", "g")

    def _release(self, junction: str, sim_time: float) -> None:
        """Give the junction back without ending a green before the minimum."""
        try:
            tl = self._conn.trafficlight
            if "y" in tl.getRedYellowGreenState(junction).lower():
                return
            elapsed = sim_time - self._phase[junction][1]
            tl.setPhaseDuration(junction, max(HOLD_STEP_S, MIN_GREEN_S - elapsed))
        except Exception as exc:  # noqa: BLE001
            logger.warning(f"Could not release {junction}: {exc}")
