"""The live readings are the same as the recorder of the training data makes in the same simulation."""

from __future__ import annotations

import asyncio

import numpy as np
import pytest

pytest.importorskip("traci")

from app.controllers.fyp_dqn_controller import DEFAULT_MODEL_PATH  # noqa: E402
from app.services.prediction_service import EVERY, HISTORY, READINGS, PredictionService  # noqa: E402
from app.services.signal_preemption import SignalPreemption  # noqa: E402
from prediction import make_data  # noqa: E402
from prediction.features import build  # noqa: E402
from tests.test_prediction_service import _study  # noqa: E402

pytestmark = pytest.mark.skipif(not DEFAULT_MODEL_PATH.is_file(), reason="final obs-v2 model file not present")


async def test_live_path_equals_training_path(tmp_path, monkeypatch):
    import traci
    seconds, index = 600, 1                                               # live demand, with cars added by hand
    service, rows, estimates = PredictionService(), {}, {}
    loop, plan = asyncio.new_event_loop(), SignalPreemption.plan

    def plan_and_listen(self, approaching, now):
        """The live loop takes its readings at this moment: after the step and before the lights are controlled."""
        async def tick():
            service.tick(traci, now)
            if service._job is not None:
                await asyncio.wait([service._job])
                await asyncio.sleep(0)
        loop.run_until_complete(tick())
        if service._rows:
            rows[int(now)] = service._rows[-1]
        if service._latest:
            estimates[int(service._latest["time"])] = (service._latest, list(service._rows))
        return plan(self, approaching, now)

    scenario = make_data.scenario
    monkeypatch.setattr(make_data, "scenario", lambda kind, seed: (scenario(kind, seed)[0][:seconds], {200: 40, 400: 40}))
    monkeypatch.setattr(SignalPreemption, "plan", plan_and_listen)
    config = str(make_data.live_config(tmp_path / "sumo"))
    try:
        await asyncio.to_thread(make_data.record, ("live", index, str(tmp_path), config))
    finally:
        loop.close()
    run = dict(np.load(next(tmp_path.glob("live_*.npz"))))

    # Every reading of every second, from the second one on. Index i of the recording is simulation second i + 1.
    assert sorted(rows) == list(range(2, seconds + 1)) and run["added"].sum() == 80
    for column, (name, kind) in enumerate(READINGS):
        live = np.stack([rows[s][column] for s in sorted(rows)])
        assert live.dtype == run[name].dtype == kind
        assert np.array_equal(live, run[name][1:]), name

    assert len(estimates) == (seconds - 1 - HISTORY) // EVERY + 1
    for second, (estimate, last_rows) in estimates.items():
        t = second - 1
        window = {name: run[name][t - HISTORY + 1:t + 1] for name, _ in READINGS}
        assert len(last_rows) == HISTORY
        # The same readings give exactly the same inputs; a longer recording differs only by rounding of long sums.
        exact = build(window, [HISTORY - 1])[0]
        made = {name: np.stack([rows[s][c] for s in range(second - HISTORY + 1, second + 1)]) for c, (name, _) in enumerate(READINGS)}
        assert np.array_equal(build(made, [HISTORY - 1])[0], exact)
        assert np.allclose(exact, build(run, [t])[0], atol=1e-4)
        now, expected = _study(service.model, window, HISTORY - 1)
        assert np.array_equal(estimate["now"], now) and np.allclose(estimate["expected"], expected, atol=1e-4, rtol=0)
        assert np.allclose(estimate["expected"], _study(service.model, run, t)[1], atol=1e-2, rtol=0)
