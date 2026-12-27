"""Retraining: the test gate, approve, undo, demand levels and the rule-based lock."""

from __future__ import annotations

import asyncio
import hashlib
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from app.api.routes.rl import set_controller_mode

from app.controllers import model_registry as registry
from app.controllers.dqn_controller import ControllerMode, DQNController
from app.controllers.fyp_dqn_controller import ai_model_failed
from app.sumo_tools import route_generator
from app.training.retrain import demand, judge


def _level(diff, low, high, done=1.0):
    return {"difference": {"mean_diff": diff, "ci95_low": low, "ci95_high": high},
            "completion_current": 1.0, "completion_candidate": done}


def test_gate_passes_only_a_real_improvement():
    assert judge({1.0: _level(-1.0, -2.0, -0.1), 2.0: _level(-5.0, -9.0, -1.0)}) == []
    assert judge({1.0: _level(0.0, -1.0, 1.0), 2.0: _level(-9.0, -12.0, -6.0)}) == []
    assert judge({1.0: _level(-0.1, -1.0, 0.8)})                                    # not clearly better
    assert judge({1.0: _level(0.9, -0.2, 2.0), 2.0: _level(-9.0, -12.0, -6.0)})     # normal traffic worse
    assert judge({1.0: _level(-1.0, -2.0, -0.1), 1.5: _level(4.0, 1.0, 7.0)})       # clearly worse somewhere
    assert judge({1.0: _level(-1.0, -2.0, -0.1, done=0.9)})                         # trips left unfinished


def test_gate_rejects_a_large_noisy_rise():
    noisy = {**_level(60.0, -0.5, 120.5), "wait_current_s": 60.0}
    assert judge({1.0: _level(0.4, -0.2, 1.0), 1.5: _level(-5.0, -8.0, -2.0), 2.0: noisy})


def test_undo_recovers_from_a_damaged_manifest(tmp_path):
    (tmp_path / registry.MANIFEST_NAME).write_text("{not json")
    assert registry.undo(tmp_path) is None
    assert registry.read_manifest(tmp_path) is None


def test_refused_ai_switch_is_reported():
    class Locked(DQNController):
        def __init__(self):
            self.locked_rule_based, self.mode = True, ControllerMode.RULE_BASED

    async def call():
        return await set_controller_mode({"mode": "DQN"}, store=None, dqn_controller=Locked())

    with pytest.raises(HTTPException) as error:
        asyncio.run(call())
    assert error.value.status_code == 409


def test_approve_needs_a_passed_test_and_a_name_and_can_be_undone(tmp_path):
    first, second = tmp_path / "first.pt", tmp_path / "second.pt"
    first.write_bytes(b"first"), second.write_bytes(b"second")
    sha = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
    original = "0" * 64
    gate = {"passed": True, "test_runs": 10, "candidate_sha256": sha(first), "current_sha256": original}

    for bad_gate, name in (({**gate, "passed": False}, "Sam"), (gate, " "), ({**gate, "test_runs": 5}, "Sam"),
                           ({**gate, "candidate_sha256": "x"}, "Sam"),
                           ({**gate, "current_sha256": "x"}, "Sam")):
        with pytest.raises(registry.RegistryError):
            registry.approve(first, bad_gate, name, original, tmp_path)
    assert registry.active_model(tmp_path / "base.pt", original, tmp_path) == (tmp_path / "base.pt", original)

    one = registry.approve(first, gate, "Sam", original, tmp_path)
    assert registry.active_model(tmp_path / "base.pt", original, tmp_path) == (one, sha(first))
    two = registry.approve(second, {"passed": True, "test_runs": 10, "candidate_sha256": sha(second), "current_sha256": sha(first)},
                           "Sam", original, tmp_path)
    assert registry.undo(tmp_path) == one.name
    assert two != one and registry.undo(tmp_path) is None
    with pytest.raises(registry.RegistryError):
        registry.undo(tmp_path)


def test_damaged_manifest_is_refused(tmp_path):
    (tmp_path / registry.MANIFEST_NAME).write_text("{not json")
    with pytest.raises(registry.RegistryError):
        registry.active_model(tmp_path / "base.pt", "x", tmp_path)


def test_demand_level_scales_traffic_and_restores_it():
    before = list(route_generator.BASE_FLOWS)
    with demand(2.0):
        assert route_generator.BASE_FLOWS[0].base_period == before[0].base_period / 2
    assert route_generator.BASE_FLOWS == before


def test_rule_based_lock_cannot_be_switched_to_ai(monkeypatch):
    controller = DQNController.__new__(DQNController)
    controller.locked_rule_based = True
    controller.set_mode("DQN")
    assert controller.get_mode() == ControllerMode.RULE_BASED
    monkeypatch.delenv("INTELLIROADS_DQN_MODEL", raising=False)
    assert ai_model_failed(SimpleNamespace(mock_mode=False))
    assert not ai_model_failed(SimpleNamespace(mock_mode=True))
    monkeypatch.setenv("INTELLIROADS_DQN_MODEL", "legacy")
    assert not ai_model_failed(SimpleNamespace(mock_mode=False))
