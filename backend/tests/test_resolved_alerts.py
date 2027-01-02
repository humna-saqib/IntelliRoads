"""An alert that a person marked resolved stays closed while the road stays full."""

from __future__ import annotations

import asyncio
import time

import pytest

import app.main as main
from app.core.database import Database
from app.core.threshold_config import JunctionThresholds, ThresholdConfigService
from app.environment.signal_safety import SignalSafetyConfig
from app.models.density import DensityLevel, DensityResponse, LaneDensity
from app.services.congestion_detector import CLEAR_SECONDS, CongestionDetector
from app.services.db_logger import DBLogger
from app.services.kpi_service import KPIService
from app.services.performance_metrics_service import PerformanceMetricsService

LANE, OTHER = "lane_A_west_in", "lane_AB_east"


def density(**values):
    lanes = [LaneDensity(lane_id=lane, vehicle_count=1, lane_length_km=0.1, density=value, level=DensityLevel.HIGH)
             for lane, value in values.items()]
    return DensityResponse(lanes=lanes, average_density=0.0)


class Road:
    """The detector, the history and the live data of the app, one reading at a time."""

    def __init__(self, log, store):
        self.detector, self.log, self.store, self.step = CongestionDetector(), log, store, 0

    async def read(self, value=90.0, times=1):
        for _ in range(times):
            self.step += 1
            self.density = density(**{LANE: value})
            self.now = self.detector.detect(self.density)
            await self.store.update_all([], self.density, self.now, None, self.kpis(), self.step)
            await self.log._log_congestion_events(self.step, self.now, time.time())
        return self.now.events[0]

    def kpis(self):
        return KPIService().compute_kpis([], self.density, self.now, self.step)

    async def history(self):
        """Newest first."""
        return await self.log.get_congestion_history(limit=100)


@pytest.fixture
async def road(tmp_path, state_store):
    database = Database(tmp_path / "test.db")
    await database.connect()
    yield Road(DBLogger(database), state_store)
    await database.close()


@pytest.fixture
def client(road, async_client, monkeypatch):
    monkeypatch.setattr(main.app.state, "congestion_detector", road.detector, raising=False)
    monkeypatch.setattr(main.app.state, "db_logger", road.log, raising=False)
    return async_client


def resolve(client, event_id):
    return client.post("/api/congestion/resolve", json={"event_id": event_id})


async def test_a_resolved_alert_stays_closed_while_the_road_stays_full(road, client):
    first = await road.read()
    assert (await resolve(client, first.id)).status_code == 200
    await road.read(times=300)
    assert road.detector.get_all_active() == []
    assert (await client.get("/api/congestion/active")).json() == []
    (row,) = await road.history()
    assert row.id == first.id and row.resolved_at is not None


async def test_the_road_still_counts_as_congested(road, client):
    event = await road.read()
    before, map_before = road.kpis(), (await road.store.get_full_snapshot())["intersections"][0]
    assert before.active_alerts == 1 and map_before["congestion_status"] == "CONGESTED"
    await resolve(client, event.id)
    event = await road.read(95.0)
    assert event.status == "CONGESTED" and event.resolved_at is not None and event.density_value == 95.0
    assert road.now.total_congested == 1
    assert road.kpis().congestion_percentage == before.congestion_percentage == 100.0
    assert road.kpis().active_alerts == 0
    assert (await road.store.get_full_snapshot())["intersections"][0]["congestion_status"] == "CONGESTED"


def test_the_clear_time_is_longer_than_the_longest_light_cycle():
    lights = SignalSafetyConfig()
    assert CLEAR_SECONDS > 2 * (lights.max_green_s + lights.yellow_s)


async def test_a_red_light_dip_does_not_open_it_again(road, client):
    await resolve(client, (await road.read()).id)
    for _ in range(5):
        event = await road.read(10.0, times=CLEAR_SECONDS - 1)
        assert event.status == "CLEAR"                 # the map tells the truth in the dip too
        await road.read(90.0, times=5)
    assert road.detector.get_all_active() == [] and len(await road.history()) == 1


async def test_clear_and_full_again_opens_a_new_alert_that_is_saved(road, client):
    first = await road.read()
    await resolve(client, first.id)
    await road.read(times=30)
    await road.read(10.0, times=CLEAR_SECONDS)
    second = await road.read()
    assert second.id != first.id and second.resolved_at is None
    newest, oldest = await road.history()
    assert newest.id == second.id and newest.resolved_at is None
    assert oldest.id == first.id and oldest.resolved_at is not None


