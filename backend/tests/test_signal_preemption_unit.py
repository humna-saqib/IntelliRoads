"""Unit tests for emergency signal preemption (no SUMO needed)."""

from __future__ import annotations

from app.models.signal import SignalPhaseType
from app.services.signal_preemption import MAX_HOLD_S, SignalPreemption

STATES = ["GGrr", "yyrr", "rrGG", "rryy"]


class _Lights:
    def __init__(self, phase=0):
        self.phase, self.durations, self.switches = phase, [], []

    def getPhase(self, j):
        return self.phase

    def getRedYellowGreenState(self, j):
        return STATES[self.phase]

    def getNextSwitch(self, j):
        return 30.0

    def getPhaseDuration(self, j):
        return 30.0

    def setPhaseDuration(self, j, value):
        self.durations.append(value)

    def setPhase(self, j, value):
        self.switches.append(value)
        self.phase = value

    def getProgram(self, j):
        return "0"

    def getAllProgramLogics(self, j):
        return [type("Logic", (), {"programID": "0", "phases": STATES})()]


class _Conn:
    def __init__(self, phase=0):
        self.trafficlight = _Lights(phase)


def _run(pre, approaching, t):
    targets = pre.plan(approaching, t)
    return targets, pre.apply(t)


def test_holds_green_when_vehicle_already_has_it():
    conn = _Conn(phase=0)
    pre = SignalPreemption(conn, ["junctionA"])
    _, served = _run(pre, {"amb": ("junctionA", 0, 100.0)}, 20.0)
    assert served == {"junctionA": SignalPhaseType.GREEN}
    assert conn.trafficlight.switches == []
    assert conn.trafficlight.durations


def test_goes_through_yellow_after_minimum_green():
    conn = _Conn(phase=2)          # green for the cross road, started at t=0
    pre = SignalPreemption(conn, ["junctionA"])
    _, served = _run(pre, {"amb": ("junctionA", 0, 100.0)}, 20.0)
    assert served == {"junctionA": SignalPhaseType.RED}   # the cross road is on yellow
    assert conn.trafficlight.switches == [3]      # yellow, never straight to green


def test_never_ends_a_green_before_minimum():
    conn = _Conn(phase=0)
    pre = SignalPreemption(conn, ["junctionA"])
    pre.plan({}, 1.0)
    conn.trafficlight.phase = 2                   # cross road turns green at t=2
    pre.plan({}, 2.0)
    _run(pre, {"amb": ("junctionA", 0, 100.0)}, 5.0)
    assert conn.trafficlight.switches == []


def test_yellow_is_left_alone():
    conn = _Conn(phase=1)
    pre = SignalPreemption(conn, ["junctionA"])
    _run(pre, {"amb": ("junctionA", 2, 100.0)}, 40.0)
    assert conn.trafficlight.switches == []
    assert conn.trafficlight.durations == []


def test_ignores_far_vehicle():
    pre = SignalPreemption(_Conn(), ["junctionA"])
    targets, served = _run(pre, {"amb": ("junctionA", 0, 900.0)}, 20.0)
    assert targets == {} and served == {}


def test_first_vehicle_keeps_priority_over_a_closer_one():
    pre = SignalPreemption(_Conn(), ["junctionA"])
    _run(pre, {"first": ("junctionA", 0, 100.0)}, 20.0)
    targets, _ = _run(pre, {"first": ("junctionA", 0, 90.0), "second": ("junctionA", 2, 10.0)}, 21.0)
    assert targets["junctionA"].vehicle_id == "first"


def test_a_line_of_vehicles_cannot_hold_one_green_for_ever():
    conn = _Conn(phase=0)
    pre = SignalPreemption(conn, ["junctionA"])
    for t in range(20, 20 + int(MAX_HOLD_S) + 1):          # a new ambulance every step
        _run(pre, {f"amb{t}": ("junctionA", 0, 50.0)}, float(t))
    assert conn.trafficlight.switches == [1]               # yellow for the cross road
    targets, _ = _run(pre, {"next": ("junctionA", 0, 50.0)}, 200.0)
    assert targets == {} and pre.held_junctions == {"junctionA"}


def test_blocked_direction_is_served_again_after_the_cross_green():
    conn = _Conn(phase=0)
    pre = SignalPreemption(conn, ["junctionA"])
    stuck = {"amb": ("junctionA", 0, 50.0)}
    _run(pre, stuck, 20.0)
    _run(pre, stuck, 20.0 + MAX_HOLD_S)
    conn.trafficlight.phase = 2                            # cross road green
    pre.plan(stuck, 120.0)
    pre.plan(stuck, 149.0)
    assert pre.held_junctions == {"junctionA"}             # still protected
    targets, _ = _run(pre, stuck, 151.0)
    assert targets["junctionA"].vehicle_id == "amb"


def test_hold_clock_restarts_with_every_new_green():
    conn = _Conn(phase=0)
    pre = SignalPreemption(conn, ["junctionA"])
    _run(pre, {"a": ("junctionA", 0, 50.0)}, 20.0)
    for phase, t in ((1, 40.0), (2, 45.0), (3, 75.0), (0, 80.0)):    # one full cycle
        conn.trafficlight.phase = phase
        pre.plan({}, t)
    _, shown = _run(pre, {"b": ("junctionA", 0, 50.0)}, 20.0 + MAX_HOLD_S + 5)
    assert shown == {"junctionA": SignalPhaseType.GREEN}
    assert conn.trafficlight.switches == []
