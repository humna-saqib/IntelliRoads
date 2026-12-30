"""The live simulation rests while nobody looks at the site, and goes on as if nothing happened."""

from __future__ import annotations

import asyncio
import time
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi import WebSocketDisconnect
from starlette.datastructures import State

import app.main as main
from app.core.database import Database
from app.core.security import create_access_token
from app.core.state_store import InMemoryStateStore
from app.models.density import DensityLevel, DensityResponse, LaneDensity
from app.models.emergency import EmergencyVehicleState
from app.models.performance import PerformanceSnapshot
from app.services import idle_pause as module
from app.services.congestion_detector import CongestionDetector
from app.services.db_logger import DBLogger
from app.services.emergency_detector import EmergencyVehicleDetector
from app.services.idle_pause import IdlePause
from app.services.prediction_service import PredictionService
from app.websocket import manager as manager_module

LANE = "lane_A_west_in"


def ready(monkeypatch, enabled=True) -> IdlePause:
    """A pause that is due at once."""
    monkeypatch.setattr(module, "FIRST_SECONDS", 0)
    monkeypatch.setattr(module, "GRACE_SECONDS", 0.0)
    return IdlePause(enabled)


def test_only_on_when_asked(monkeypatch):
    for value, expected in ((None, False), ("0", False), ("1", True)):
        monkeypatch.delenv("RUN_WHEN_WATCHED", raising=False)
        if value is not None:
            monkeypatch.setenv("RUN_WHEN_WATCHED", value)
        assert IdlePause.from_env().enabled is expected


def test_never_due_when_off(monkeypatch):
    assert not ready(monkeypatch, enabled=False).due(0)


def test_due_after_the_first_minutes_and_the_grace_time(monkeypatch):
    now = 1000.0
    monkeypatch.setattr(module, "time", SimpleNamespace(monotonic=lambda: now, time=time.time))
    idle = IdlePause(True)
    now += 5000
    assert not idle.due(0)                         # the roads are not full yet
    for _ in range(module.FIRST_SECONDS):
        idle.fresh()
    assert not idle.due(1)                         # a viewer, also the start of the grace time
    now += module.GRACE_SECONDS - 1
    assert not idle.due(0)                         # a page reload
    now += 1
    assert idle.due(0) and idle.paused


async def test_a_viewer_wakes_it_and_waits_for_new_values(monkeypatch):
    idle = ready(monkeypatch)
    await asyncio.wait_for(idle.seen(), 0.1)       # not paused: no waiting
    assert idle.due(0)
    rest = asyncio.create_task(idle.rest())
    await asyncio.sleep(0.05)
    assert not rest.done()
    viewer = asyncio.create_task(idle.seen())
    assert await asyncio.wait_for(rest, 1) >= 0.04
    await asyncio.sleep(0.02)
    assert not viewer.done()                       # the values are still the old ones
    idle.fresh()
    await asyncio.wait_for(viewer, 1)
    assert not idle.paused


async def test_a_viewer_does_not_wait_for_ever(monkeypatch):
    monkeypatch.setattr(module, "FRESH_SECONDS", 0.05)
    idle = ready(monkeypatch)
    assert idle.due(0)
    await asyncio.wait_for(idle.seen(), 1)


async def test_only_a_signed_in_call_counts(monkeypatch, async_client):
    idle = MagicMock(seen=AsyncMock())
    monkeypatch.setattr(main.app.state, "idle", idle, raising=False)
    await async_client.get("/health")
    await async_client.get("/api/kpis", headers={"Authorization": "Bearer wrong"})
    await async_client.post("/api/auth/login", json={"username": "admin", "password": "wrong"})
    idle.seen.assert_not_awaited()
    await async_client.get("/api/kpis")
    idle.seen.assert_awaited_once()


async def test_only_a_signed_in_live_connection_counts(monkeypatch):
    idle = MagicMock(seen=AsyncMock())
    monkeypatch.setattr(main.app.state, "idle", idle, raising=False)
    counts = []

    class Client(MagicMock):
        accept, close, send_json = AsyncMock(), AsyncMock(), AsyncMock()

        async def receive_text(self):
            counts.append(main.ws_manager.get_connection_count())
            raise WebSocketDisconnect()

    for token in (None, "wrong"):
        await main.ws_live(Client(), token)
    idle.seen.assert_not_awaited()
    assert counts == []
    await main.ws_live(Client(), create_access_token("admin"))
    idle.seen.assert_awaited_once()
    assert counts == [1] and main.ws_manager.get_connection_count() == 0


async def test_an_open_alert_ends_at_the_pause_and_starts_again_after_it(tmp_path):
    def density(value):
        lane = LaneDensity(lane_id=LANE, vehicle_count=9, lane_length_km=0.1, density=value,
                           level=DensityLevel.HIGH, timestamp=1.0)
        return DensityResponse(lanes=[lane], average_density=value, timestamp=1.0)

    database = Database(tmp_path / "test.db")
    await database.connect()
    try:
        log, detector = DBLogger(database), CongestionDetector()
        await log._log_congestion_events(1.0, detector.detect(density(90.0)), time.time())
        assert await main.close_alerts(detector, log)
        paused_at = time.time()
        assert detector.get_all_active() == []
        (first,) = await log.get_congestion_history(limit=10)
        assert first.resolved_at is not None and first.resolved_at <= paused_at

        await asyncio.sleep(0.05)
        after = detector.detect(density(90.0))
        await log._log_congestion_events(2.0, after, time.time())
        rows = await log.get_congestion_history(limit=10)
        assert len(rows) == 2 and rows[0].id == after.events[0].id != first.id
        assert rows[0].resolved_at is None and rows[0].timestamp > paused_at
    finally:
        await database.close()


