"""SUMO view: the picture of the live simulation, and the fall back when it cannot run."""

from __future__ import annotations

import asyncio
import shutil
import subprocess
from pathlib import Path
from unittest.mock import MagicMock

import pytest

from app.api.routes import sumo_view as route
from app.main import app
from app.services import sumo_view as module
from app.services import traci_session as session_module
from app.services.sumo_view import FAILED, OFF, STOPPED, SumoView
from app.services.traci_session import SUMO_AVAILABLE, TraCISession

CONFIG = Path(__file__).resolve().parents[1] / "sumo" / "config" / "intelliroads.sumocfg"
PNG = b"\x89PNG\r\n\x1a\n" + b"x" * 8 + b"IEND\xaeB`\x82"
URL = "/api/sumo-view/frame"


@pytest.fixture
def view(monkeypatch):
    v = SumoView()
    monkeypatch.setattr(app.state, "sumo_view", v, raising=False)
    return v


def test_only_on_when_asked(monkeypatch):
    monkeypatch.delenv("SUMO_VIEW", raising=False)
    assert SumoView.from_env() is None
    monkeypatch.setenv("SUMO_VIEW", "0")
    assert SumoView.from_env() is None
    monkeypatch.setenv("SUMO_VIEW", "1")
    assert SumoView.from_env() is not None


async def test_route_says_when_the_view_is_off(async_client, monkeypatch):
    monkeypatch.setattr(app.state, "sumo_view", None, raising=False)
    response = await async_client.get(URL)
    assert (response.status_code, response.json()["detail"]) == (503, OFF)


async def test_route_says_when_the_view_failed(async_client, view):
    view.fail()
    response = await async_client.get(URL)
    assert (response.status_code, response.json()["detail"]) == (503, FAILED)


async def test_route_waits_then_serves_a_fresh_picture_only(async_client, view, monkeypatch):
    view.active = True
    assert (await async_client.get(URL)).status_code == 202

    view._frame, view._frame_time = PNG, module.time.monotonic()
    response = await async_client.get(URL)
    assert response.status_code == 200
    assert response.content == PNG
    assert response.headers["content-type"] == "image/png"
    assert response.headers["cache-control"] == "no-store"

    view._frame_time -= module.MAX_FRAME_AGE_S + 1
    assert (await async_client.get(URL)).status_code == 202


async def test_route_holds_the_answer_until_there_is_a_new_picture(async_client, view, monkeypatch):
    monkeypatch.setattr(route, "HOLD_SECONDS", 0.3)
    view.active = True
    view._frame, view._frame_time, view.frame_id = PNG, module.time.monotonic(), "1"
    assert (await async_client.get(URL, params={"after": "0"})).headers["x-frame-id"] == "1"
    assert (await async_client.get(URL, params={"after": "1"})).status_code == 204

    held = asyncio.create_task(async_client.get(URL, params={"after": "1"}))
    await asyncio.sleep(0.1)
    assert not held.done()
    view.frame_id = "2"
    response = await held
    assert (response.status_code, response.headers["x-frame-id"]) == (200, "2")

    held = asyncio.create_task(async_client.get(URL, params={"after": "2"}))
    await asyncio.sleep(0.1)
    view.fail()
    assert (await held).status_code == 503


def test_pictures_are_taken_only_while_somebody_watches(tmp_path):
    view = SumoView()
    view.active, view._dir, view._traci = True, str(tmp_path), MagicMock()
    view._traci.gui.screenshot.side_effect = lambda _id, path: Path(path).write_bytes(PNG)

    view.before_step()
    view.after_step()
    assert not view._traci.gui.screenshot.called and view.latest_frame() is None

    view.watch()
    view.before_step()
    view.after_step()
    assert view.latest_frame() == PNG

    view._watched_until = 0.0
    view.before_step()
    assert view._traci.gui.screenshot.call_count == 1


def test_capture_error_does_not_reach_the_simulation(tmp_path):
    view = SumoView()
    view.active, view._dir, view._traci = True, str(tmp_path), MagicMock()
    view._traci.gui.screenshot.side_effect = RuntimeError("no screen")
    view.watch()
    view.before_step()
    view.after_step()
    assert view.latest_frame() is None


needs_sumo = pytest.mark.skipif(not SUMO_AVAILABLE, reason="SUMO is not installed")


def _run(session):
    session.start()
    try:
        assert not session.mock_mode
        assert session.step() >= 1.0
    finally:
        session.close()


@needs_sumo
def test_falls_back_to_headless_when_the_screen_cannot_start(monkeypatch):
    view = SumoView()
    monkeypatch.setattr(view, "_start_xvfb", MagicMock(side_effect=FileNotFoundError("Xvfb")))
    _run(TraCISession(CONFIG, port=8200, view=view))
    assert view.reason == FAILED and not view.active


@needs_sumo
def test_falls_back_to_headless_when_sumo_gui_exits(monkeypatch):
    view = SumoView()
    monkeypatch.setattr(view, "prepare", lambda: (shutil.which("false"), [], {}))
    _run(TraCISession(CONFIG, port=8200, view=view))
    assert view.reason == FAILED


@needs_sumo
@pytest.mark.skipif(shutil.which("Xvfb") is None, reason="Xvfb is not installed")
def test_real_picture_and_restart_when_sumo_gui_stops():
    view = SumoView()
    session = TraCISession(CONFIG, port=8200, view=view)
    session.start()
    try:
        assert view.active, view.reason
        view.watch()
        session.step()
        assert view.latest_frame()[:8] == PNG[:8]

        before = session.step()
        session._process.kill()
        session._process.wait()
        session.step()                       # notices the loss and restarts
        assert view.reason == STOPPED and not session.mock_mode
        assert session.step() > before       # the clock goes on
    finally:
        session.close()


@needs_sumo
def test_server_exits_when_headless_sumo_cannot_restart(monkeypatch):
    view = SumoView()
    view.active = True
    session = TraCISession(CONFIG, port=8200, view=view)
    launch = MagicMock(side_effect=RuntimeError("no SUMO"))
    exit_ = MagicMock()
    monkeypatch.setattr(session, "_launch", launch)
    monkeypatch.setattr(session_module.os, "_exit", exit_)
    session._restart_headless()
    assert launch.call_count == session_module.RESTART_ATTEMPTS
    assert launch.call_args.kwargs["num_retries"] == session_module.RESTART_RETRIES
    exit_.assert_called_once_with(1)
    assert view.reason == STOPPED


@needs_sumo
def test_restart_tries_again_after_one_failed_launch(monkeypatch):
    view = SumoView()
    monkeypatch.setattr(view, "prepare", MagicMock(side_effect=FileNotFoundError("Xvfb")))
    session = TraCISession(CONFIG, port=8200, view=view)
    session.start()
    try:
        session._process.kill()
        session._process.wait()
        real, calls = session._find_sumo_binary, []
        monkeypatch.setattr(session, "_find_sumo_binary",
                            lambda gui=None: calls.append(1) or (shutil.which("false") if len(calls) == 1 else real(gui)))
        session._restart_headless()
        assert len(calls) == 2 and not session.mock_mode
        assert session.step() >= 1.0
    finally:
        session.close()


def test_a_stopped_sumo_gui_is_noticed_before_the_next_step():
    view = SumoView()
    session = TraCISession(CONFIG, view=view)
    assert not session.simulator_died()
    view.active = True
    session._process = MagicMock()
    session._process.wait.side_effect = subprocess.TimeoutExpired("sumo-gui", 0.5)
    assert not session.simulator_died()
    session._process.wait.side_effect = None
    assert session.simulator_died()
