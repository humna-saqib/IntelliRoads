"""The estimate shown on the Analytics page: same inputs and results as the study, checks, and no made up values."""

from __future__ import annotations

import asyncio
import time

import numpy as np
import pytest

from app.main import app
from app.services import prediction_service as ps
from app.services.prediction_service import EVERY, HISTORY, LENGTH_KM, READINGS, PredictionModel, PredictionService
from prediction.features import build
from prediction.train_eval import predict_one


def _run(n=HISTORY, seed=0):
    r = np.random.default_rng(seed)
    return {"count": r.integers(0, 20, (n, 16)).astype(np.int16), "halt": r.integers(0, 5, (n, 16)).astype(np.int16),
            "speed": r.uniform(0, 10, (n, 16)).astype(np.float32), "entered": r.integers(0, 2, (n, 16)).astype(np.int8),
            "phase": np.repeat(r.integers(0, 4, (n // 10 + 1, 4)), 10, 0)[:n].astype(np.int8)}


def _row(run, i):
    return tuple(run[name][i] for name, _ in READINGS)


async def _feed(service, run, start=0, stop=None):
    """One second after the other, and let the calculation of the other thread end each time."""
    for i in range(start, len(run["count"]) if stop is None else stop):
        service._last_time, service._last_wall = float(i), time.time()
        service.add(float(i), _row(run, i))
        if service._job is not None:
            await asyncio.wait([service._job])
            await asyncio.sleep(0)


def _study(model, run, t):
    """Density now and the estimate at second t, with the functions of the study and all earlier readings."""
    worst = (run["count"] / LENGTH_KM).reshape(-1, 4, 4).max(2)
    past = worst[t - HISTORY + 1:t + 1]
    same = lambda v: np.repeat(v[None, :, None], 3, 2)
    moment = {"x": build(run, [t])[0], "simple": {"stays as now": same(worst[t]), "average of last minute": same(past[-60:].mean(0)),
                                                  "average of 5 minutes": same(past.mean(0))}}
    members = [{"state": net.state_dict(), "cols": cols, "mu": mu, "sd": sd, "base": base, "hidden": 64}
               for net, cols, mu, sd, base in model._members]
    return worst[t], np.mean([predict_one(m, moment)[0] for m in members], 0)[0, :, 0]


@pytest.fixture(scope="module")
def model():
    return PredictionModel()


async def test_estimate_is_the_same_as_in_the_study(model):
    run, service = _run(700), PredictionService(model)
    await _feed(service, run)
    t = int(service._latest["time"])
    assert t == 699 - (699 - 299) % EVERY
    now, expected = _study(model, run, t)
    assert np.array_equal(service._latest["now"], now)
    minute = (run["count"][t - 59:t + 1] / LENGTH_KM).reshape(-1, 4, 4).max(2).mean(0)
    assert np.allclose(service._latest["recent"], minute)
    assert np.allclose(service._latest["expected"], expected, atol=1e-2)
    shown = service.snapshot()
    assert shown["status"] == "ready" and [j["id"][-1] for j in shown["junctions"]] == list("ABCD")
    assert [j["change"] for j in shown["junctions"]] == [service._word(m, e) for m, e in zip(minute, service._latest["expected"])]
    assert [j["expected"] for j in shown["junctions"]] == [round(float(v), 1) for v in service._latest["expected"]]


async def test_checks_use_the_minute_around_two_minutes_later(model):
    run, service = _run(700), PredictionService(model)
    seen = []
    real_add = service.add
    service.add = lambda t, row: (real_add(t, row), seen.append(service._latest) if service._latest else None)[0]
    await _feed(service, run)
    worst = (run["count"] / LENGTH_KM).reshape(-1, 4, 4).max(2)
    made = {e["time"]: e for e in seen}
    pairs = [(e, worst[int(t) + 90:int(t) + 150].mean(0)) for t, e in made.items() if t + 149 <= 699]
    accuracy = service.snapshot()["accuracy"]
    assert accuracy["checks"] == len(pairs) == 26
    assert accuracy["minutes"] == 4                                       # 26 checks, 10 seconds apart
    assert accuracy["error"] == round(float(np.mean([np.abs(e["expected"] - y).mean() for e, y in pairs])), 1)
    assert accuracy["simple_error"] == round(float(np.mean([np.abs(e["now"] - y).mean() for e, y in pairs])), 1)


async def test_only_the_last_30_minutes_are_scored(model):
    service, run = PredictionService(model), _run(301)
    service._checked.extend([(100.0, 50.0, 50.0), (2000.0, 4.0, 3.0)])
    service._last_time, service._last_wall = 2001.0, time.time()
    service.add(2001.0, _row(run, 0))
    accuracy = service.snapshot()["accuracy"]
    assert (accuracy["checks"], accuracy["error"], accuracy["simple_error"]) == (1, 4.0, 3.0)     # also when the simple guess is better


async def test_nothing_is_shown_before_five_minutes_of_data(model):
    run, service = _run(300), PredictionService(model)
    assert service.snapshot()["status"] == "collecting"
    await _feed(service, run, stop=299)
    shown = service.snapshot()
    assert shown["status"] == "collecting" and shown["message"] == "Collecting data. 4 of 5 minutes are ready."
    assert shown["junctions"] == [] and shown["made_at"] is None and shown["accuracy"] is None
    await _feed(service, run, start=299)
    assert service.snapshot()["status"] == "ready"


class FakeTraci:
    """One car on the first lane; a new one every second."""
    def __init__(self):
        self.lane = self.trafficlight = self
        self.n, self.subscribed = 0, 0

    def subscribe(self, lane, what):
        self.subscribed += 1

    def getSubscriptionResults(self, lane):
        ids = (f"v{self.n}",) if lane == "lane_A_west_in" else ()
        return {0x12: ids, 0x14: 0, 0x11: 5.0}

    def getPhase(self, junction):
        return 0


async def test_a_gap_starts_the_collection_again(model):
    service, conn = PredictionService(model), FakeTraci()
    for second in range(1, 100):
        conn.n = second
        service.tick(conn, float(second))
    assert len(service._rows) == 98 and conn.subscribed == 16            # the first second only shows which cars were there
    assert service._rows[-1][3].sum() == 1
    for again in (99.0, 250.0, 5.0):                                       # simulator restarted, jumped, or started from zero
        service.tick(conn, again)
        assert len(service._rows) == 0 and service.snapshot()["status"] == "collecting"
        service.tick(conn, again + 1)
        assert len(service._rows) == 1
    assert conn.subscribed == 4 * 16


async def test_estimates_from_before_a_gap_are_not_used(model):
    run, service = _run(300), PredictionService(model)
    await _feed(service, run, stop=299)
    service._last_time = 299.0
    service.add(299.0, _row(run, 299))
    old = service._job
    service._forget()
    await asyncio.wait([old])
    await asyncio.sleep(0)
    assert service._latest is None and not service._waiting


async def test_sample_data_and_stopped_data_give_no_estimate(model):
    service = PredictionService(model)
    await _feed(service, _run(300))
    service._last_wall -= 60
    assert service.snapshot()["message"] == ps.STOPPED and service.snapshot()["junctions"] == []
    service.not_live()
    shown = service.snapshot()
    assert (shown["status"], shown["message"], shown["junctions"]) == ("unavailable", ps.MOCK, [])


async def test_a_failure_does_not_reach_the_live_loop(model):
    service = PredictionService(model)
    service.tick(object(), 1.0)
    assert service.snapshot()["message"] == ps.FAILED
    conn = FakeTraci()
    service.tick(conn, 2.0)
    service.tick(conn, 3.0)
    assert service.snapshot()["status"] == "collecting"


async def test_a_wrong_model_file_is_refused(tmp_path, monkeypatch, model):
    changed = bytearray(ps.MODEL_PATH.read_bytes())
    changed[5000] ^= 1
    (tmp_path / "m.pt").write_bytes(changed)
    for path in (tmp_path / "m.pt", tmp_path / "missing.pt"):
        monkeypatch.setattr(ps.PredictionModel.__init__, "__defaults__", (path, ps.MODEL_SHA256))
        service = PredictionService()
        service.tick(FakeTraci(), 1.0)
        shown = service.snapshot()
        assert (shown["status"], shown["message"], shown["junctions"]) == ("unavailable", ps.NO_MODEL, [])


async def test_loading_the_model_does_not_touch_the_random_numbers_of_the_server():
    import torch
    torch.manual_seed(1)
    a = torch.rand(1)
    torch.manual_seed(1)
    PredictionModel()
    assert torch.equal(a, torch.rand(1))


async def test_the_word_does_not_follow_the_red_light(model):
    service = PredictionService(model)
    service._last_time, service._last_wall = 400.0, time.time()
    same = lambda v: np.full(4, v)
    service._latest = {"time": 400.0, "made_at": time.time(), "now": same(40.0), "recent": same(24.0), "expected": same(25.0)}
    shown = service.snapshot()
    assert {(j["now"], j["expected"], j["change"]) for j in shown["junctions"]} == {(40.0, 25.0, "about the same")}
    assert "average of the last minute" in shown["reading"] and "red light" in shown["reading"]


async def test_words_and_note(model):
    service = PredictionService(model)
    assert [service._word(20, v) for v in (15, 25, 30, 10)] == ["about the same", "about the same", "a little more", "a little less"]
    assert "5.7 vehicles per km" in service.note and "7.2 with mixed" in service.note
    assert "With Rules the error can be larger." in service.note
    assert not set("-\u2013\u2014") & set(service.note + "".join((ps.READING, ps.MOCK, ps.NO_MODEL, ps.STOPPED, ps.FAILED)))


# -- API and traffic assistant ---------------------------------------------------------


@pytest.fixture
async def ready(model):
    service = PredictionService(model)
    await _feed(service, _run(300))
    app.state.prediction = service
    yield service
    app.state.prediction = None


async def test_api(async_client, ready):
    data = (await async_client.get("/api/prediction")).json()
    assert data == ready.snapshot() and data["status"] == "ready" and len(data["junctions"]) == 4
    app.state.prediction = None
    assert (await async_client.get("/api/prediction")).status_code == 503


async def test_assistant_gives_the_same_numbers_and_warning(async_client, ready):
    from app.api.routes import chat
    chat._asked.clear()

    async def ask(question):
        return (await async_client.post("/api/chat/ask", json={"question": question})).json()

    result, shown = await ask("Will there be a jam in the next 30 minutes?"), ready.snapshot()
    answer = result["answers"][0]
    assert result["status"] == "answered" and answer["ok"] and result["source"] == "words"
    assert result["reply"].startswith("I can only estimate 2 minutes ahead.") and result["reply"].endswith(f"{shown['reading']} {shown['note']}")
    assert "compared with the last minute" in result["reply"]
    assert [f["value"] for f in answer["facts"]] == [f"now {j['now']:.1f}, expected {j['expected']:.1f}" for j in shown["junctions"]]
    assert not set("-\u2013\u2014") & set(result["reply"])
    one = (await ask("will northeast plaza be busy later"))["answers"][0]
    assert [f["label"] for f in one["facts"]] == ["Northeast Plaza (B)"]

    for question in ("predict traffic in London", "who will control the lights"):            # not for this estimate, and no AI key here
        result = await ask(question)
        assert result["status"] != "answered" and "per km" not in result["reply"]

    ready.not_live()
    answer = (await ask("traffic tomorrow"))["answers"][0]
    assert not answer["ok"] and answer["facts"] == [] and ps.MOCK in answer["text"]