async def test_no_pause_while_an_alert_cannot_be_stored():
    """For example when another program holds the database for a long time."""
    detector = CongestionDetector()
    lane = LaneDensity(lane_id=LANE, vehicle_count=9, lane_length_km=0.1, density=90.0,
                       level=DensityLevel.HIGH, timestamp=1.0)
    detector.detect(DensityResponse(lanes=[lane], average_density=90.0, timestamp=1.0))
    log = MagicMock(close_alert=AsyncMock(side_effect=RuntimeError("database is locked")))
    assert not await main.close_alerts(detector, log)
    assert len(detector.get_all_active()) == 1     # still open here and in the database
    log.close_alert.side_effect = None
    assert await main.close_alerts(detector, log)
    assert detector.get_all_active() == []


async def test_minutes_from_before_a_pause_are_not_recent(tmp_path):
    database = Database(tmp_path / "test.db")
    await database.connect()
    try:
        log = DBLogger(database)
        for sim_time, age in ((60.0, 36000.0), (120.0, 36000.0), (121.0, 5.0)):
            await log.log_performance_metrics(PerformanceSnapshot(
                sim_time=sim_time, timestamp=time.time() - age, avg_waiting_time=1.0, avg_queue_length=1.0,
                avg_occupancy=1.0, throughput_total=1, throughput_tick=1, congestion_event_count=0,
                emergency_priority_activations=0, signal_decision_frequency=0,
                controller_response_time_ms=1.0, tick_processing_time_ms=1.0))
        (minute,) = await log.get_minute_summary(limit=30)
        assert minute.period_label == "minute_2" and minute.sample_count == 1
    finally:
        await database.close()


async def test_a_client_that_stops_reading_does_not_hold_up_the_loop(monkeypatch):
    monkeypatch.setattr(manager_module, "SEND_SECONDS", 0.05)
    manager = manager_module.WebSocketManager()

    async def never(*_args, **_kwargs):
        await asyncio.sleep(3600)

    asleep = MagicMock(accept=AsyncMock(), send_json=never, close=MagicMock(side_effect=never))
    good = MagicMock(accept=AsyncMock(), send_json=AsyncMock())
    await manager.connect(asleep)
    await manager.connect(good)
    await asyncio.wait_for(manager.broadcast({}), 1)
    await asyncio.sleep(0)
    asleep.close.assert_called_once()              # so that its browser connects again
    good.send_json.assert_awaited_once()
    assert manager.get_connection_count() == 1
    for task in manager._closing:
        task.cancel()


def test_paused_time_does_not_make_things_old():
    emergency = EmergencyVehicleDetector()
    emergency._active["a"] = EmergencyVehicleState(
        vehicle_id="a", vehicle_type="AMBULANCE", lane_id=LANE, junction_id="junctionA", speed=1.0,
        first_detected_at=100.0, last_seen_at=130.0, sim_time=30.0)
    emergency.shift(3600.0)
    assert emergency._active["a"].first_detected_at == 3700.0

    prediction = PredictionService(model=MagicMock())
    prediction.shift(3600.0)                       # no estimate yet
    prediction._latest = {"made_at": 100.0}
    prediction.shift(3600.0)
    assert prediction._latest["made_at"] == 3700.0


async def test_loop_pauses_wakes_and_stops_while_paused(monkeypatch, tmp_path):
    """The real app without SUMO: steps stop, a viewer starts them, shutdown in a pause is clean."""
    monkeypatch.setenv("RUN_WHEN_WATCHED", "1")
    monkeypatch.setenv("SUMO_USE_GUI", "false")
    monkeypatch.setattr(main.app, "state", State())          # other tests share this app
    monkeypatch.setattr(main, "state_store", InMemoryStateStore())
    monkeypatch.setattr(main, "require_admin_password", lambda: None)
    monkeypatch.setattr(module, "FIRST_SECONDS", 2)
    monkeypatch.setattr(module, "GRACE_SECONDS", 0.5)
    monkeypatch.setattr(main, "Database", lambda: Database(tmp_path / "test.db"))
    monkeypatch.setattr(main.TraCISession, "start", MagicMock(side_effect=RuntimeError("no SUMO here")))
    async with main.lifespan(main.app):
        idle, session = main.app.state.idle, main.app.state.session

        async def paused():
            while not idle.paused:
                await asyncio.sleep(0.05)

        await asyncio.wait_for(paused(), 10)
        stopped_at = session._sim_time
        await asyncio.sleep(1.5)
        assert session._sim_time == stopped_at
        begun = time.monotonic()
        await idle.seen()
        assert time.monotonic() - begun < 1.0
        assert await main.state_store.get_simulation_time() == stopped_at + 1
        (row,) = await main.app.state.db_logger.get_performance_history(limit=1)
        assert row.sim_time == stopped_at + 1      # the database has the new values too
        await asyncio.wait_for(paused(), 10)
    assert main.sim_loop_task.done()
