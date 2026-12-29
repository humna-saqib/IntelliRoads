"""Record simulated traffic for the congestion prediction study (one compressed file per run).

Conditions follow the live site: DDQN through FypDQNController plus SignalPreemption, the project's
network, routes and flows, 1 s steps. As in the Dockerfile, the flows do not stop after one hour.

Three kinds of traffic, all drawn from the run's own seed:
  steady    one fixed demand level for the whole run (0.7 to 2.2 times the live flows)
  changing  demand moves in straight lines between random levels (0.6 to 2.2), one every 10 to 20 minutes
  sudden    fixed base demand (0.7 to 1.5) plus presses of "Add cars": 10 to 50 cars at a time over the
            8 routes, same rules as app/api/routes/scenario.py (at most 200 vehicles on the road or waiting)

Two more kinds at exactly the live demand (the live server does not scale the flows), only for the "live" test split:
  live_steady  the live flows, nobody presses the button        live_sudden  the live flows plus presses of "Add cars"

Seeds: train 910000+, validation 920000+, test 930000+ (first study, used), test2 940000+, live 950000+. A run belongs to one split only.
The kind, the demand level and the button presses are stored for reporting; the model never reads them.

  python -m prediction.make_data --split train --runs 72 --out DIR --workers 2
"""
from __future__ import annotations

import argparse
import os
import sys
from multiprocessing import Pool
from pathlib import Path

import numpy as np

BACKEND = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND))

from app.services.traffic_state_service import INTERSECTION_INCOMING_LANES  # noqa: E402

JUNCTIONS = tuple(INTERSECTION_INCOMING_LANES)
LANES = tuple(l for j in JUNCTIONS for l in INTERSECTION_INCOMING_LANES[j])
KINDS = ("steady", "changing", "sudden")
LIVE_KINDS = ("live_steady", "live_sudden")
SPLIT_BASE = {"train": 910_000, "val": 920_000, "test": 930_000, "test2": 940_000, "live": 950_000}
SECONDS = 4800
CAP, MAX_PER_ADD = 200, 50
HORIZONS = (120, 300, 600)


def scenario(kind: str, seed: int, seconds: int = SECONDS):
    """Demand level per second and the list of button presses {second: cars}."""
    rng = np.random.default_rng(seed)
    t = np.arange(seconds)
    if kind == "live_steady":
        return np.ones(seconds), {}
    if kind == "steady":
        return np.full(seconds, rng.uniform(0.7, 2.2)), {}
    if kind == "changing":
        times, levels = [0.0], [rng.uniform(0.6, 2.2)]
        while times[-1] < seconds:
            times.append(times[-1] + rng.uniform(600, 1200))
            levels.append(rng.uniform(0.6, 2.2))
        return np.interp(t, times, levels), {}
    presses, now = {}, rng.uniform(300, 900)
    while now < seconds:
        for k in range(rng.integers(1, 5)):                       # one to four presses close together
            presses[int(now) + 5 * k] = int(rng.integers(10, MAX_PER_ADD + 1))
        now += 120 + rng.exponential(480)
    return np.full(seconds, 1.0 if kind == "live_sudden" else rng.uniform(0.7, 1.5)), presses


def live_config(d: Path) -> Path:
    """The project's config with flows that do not end, as the Dockerfile does for the live site."""
    s = BACKEND / "sumo"
    d.mkdir(parents=True, exist_ok=True)
    (d / "r.rou.xml").write_text((s / "routes/intelliroads.rou.xml").read_text().replace('end="3600"', 'end="31536000"'))
    cfg = (s / "config/intelliroads.sumocfg").read_text()
    cfg = cfg.replace('<end value="3600"/>', '<end value="31536000"/>').replace("../routes/intelliroads.rou.xml", "r.rou.xml")
    cfg = cfg.replace("../network/intelliroads.net.xml", str(s / "network/intelliroads.net.xml"))
    cfg = cfg.replace('<gui-settings-file value="gui-settings.xml"/>', "")
    (d / "c.sumocfg").write_text(cfg)
    return d / "c.sumocfg"


