"""
IntelliRoads – offline retraining of the DDQN model.

1. ``train``: continue learning from the live model in the simulator, on normal
   and heavier traffic, and keep the best copy.
2. ``test``: compare that copy with the live model on new traffic.

Nothing here changes the live model. Only ``model_registry.approve`` does.
"""

from __future__ import annotations

import contextlib
import csv
import json
from pathlib import Path
from typing import Any, Callable, Dict, Iterator, List, Sequence

import numpy as np
import torch

from app.environment.observation import OBS_V2
from app.environment.traffic_env import EnvConfig, TrafficSignalEnv, replay_done_flag
from app.evaluation.controllers import DQNController
from app.evaluation.protocol import EvalProtocol, sha256_file
from app.evaluation.runner import PRIMARY_METRIC, paired_difference, run_episode
from app.sumo_tools import route_generator
from app.training import seeds as S
from app.training.double_dqn import MaskedDoubleDQN
from app.training.replay import MaskedReplayBuffer
from app.training.runs import create_run_dir, load_checkpoint, save_checkpoint, write_json_atomic

#: traffic levels, as a multiple of the normal demand
LEVELS: Sequence[float] = (1.0, 1.5, 2.0)
TRAIN_SEED_BASE = 2_100_000
VAL_SEED_BASE = 3_000_010
TEST_SEED_BASE = 8_000_000


@contextlib.contextmanager
def demand(level: float) -> Iterator[None]:
    """Multiply normal traffic by *level* for episodes started inside this block."""
    original = list(route_generator.BASE_FLOWS)
    route_generator.BASE_FLOWS[:] = [f._replace(base_period=f.base_period / level) for f in original]
    try:
        yield
    finally:
        route_generator.BASE_FLOWS[:] = original


def load_agent(path: Path, lr: float = 1e-4, seed: int = 0) -> tuple:
    """Agent that continues from a checkpoint: weights, target net and optimiser."""
    ck = torch.load(str(path), map_location="cpu", weights_only=False)
    agent = MaskedDoubleDQN(int(ck["state_size"]), int(ck["n_actions"]), hidden=int(ck["train_config"]["hidden"]),
                            gamma=float(ck["train_config"]["gamma"]), lr=lr, seed=seed)
    ck = load_checkpoint(path, agent)
    for group in agent.optimizer.param_groups:     # the saved optimiser carries the old learning rate
        group["lr"] = lr
    return agent, ck


def measure(agent: MaskedDoubleDQN, detector_range_m: float, level: float, seeds: Sequence[int],
            protocol: EvalProtocol) -> List[Dict[str, Any]]:
    """Greedy episodes with the same measurements as the project's evaluation."""
    env = TrafficSignalEnv(EnvConfig(horizon_s=protocol.horizon_s, decision_interval_s=protocol.decision_interval_s,
                                     demand_end_s=protocol.demand_end_s, obs_version=OBS_V2,
                                     detector_range_m=detector_range_m))
    controller = DQNController(agent, {"obs_version": OBS_V2, "detector_range_m": detector_range_m})
    try:
        with demand(level):
            return [run_episode(env, controller, seed, protocol)["row"] for seed in seeds]
    finally:
        env.close()


def _wait(rows: Sequence[Dict[str, Any]]) -> List[float]:
    return [r[PRIMARY_METRIC] for r in rows]


def _completion(rows: Sequence[Dict[str, Any]]) -> float:
    return float(np.mean([r["completion_rate"] for r in rows]))


