"""The real light of each road: which link is which road, failures, and the snapshot field."""

from __future__ import annotations

from pathlib import Path

import pytest

from app.core.junctions import JUNCTION_LANES
from app.core.state_store import InMemoryStateStore
from app.models.congestion import CongestionResponse
from app.models.density import DensityResponse
from app.models.signal import SignalResponse
from app.services.approach_lights import ApproachLights

# Lane shapes at the stop line, in an order that is not the one of the real network.
SHAPES = {
    "from_south": [(0, -50), (0, -5)],
    "from_east": [(50, 0), (5, 0)],
    "from_north": [(30, 50), (0, 20), (0, 5)],     # only the last part counts
    "from_west": [(-50, 0), (-5, 0)],
}


class _Conn:
    """Stands in for TraCI."""

    def __init__(self, state="Gyrr", lanes=tuple(SHAPES)):
        self.state, self.lanes, self.link_reads = state, lanes, 0
        self.trafficlight = self.lane = self

    def getControlledLinks(self, junction):
        self.link_reads += 1
        return [[(lane, "out", "")] for lane in self.lanes]

    def getShape(self, lane):
        return SHAPES[lane]

    def getRedYellowGreenState(self, junction):
        if junction == "broken":
            raise RuntimeError("no answer")
        return self.state


def test_each_link_goes_to_the_side_its_lane_comes_from():
    conn = _Conn()
    reader = ApproachLights(conn, ["one"])
    assert reader.read() == {"one": {"south": "GREEN", "east": "YELLOW", "north": "RED", "west": "RED"}}
    conn.state = "rrgg"
    assert reader.read()["one"] == {"south": "RED", "east": "RED", "north": "GREEN", "west": "GREEN"}
    assert conn.link_reads == 1


@pytest.mark.parametrize("conn", [_Conn(state="GGOO"), _Conn(state="G"), _Conn(lanes=("from_south", "from_east"))])
def test_a_light_that_is_not_understood_is_not_guessed(conn):
    assert ApproachLights(conn, ["one"]).read() == {}


def test_one_broken_junction_does_not_stop_the_others():
    assert list(ApproachLights(_Conn(), ["broken", "one"]).read()) == ["one"]


async def _snapshot(store, **more):
    await store.update_all(
        vehicles=[], density=DensityResponse(lanes=[]), congestion=CongestionResponse(events=[]),
        signals=SignalResponse(), kpis=None, sim_time=1.0, **more,
    )
    return {j["id"]: j for j in (await store.get_full_snapshot())["intersections"]}


async def test_snapshot_has_the_lights_and_forgets_them_when_not_known():
    store = InMemoryStateStore()
    lights = {"north": "RED", "east": "GREEN", "south": "RED", "west": "GREEN"}
    found = await _snapshot(store, lights={"junctionB": lights})
    assert found["junctionB"]["lights"] == lights
    assert found["junctionA"]["lights"] is None
    assert "signal" in found["junctionB"]
    assert all(j["lights"] is None for j in (await _snapshot(store)).values())


def test_real_network_cars_only_cross_on_green_or_yellow():
    """A car that passed a stop line in a step had green or yellow in the reading of that step."""
    traci = pytest.importorskip("traci")
    sumolib = pytest.importorskip("sumolib")
    config = Path(__file__).resolve().parent.parent / "sumo/config/intelliroads.sumocfg"
    traci.start([sumolib.checkBinary("sumo"), "-c", str(config), "--no-step-log", "true", "--no-warnings", "true"], label="lights")
    traci.switch("lights")
    try:
        reader = ApproachLights(traci, JUNCTION_LANES)
        road = {}       # lane -> (junction, side), from the lane names
        for junction, lanes in JUNCTION_LANES.items():
            for lane in lanes:
                words = lane.split("_")
                came = words[2] if words[-1] == "in" else {"east": "west", "west": "east", "north": "south", "south": "north"}[words[2]]
                road[lane] = (junction, came)
        before, crossed, seen = {}, 0, set()
        for _ in range(300):
            traci.simulationStep()
            # A controller may change a light after the reading. It must not matter here.
            lights = reader.read()
            if traci.simulation.getTime() % 20 == 0:
                traci.trafficlight.setPhase("junctionC", (traci.trafficlight.getPhase("junctionC") + 1) % 4)
            now = {v: traci.vehicle.getLaneID(v) for v in traci.vehicle.getIDList()}
            for vehicle, lane in now.items():
                old = before.get(vehicle)
                if old in road and lane != old:
                    junction, side = road[old]
                    assert lights[junction][side] != "RED", (vehicle, old, lights[junction])
                    crossed += 1
                    seen.add(old)
            before = now
        assert crossed > 100 and len(seen) == 16
    finally:
        traci.close()