def record(job) -> str:
    split, index, out, config = job
    kinds = LIVE_KINDS if split == "live" else KINDS
    kind, seed = kinds[index % len(kinds)], SPLIT_BASE[split] + index
    path = Path(out) / f"{split}_{index:03d}_{kind}.npz"
    if path.exists():
        return f"{path.name} exists"
    import torch
    import traci
    from traci import constants as tc
    from app.api.routes.scenario import ROUTES
    from app.controllers.fyp_dqn_controller import ControllerMode, FypDQNController, load_fyp_model
    from app.services.signal_preemption import SignalPreemption

    torch.set_num_threads(1)
    scale, presses = scenario(kind, seed)
    traci.start([os.path.join(os.environ["SUMO_HOME"], "bin", "sumo"), "-c", config, "--seed", str(seed),
                 "--scale", f"{scale[0]:.4f}", "--no-step-log", "true", "--no-warnings", "true"])
    agent, info = load_fyp_model()
    ctl = FypDQNController(None, agent, info, conn=traci)
    pre = SignalPreemption(traci, JUNCTIONS)
    for lane in LANES:
        traci.lane.subscribe(lane, (tc.LAST_STEP_VEHICLE_ID_LIST, tc.LAST_STEP_VEHICLE_HALTING_NUMBER, tc.LAST_STEP_MEAN_SPEED))
    n = len(scale)
    count, halt = np.zeros((n, len(LANES)), np.int16), np.zeros((n, len(LANES)), np.int16)
    speed, phase = np.zeros((n, len(LANES)), np.float32), np.zeros((n, 4), np.int8)
    entered = np.zeros((n, len(LANES)), np.int8)                   # vehicles seen on a lane for the first time this second
    # For reporting only: of the cars at each junction now, how many were already on the road 2, 5 and 10 minutes ago.
    already = np.zeros((n, 4, len(HORIZONS)), np.int16)
    before, departed = [set() for _ in LANES], {}
    load, added = np.zeros(n, np.int16), np.zeros(n, np.int16)
    emergency, scheduled, made = {}, set(), 0
    for i in range(n):
        if kind == "changing" and i % 10 == 0:
            traci.simulation.setScale(float(scale[i]))
        traci.simulationStep()
        now = traci.simulation.getTime()
        for k, lane in enumerate(LANES):
            r = traci.lane.getSubscriptionResults(lane)
            here = set(r[tc.LAST_STEP_VEHICLE_ID_LIST])
            count[i, k], halt[i, k], entered[i, k] = len(here), r[tc.LAST_STEP_VEHICLE_HALTING_NUMBER], len(here - before[k])
            before[k] = here
            speed[i, k] = r[tc.LAST_STEP_MEAN_SPEED]
        phase[i] = [traci.trafficlight.getPhase(j) for j in JUNCTIONS]          # before this second's control, like the live loop
        ids = traci.vehicle.getIDList()
        for v in traci.simulation.getDepartedIDList():
            scheduled.discard(v)
            emergency[v] = traci.vehicle.getVehicleClass(v) == "emergency"
            departed[v] = i
        for k, here in enumerate(before):
            for m, h in enumerate(HORIZONS):
                already[i, k // 4, m] += sum(departed[v] <= i - h for v in here)
        pre.plan(pre.next_junctions(v for v in ids if emergency.get(v)), now)
        ctl.held_junctions = pre.held_junctions
        ctl.control_step(None)
        if ctl.mode != ControllerMode.DQN:
            raise RuntimeError("the DDQN controller fell back")
        pre.apply(now)
        load[i] = len(ids) + len(set(traci.simulation.getPendingVehicles()) | scheduled)
        cars = min(presses.get(i, 0), max(CAP - int(load[i]), 0))
        for c in range(cars):
            made += 1
            traci.vehicle.add(f"manual_{made}", ROUTES[c % 8], typeID="passenger", depart=str(now + 1 + c // 8),
                              departLane="best", departSpeed="max")
            scheduled.add(f"manual_{made}")
        added[i] = cars
    traci.close()
    tmp = path.with_suffix(".tmp.npz")
    np.savez_compressed(tmp, count=count, halt=halt, speed=speed, entered=entered, already=already, phase=phase, load=load, added=added, scale=scale,
                        lanes=np.array(LANES), kind=kind, seed=seed, split=split)
    tmp.rename(path)
    return f"{path.name} mean load {load[300:].mean():.0f}, cars added {added.sum()}"


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--split", choices=SPLIT_BASE, required=True)
    p.add_argument("--runs", type=int, required=True)
    p.add_argument("--out", required=True)
    p.add_argument("--workers", type=int, default=2)
    a = p.parse_args()
    Path(a.out).mkdir(parents=True, exist_ok=True)
    config = str(live_config(Path(a.out) / "sumo"))
    with Pool(a.workers, maxtasksperchild=4) as pool:
        for msg in pool.imap_unordered(record, [(a.split, i, a.out, config) for i in range(a.runs)]):
            print(msg, flush=True)