def train(parent: Path, run_id: str, out_root: Path, episodes: int = 120, horizon_s: int = 1800,
          val_every: int = 20, val_n: int = 3, seed: int = 0, warmup: int = 2000,
          protocol: EvalProtocol = EvalProtocol(mode="validation", n_seeds=3),
          log: Callable[[str], None] = print) -> Path:
    """Continue training from *parent*; returns the best candidate checkpoint."""
    S.seed_everything(seed)
    agent, ck = load_agent(parent, seed=seed)
    detector = float(ck["detector_range_m"])
    buffer = MaskedReplayBuffer(50_000, agent.state_size, seed=seed)
    run_dir = create_run_dir(out_root, run_id)
    val_seeds = S.val_seeds(val_n, VAL_SEED_BASE)
    base = {lvl: measure(agent, detector, lvl, val_seeds, protocol) for lvl in LEVELS}
    env = TrafficSignalEnv(EnvConfig(horizon_s=horizon_s, obs_version=OBS_V2, detector_range_m=detector))
    best_score, best_path = float("inf"), None
    try:
        for ep in range(1, episodes + 1):
            level = LEVELS[(ep - 1) % len(LEVELS)]           # rotate, so normal traffic is not forgotten
            epsilon = max(0.02, 0.10 - 0.08 * ep / max(1, episodes))
            with demand(level):
                obs = env.reset(S.train_seed(ep, TRAIN_SEED_BASE + 1000 * seed))
            masks = env.action_masks()
            while True:
                actions = {j: agent.act(obs[j], masks[j], epsilon) for j in env.cfg.junction_ids}
                res = env.step(actions)
                next_masks = res.info["action_masks"]
                for j in env.cfg.junction_ids:
                    buffer.push(obs[j], actions[j], res.rewards[j] * 0.01, res.obs[j],
                                replay_done_flag(res.terminated, res.truncated), res.truncated, masks[j], next_masks[j])
                if len(buffer) >= warmup:
                    for _ in range(4):
                        agent.train_step(buffer.sample(64, agent.device))
                        agent.maybe_sync_target(500)
                obs, masks = res.obs, next_masks
                if res.terminated or res.truncated:
                    break
            if ep % val_every == 0 or ep == episodes:
                rows = {lvl: measure(agent, detector, lvl, val_seeds, protocol) for lvl in LEVELS}
                # 1.0 = same as the parent; lower is better. Unfinished trips are penalised.
                score = float(np.mean([
                    np.mean(_wait(rows[l])) / max(np.mean(_wait(base[l])), 1e-6)
                    + 5 * max(0.0, _completion(base[l]) - _completion(rows[l])) for l in LEVELS]))
                path = run_dir / f"ckpt_ep{ep:04d}.pt"
                save_checkpoint(path, agent, episode=ep, decisions=len(buffer), val_score=score,
                                val_metric="wait_ratio_to_parent", train_config=ck["train_config"],
                                feature_names=ck["feature_names"], obs_version=OBS_V2, detector_range_m=detector)
                if score < best_score:
                    best_score, best_path = score, path
                log(f"episode {ep}/{episodes}: score {score:.3f} (below 1.000 is better than the parent)")
    finally:
        env.close()
    write_json_atomic(run_dir / "best.json", {"file": best_path.name, "score": best_score,
                                             "parent_sha256": sha256_file(parent)})
    return best_path


def judge(results: Dict[float, Dict[str, Any]]) -> List[str]:
    """Reasons to refuse a candidate. An empty list means it may be approved."""
    reasons = []
    for level, r in results.items():
        if r["difference"]["ci95_low"] > 0:
            reasons.append(f"clearly worse at {level}x traffic")
        elif r["difference"]["mean_diff"] > max(0.5, 0.05 * r.get("wait_current_s", 0.0)):
            reasons.append(f"average waiting went up too much at {level}x traffic")
        if r["completion_current"] - r["completion_candidate"] > 0.005:
            reasons.append(f"fewer trips finished at {level}x traffic")
    normal = results.get(1.0)
    if normal is None or normal["difference"]["mean_diff"] > 0.5:   # stricter than the 5% rule above
        reasons.append("waiting at normal traffic went up by more than 0.5 s")
    if not any(r["difference"]["ci95_high"] < 0 for r in results.values()):
        reasons.append("not clearly better at any traffic level")
    return reasons


def test(candidate: Path, current: Path, n_seeds: int = 10, seed_base: int | None = None,
         levels: Sequence[float] = LEVELS, protocol: EvalProtocol | None = None,
         log: Callable[[str], None] = print) -> Dict[str, Any]:
    """Compare *candidate* with the live model on traffic not used in training."""
    if n_seeds < 5:
        raise ValueError("at least 5 test runs per traffic level are needed")
    protocol = protocol or EvalProtocol(mode="validation", n_seeds=n_seeds)
    cand_sha = sha256_file(candidate)
    base = seed_base if seed_base is not None else TEST_SEED_BASE + int(cand_sha[:6], 16) % 900_000
    seeds = [S.assert_not_protected(base + i) for i in range(1, n_seeds + 1)]
    agents = {}
    for name, path in (("current", current), ("candidate", candidate)):
        agent, ck = load_agent(path)
        agents[name] = (agent, float(ck["detector_range_m"]))
    results: Dict[float, Dict[str, Any]] = {}
    for level in levels:
        cur = measure(*agents["current"], level, seeds, protocol)
        new = measure(*agents["candidate"], level, seeds, protocol)
        results[level] = {
            "wait_current_s": float(np.mean(_wait(cur))), "wait_candidate_s": float(np.mean(_wait(new))),
            "completion_current": _completion(cur), "completion_candidate": _completion(new),
            "difference": paired_difference(_wait(new), _wait(cur)),
        }
        r = results[level]
        log(f"{level}x traffic: live {r['wait_current_s']:.1f} s, new {r['wait_candidate_s']:.1f} s")
    reasons = judge(results)
    return {"passed": not reasons, "reasons": reasons, "candidate": str(candidate), "candidate_sha256": cand_sha,
            "current_sha256": sha256_file(current), "seeds": [seeds[0], seeds[-1]], "test_runs": n_seeds,
            "results": {str(k): v for k, v in results.items()}}