async def test_an_alert_the_system_ends_behaves_as_before(road):
    first = await road.read()
    ended = await road.read(10.0)
    assert ended.id == first.id and ended.status == "CLEAR" and ended.resolved_at is not None
    second = await road.read()                          # one clear reading is enough here
    assert second.id != first.id and second.resolved_at is None
    newest, oldest = await road.history()
    assert newest.id == second.id and newest.resolved_at is None
    assert oldest.id == first.id and oldest.resolved_at == ended.resolved_at


async def test_a_new_alert_is_saved_also_without_a_clear_reading_between(road):
    first = await road.read()
    await road.log.mark_event_resolved(first.id)
    road.detector = CongestionDetector()                # knows nothing of the first alert
    second = await road.read()
    assert [r.id for r in await road.history()] == [second.id, first.id]


async def test_after_a_pause_only_an_open_alert_starts_again(road, client):
    first = await road.read()
    assert await main.close_alerts(road.detector, road.log)
    second = await road.read()
    assert second.id != first.id and second.resolved_at is None
    assert len(await road.history()) == 2
    # The roads stand still in a pause, so a road marked resolved is still the same full road.
    await resolve(client, second.id)
    await road.read()
    assert await main.close_alerts(road.detector, road.log)
    await road.read(times=3)
    assert len(await road.history()) == 2 and road.detector.get_all_active() == []


async def test_two_people_resolve_at_once(road, client):
    event = await road.read()
    one, two = await asyncio.gather(resolve(client, event.id), resolve(client, event.id))
    assert one.status_code == two.status_code == 200 and one.json() == two.json()
    await road.read()
    late = await resolve(client, event.id)              # the page of the second person was a little behind
    assert late.status_code == 200 and late.json()["resolved_at"] == one.json()["resolved_at"]
    assert (await road.store.get_congestion()).events[0].status == "CONGESTED"
    (row,) = await road.history()
    assert row.resolved_at is not None


async def test_the_history_is_right_when_saving_the_resolve_failed(road, client, monkeypatch):
    event = await road.read()

    async def locked(_id):
        raise RuntimeError("database is locked")

    monkeypatch.setattr(road.log, "mark_event_resolved", locked)
    assert (await resolve(client, event.id)).status_code == 200
    await road.read()
    (row,) = await road.history()
    assert row.resolved_at is not None


def test_each_road_is_on_its_own():
    detector = CongestionDetector()
    detector.detect(density(**{LANE: 90.0, OTHER: 90.0}))
    detector.resolve_event(LANE)
    now = detector.detect(density(**{LANE: 90.0, OTHER: 90.0}))
    assert [e.intersection_id for e in detector.get_all_active()] == [OTHER]
    assert now.total_congested == 2


def test_a_resolved_road_shows_the_limit_that_is_saved_now(tmp_path):
    limits = ThresholdConfigService(tmp_path / "limits.json")
    detector = CongestionDetector(limits)
    detector.detect_for_intersection(OTHER, 60.0)
    detector.resolve_event(OTHER)
    limits.set("junctionB", JunctionThresholds(low_threshold=5, medium_threshold=10, congestion_threshold=12))
    event = detector.detect_for_intersection(OTHER, 20.0)
    assert event.status == "CONGESTED" and event.resolved_at is not None
    assert (event.density_value, event.threshold) == (20.0, 12.0)


@pytest.mark.parametrize("marked", [False, True])
def test_marking_resolved_does_not_change_the_congestion_events_of_the_report(marked):
    detector, metrics = CongestionDetector(), PerformanceMetricsService(None)
    for step, value in enumerate([90.0, 90.0, 10.0, 90.0, 90.0, 10.0, 90.0]):
        metrics._update_congestion_counter(detector.detect(density(**{LANE: value})))
        if marked and step == 0:
            detector.resolve_event(LANE)
    assert metrics._congestion_event_count == 3


async def test_a_restart_starts_clean(road, client):
    """The simulator starts again with empty roads, so a road that fills up is a new jam."""
    await resolve(client, (await road.read()).id)
    road.detector, road.log = CongestionDetector(), DBLogger(road.log._db)
    await road.read(10.0)
    await road.read()
    assert len(await road.history()) == 2


async def test_the_chatbot_still_sees_the_jam(road, client):
    await resolve(client, (await road.read()).id)
    await road.read()
    for body, text in (
        ({"intent": "traffic_now"}, "There is 1 traffic jam now."),
        ({"intent": "junction_status", "junction_id": "junctionA"}, "There is 1 traffic jam here now."),
        ({"intent": "last_alerts"}, "1 road is still congested, but its alert was marked resolved."),
    ):
        answer = (await client.post("/api/chat/ask", json=body)).json()
        assert text in answer["reply"]
    facts = {f["label"]: f["value"] for f in (await client.post("/api/chat/ask", json={"intent": "traffic_now"})).json()["answers"][0]["facts"]}
    assert facts["Active alerts"] == "0"
