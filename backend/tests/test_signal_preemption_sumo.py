"""SUMO test: emergency vehicles get a real green, with safe phase changes."""

from __future__ import annotations

from pathlib import Path

import pytest

traci = pytest.importorskip("traci")
sumolib = pytest.importorskip("sumolib")

from app.controllers.fyp_dqn_controller import DEFAULT_MODEL_PATH, FypDQNController, load_fyp_model  # noqa: E402
from app.services.signal_preemption import SignalPreemption  # noqa: E402

BACKEND = Path(__file__).resolve().parent.parent
JUNCTIONS = ("junctionA", "junctionB", "junctionC", "junctionD")

pytestmark = pytest.mark.skipif(not DEFAULT_MODEL_PATH.is_file(), reason="final obs-v2 model file not present")


class _Rule:
    def update_all_signals(self, density): pass
    def get_current_signals(self): return []


def _simulate(preempt: bool, steps: int = 900):
    """Return (seconds emergency vehicles faced red close to a stop line, phase changes)."""
    traci.start([sumolib.checkBinary("sumo"), "-c", str(BACKEND / "sumo/config/intelliroads.sumocfg"),
                 "--no-step-log", "true", "--no-warnings", "true", "--seed", "42"], label=f"pre_{preempt}")
    traci.switch(f"pre_{preempt}")
    try:
        agent, info = load_fyp_model()
        ctl = FypDQNController(session=None, agent=agent, info=info, rule_based_controller=_Rule(), conn=traci)
        pre = SignalPreemption(traci, JUNCTIONS)
        red_seconds, changes, last = 0, [], {}
        for _ in range(steps):
            traci.simulationStep()
            now = traci.simulation.getTime()
            for vid in traci.vehicle.getIDList():          # measure what the driver sees
                if traci.vehicle.getVehicleClass(vid) == "emergency":
                    ahead = traci.vehicle.getNextTLS(vid)
                    if ahead and ahead[0][2] <= 50.0 and ahead[0][3] in "ry":
                        red_seconds += 1
            for j in JUNCTIONS:
                phase = traci.trafficlight.getPhase(j)
                if j not in last:
                    last[j] = (phase, now)
                elif phase != last[j][0]:
                    changes.append((j, last[j][0], phase, now - last[j][1]))
                    last[j] = (phase, now)
            if preempt:
                ids = [v for v in traci.vehicle.getIDList() if traci.vehicle.getVehicleClass(v) == "emergency"]
                pre.plan(pre.next_junctions(ids), now)
                ctl.held_junctions = pre.held_junctions
            ctl.control_step(density_response=None)
            if preempt:
                pre.apply(now)
        return red_seconds, changes
    finally:
        traci.close()


def test_preemption_cuts_red_time_and_stays_safe():
    red_before, _ = _simulate(False)
    red_after, changes = _simulate(True)

    print(f"emergency red seconds: before={red_before} after={red_after} changes={len(changes)}")
    assert red_before > 0
    assert red_after <= red_before * 0.2

    seen = set()
    for junction, old, new, lasted in changes:
        assert new == (old + 1) % 4, (junction, old, new)
        if junction not in seen:          # the first phase has no known start
            seen.add(junction)
            continue
        if old in (1, 3):
            assert lasted == 5.0, (junction, old, lasted)
        else:
            assert lasted >= 10.0, (junction, old, lasted)
