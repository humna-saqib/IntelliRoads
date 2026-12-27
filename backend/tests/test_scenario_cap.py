"""Manual vehicle additions must never pass the load limit, also with quick repeated requests."""

from pathlib import Path

import pytest
from httpx import AsyncClient

from app.api.routes import scenario
from app.main import app


class FakeVehicles:
    """The TraCI vehicle calls the endpoint uses. Added vehicles stay invisible, as before departure."""

    def __init__(self):
        self.running: list[str] = []
        self.pending: list[str] = []
        self.added: list[str] = []

    def getIDList(self):
        return tuple(self.running)

    def add(self, veh_id, route, **kwargs):
        self.added.append(veh_id)


class FakeTraci:
    TraCIException = RuntimeError

    def __init__(self):
        self.vehicle = FakeVehicles()
        self.simulation = self  # getPendingVehicles is a simulation call in TraCI

    def getPendingVehicles(self):
        return tuple(self.vehicle.pending)


@pytest.fixture
def road(monkeypatch, mock_session):
    fake = FakeTraci()
    monkeypatch.setattr(scenario, "traci", fake)
    monkeypatch.setattr(scenario, "_scheduled", {})
    mock_session._mock_mode = False
    mock_session.get_simulation_time = lambda: fake.now
    fake.now = 100.0
    app.state.session = mock_session
    return fake


def fill(road, running=0, pending=0):
    road.vehicle.running = [f"v{i}" for i in range(running)]
    road.vehicle.pending = [f"p{i}" for i in range(pending)]


async def add(client: AsyncClient, count: int, vehicle_type: str = "passenger"):
    return await client.post("/api/scenario/inject", json={"count": count, "vehicle_type": vehicle_type})


@pytest.mark.asyncio
async def test_capacity_counts_running_and_waiting(async_client, road):
    fill(road, running=120, pending=5)
    res = await async_client.get("/api/scenario/capacity")
    assert res.status_code == 200
    assert res.json() == {
        "max_per_add": 50, "on_road": 120, "waiting": 5,
        "limits": {
            "passenger": {"cap": 200, "room": 75},
            "motorcycle": {"cap": 200, "room": 75},
            "bus": {"cap": 160, "room": 35},
        },
    }


@pytest.mark.asyncio
async def test_buses_have_a_lower_limit(async_client, road):
    fill(road, running=140, pending=10)
    res = await add(async_client, 11, "bus")
    assert res.status_code == 422
    assert "limit is 160" in res.json()["detail"] and "add 10 more" in res.json()["detail"]
    assert (await add(async_client, 10, "bus")).status_code == 200
    full = await add(async_client, 1, "bus")
    assert full.status_code == 422 and "No room for buses" in full.json()["detail"]
    assert len(road.vehicle.added) == 10
    assert (await add(async_client, 40)).status_code == 200  # cars still have room up to 200


@pytest.mark.asyncio
async def test_single_add_is_limited_to_50(async_client, road):
    res = await add(async_client, 51)
    assert res.status_code == 422
    assert "at most 50" in res.json()["detail"]
    assert road.vehicle.added == []


@pytest.mark.asyncio
async def test_over_limit_says_how_many_can_be_added(async_client, road):
    fill(road, running=180, pending=10)
    res = await add(async_client, 11)
    assert res.status_code == 422
    assert "You can add 10 more" in res.json()["detail"]
    assert road.vehicle.added == []
    assert (await add(async_client, 10)).status_code == 200


@pytest.mark.asyncio
async def test_repeated_adds_cannot_pass_limit_before_vehicles_depart(async_client, road):
    fill(road, running=90)
    codes = [(await add(async_client, 50)).status_code for _ in range(4)]
    assert codes == [200, 200, 422, 422]
    assert len(road.vehicle.added) == 100
    assert (await add(async_client, 11)).status_code == 422
    assert (await add(async_client, 10)).status_code == 200
    full = await add(async_client, 1)
    assert "road is full" in full.json()["detail"]


@pytest.mark.asyncio
async def test_departed_and_arrived_vehicles_stop_counting(async_client, road):
    await add(async_client, 8)
    road.now = 200.0  # all eight departed and left the road
    res = await async_client.get("/api/scenario/capacity")
    assert res.json()["limits"]["passenger"]["room"] == 200


@pytest.mark.asyncio
async def test_running_manual_vehicle_is_counted_once(async_client, road):
    await add(async_client, 8)
    road.vehicle.running = list(road.vehicle.added)
    res = await async_client.get("/api/scenario/capacity")
    assert (res.json()["on_road"], res.json()["waiting"]) == (8, 0)


@pytest.mark.asyncio
async def test_mock_mode_is_refused(async_client, mock_session):
    app.state.session = mock_session
    assert (await async_client.get("/api/scenario/capacity")).status_code == 409
    assert (await add(async_client, 1)).status_code == 409


@pytest.mark.asyncio
async def test_limit_holds_on_live_sumo(async_client, mock_session, monkeypatch):
    """Real TraCI calls: repeated adds stop at the limit both before and after the vehicles depart."""
    traci = pytest.importorskip("traci")
    sumolib = pytest.importorskip("sumolib")
    try:
        binary = sumolib.checkBinary("sumo")
    except Exception:  # pragma: no cover
        pytest.skip("SUMO binary not available")
    config = Path(__file__).parents[1] / "sumo" / "config" / "intelliroads.sumocfg"
    traci.start([binary, "-c", str(config), "--no-step-log", "true", "--no-warnings", "true"])
    try:
        monkeypatch.setattr(scenario, "traci", traci)
        monkeypatch.setattr(scenario, "_scheduled", {})
        mock_session._mock_mode = False
        app.state.session = mock_session
        traci.simulationStep()

        codes = [(await add(async_client, 50)).status_code for _ in range(5)]
        assert codes[:3] == [200, 200, 200] and codes[-1] == 422
        for _ in range(30):
            traci.simulationStep()
            state = (await async_client.get("/api/scenario/capacity")).json()
            room = state["limits"]["passenger"]["room"]
            if room:
                await add(async_client, min(room, 50))
            state = (await async_client.get("/api/scenario/capacity")).json()
            # Route file traffic may still arrive on top of a full road; additions alone may not.
            assert state["limits"]["passenger"]["room"] == max(200 - state["on_road"] - state["waiting"], 0)
            manual = [v for v in traci.vehicle.getIDList() if v.startswith("manual_")]
            assert len(manual) <= 200
    finally:
        traci.close()
