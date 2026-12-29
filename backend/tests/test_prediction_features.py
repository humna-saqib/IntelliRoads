"""The congestion model may only read the past."""
import numpy as np

from prediction.features import build
from prediction.make_data import scenario
from prediction.train_eval import fit_weighted, weighted_inputs


def _run(n=1500, seed=0):
    r = np.random.default_rng(seed)
    count = r.integers(0, 20, (n, 16))
    return {"count": count, "halt": r.integers(0, 5, (n, 16)), "speed": r.uniform(0, 10, (n, 16)),
            "entered": r.integers(0, 2, (n, 16)), "phase": np.repeat(r.integers(0, 4, (n // 10, 4)), 10, 0)}


def test_inputs_do_not_change_when_the_future_changes():
    a, b = _run(), _run(seed=1)
    t = 700
    mixed = {k: np.concatenate([a[k][:t + 1], b[k][t + 1:]]) for k in a}
    assert np.array_equal(build(a, [t])[0], build(mixed, [t])[0])


def test_inputs_need_five_minutes_only():
    a, b = _run(), _run(seed=1)
    t = 700
    a["phase"][:] = b["phase"][:] = 1                      # the time since the last light change is capped, not windowed
    mixed = {k: np.concatenate([b[k][:t - 299], a[k][t - 299:]]) for k in a}
    assert np.allclose(build(a, [t])[0], build(mixed, [t])[0], atol=1e-5)


def test_scenarios_repeat_and_stay_in_range():
    for kind in ("steady", "changing", "sudden"):
        (s1, p1), (s2, p2) = scenario(kind, 5), scenario(kind, 5)
        assert np.array_equal(s1, s2) and p1 == p2
        assert s1.min() >= 0.6 and s1.max() <= 2.2 and all(10 <= c <= 50 for c in p1.values())


def test_live_kinds_use_the_live_demand():
    steady, none = scenario("live_steady", 5)
    sudden, presses = scenario("live_sudden", 5)
    assert (steady == 1).all() and not none
    assert (sudden == 1).all() and presses


def test_weighted_sum_finds_the_weights():
    r = np.random.default_rng(0)
    simple = {n: np.repeat(r.uniform(0, 60, (400, 4, 1)), 3, 2) for n in ("stays as now", "average of last minute", "average of 5 minutes")}
    run = {"simple": simple}
    true = np.array([0.3, 0.2, 0.5, 1, 2, 3, 4.0])
    run["y"] = np.repeat((weighted_inputs(run) @ true)[..., None], 3, 2)
    assert np.allclose(fit_weighted([run]), true[:, None], atol=1e-3)
