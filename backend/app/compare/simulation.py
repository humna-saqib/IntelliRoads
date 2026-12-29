"""
One side of a comparison: a headless SUMO run with a recording of every second.

Both sides use the same seed and the untouched SUMO programme during the warm up, so they
start the measured time from the same picture. After that only the light control differs:

* ``fixed``: the SUMO programme keeps running.
* ``ddqn``:  the approved live model decides through ``FypDQNController``.

Emergency vehicles get the same priority on both sides.

Waiting is counted for every vehicle that was on the road at the start or was due to enter
during the measured time. A second counts as waiting when the vehicle stands still (the SUMO
limit, under 0.1 m/s) or could not enter the road yet. Trips that are not finished count too.

This module must only run in a process of its own: it uses the default TraCI connection.
"""

from __future__ import annotations

import itertools
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional

SIDES = ("fixed", "ddqn")
WARMUP_S = 300
MEASURED_S = 600
HALT_SPEED = 0.1              # m/s, the limit SUMO uses for its own waiting time
UNITS_PER_M = 2               # recorded positions are in half metres
DIGITS = "0123456789abcdefghijklmnopqrstuvwxyz"
CONFIG = Path(__file__).resolve().parents[2] / "sumo" / "config" / "intelliroads.sumocfg"


def run_side(
    side: str,
    scale: float,
    extra: int,
    seed: int,
    measured_s: int = MEASURED_S,
    warmup_s: int = WARMUP_S,
    on_step: Optional[Callable[[int], None]] = None,
    sumo_options: tuple = (),
) -> Dict[str, Any]:
    """Run one side and return its recording."""
    import sumolib  # type: ignore
    import traci  # type: ignore

    from app.core.traffic_limits import LOAD_CAPS, ROUTES
    from app.services.signal_preemption import SignalPreemption

    if side not in SIDES:
        raise ValueError(f"unknown side {side!r}")
    traci.start([
        sumolib.checkBinary("sumo"), "-c", str(CONFIG), "--seed", str(seed), "--scale", str(scale),
        "--step-length", "1.0", "--no-step-log", "true", "--no-warnings", "true", *sumo_options,
    ])
    try:
        tl, sim = traci.trafficlight, traci.simulation
        junctions = sorted(j for j in tl.getIDList() if j.startswith("junction"))
        controller = _ddqn_controller(traci) if side == "ddqn" else None
        preemption = SignalPreemption(traci, junctions)
        speed_var, position_var = traci.constants.VAR_SPEED, traci.constants.VAR_POSITION

        routes = _routes(traci, ROUTES)
        known: Dict[str, Dict[str, Any]] = {}    # every vehicle seen so far
        left: set = set()                        # finished before the measured time
        emergency: set = set()
        due_later: Dict[str, float] = {}         # extra cars whose departure time has not come yet
        signals: Dict[str, List[list]] = {j: [] for j in junctions}
        series: Dict[str, List[Any]] = {k: [] for k in ("due", "avg_wait", "stopped", "waiting_to_enter", "on_road", "finished")}
        wait_total = finished = teleports = added = 0

        for step in range(1, warmup_s + measured_s + 1):
            traci.simulationStep()
            now = sim.getTime()
            for v in sim.getDepartedIDList():
                traci.vehicle.subscribe(v, (speed_var, position_var))
                if traci.vehicle.getVehicleClass(v) == "emergency":
                    emergency.add(v)
            running = traci.vehicle.getAllSubscriptionResults()
            arrived = sim.getArrivedIDList()

            targets = preemption.next_junctions(v for v in running if v in emergency)
            preemption.plan(targets, now)
            if controller is not None:
                # During the warm up the controller only watches the lights.
                controller.held_junctions = set(junctions) if step <= warmup_s else preemption.held_junctions
                controller.control_step(None)
                if controller.get_mode().value != "DQN":
                    raise RuntimeError("The DDQN model stopped during the run.")
            preemption.apply(now)

            frame = step - warmup_s
            for v in due_later.copy():
                if due_later[v] <= now:
                    del due_later[v]
            pending = [v for v in sim.getPendingVehicles() if v not in due_later]
            for v in itertools.chain(running, pending):
                if v not in known and v not in left:
                    known[v] = {"type": traci.vehicle.getTypeID(v), "route": traci.vehicle.getRouteID(v),
                                "due": max(frame, 0), "wait": 0, "first": None, "at": 0, "start": 0, "moves": []}
            if frame < 0:
                left.update(arrived)
                for v in arrived:
                    known.pop(v, None)
            else:
                if frame == 0:
                    for v in arrived:
                        known.pop(v, None)
                else:
                    teleports += sim.getStartingTeleportNumber()
                    for v in arrived:
                        known[v]["done"] = True
                        finished += 1
                    wait_total += _count_waiting(known, running, speed_var)
                for v, values in running.items():
                    _record(known[v], routes[known[v]["route"]], values[position_var], frame)
                for j in junctions:
                    state = tl.getRedYellowGreenState(j)
                    if not signals[j] or signals[j][-1][1] != state:
                        signals[j].append([frame, state])
                series["due"].append(len(known))
                series["avg_wait"].append(round(wait_total / max(len(known), 1), 2))
                series["stopped"].append(sum(r[speed_var] < HALT_SPEED for r in running.values()))
                series["waiting_to_enter"].append(len(pending))
                series["on_road"].append(len(running))
                series["finished"].append(finished)
            if frame == 0 and extra:
                # Same limit as the Add cars panel. Both sides are identical here, so they get the same cars.
                room = max(LOAD_CAPS["passenger"] - len(running) - len(pending), 0)
                added = min(extra, room)
                for i in range(added):
                    vehicle = f"extra_{i}"
                    due_later[vehicle] = now + 1 + i // len(ROUTES)
                    traci.vehicle.add(vehicle, ROUTES[i % len(ROUTES)], typeID="passenger",
                                      depart=str(due_later[vehicle]), departLane="best", departSpeed="max")
            if on_step is not None:
                on_step(step)

        waits = [k["wait"] for k in known.values()]
        urgent = [k["wait"] for v, k in known.items() if v in emergency or k["type"] in ("ambulance", "police", "firetruck")]
        return {
            "vehicles": {v: (k["type"], k["route"], k["due"]) for v, k in known.items()},
            "tracks": {v: [k["first"], k["start"], "".join(k["moves"])] for v, k in known.items() if k["first"] is not None},
            "signals": signals,
            "series": series,
            "summary": {
                "avg_wait": round(wait_total / max(len(known), 1), 2),
                "longest_wait": max(waits, default=0),
                "avg_emergency_wait": round(sum(urgent) / len(urgent), 2) if urgent else None,
                "avg_stopped": round(sum(series["stopped"][1:]) / measured_s, 1),
                "finished": finished,
                "not_finished": len(known) - finished,
                "waiting_to_enter": series["waiting_to_enter"][-1],
                "teleports": teleports,
            },
            "wait_total": wait_total,
            "load_at_start": series["on_road"][0] + series["waiting_to_enter"][0],
            "added": added,
            "map": _map(traci, routes, junctions, known),
            "model": None if controller is None else {
                k: controller.model_info[k] for k in ("file", "sha256", "selected_episode")},
        }
    finally:
        traci.close()


def _ddqn_controller(conn: Any) -> Any:
    """The controller and the approved model that the live site uses."""
    import torch

    from app.controllers import model_registry
    from app.controllers.fyp_dqn_controller import (
        DEFAULT_MODEL_PATH, DEFAULT_MODEL_SHA256, FypDQNController, load_fyp_model)

    torch.set_num_threads(1)
    agent, info = load_fyp_model(*model_registry.active_model(DEFAULT_MODEL_PATH, DEFAULT_MODEL_SHA256))
    return FypDQNController(None, agent, info, conn=conn)


def _count_waiting(known: Dict[str, Dict[str, Any]], running: Dict[str, Any], speed_var: int) -> int:
    """Add this second to every vehicle that is due, not finished and not moving."""
    count = 0
    for v, k in known.items():
        if k.get("done") or (v in running and running[v][speed_var] >= HALT_SPEED):
            continue
        k["wait"] += 1
        count += 1
    return count


def _record(vehicle: Dict[str, Any], route: Dict[str, Any], position: tuple, frame: int) -> None:
    """Store how far the vehicle moved along its straight route, one character for each second."""
    (x0, y0), (ux, uy) = route["origin"], route["direction"]
    at = max(round(((position[0] - x0) * ux + (position[1] - y0) * uy) * UNITS_PER_M), 0)
    if vehicle["first"] is None:
        vehicle["first"], vehicle["start"], vehicle["at"] = frame, at, at
        return
    while vehicle["first"] + len(vehicle["moves"]) < frame - 1:      # not on the road for a moment
        vehicle["moves"].append("0")
    move = min(max(at - vehicle["at"], 0), len(DIGITS) - 1)
    vehicle["moves"].append(DIGITS[move])
    vehicle["at"] += move


def _routes(traci: Any, route_ids: List[str]) -> Dict[str, Dict[str, Any]]:
    lanes = {traci.lane.getEdgeID(lane): lane for lane in traci.lane.getIDList() if not lane.startswith(":")}
    routes = {}
    for route in route_ids:
        segments = []
        for edge in traci.route.getEdges(route):
            shape = traci.lane.getShape(lanes[edge])
            segments.append({"lane": lanes[edge], "from": list(shape[0]), "to": list(shape[-1])})
        (x0, y0), (x1, y1) = segments[0]["from"], segments[-1]["to"]
        length = ((x1 - x0) ** 2 + (y1 - y0) ** 2) ** 0.5
        routes[route] = {"origin": (x0, y0), "direction": ((x1 - x0) / length, (y1 - y0) / length), "segments": segments}
    return routes


def _map(traci: Any, routes: Dict[str, Any], junctions: List[str], known: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "routes": [{"id": r, "segments": info["segments"]} for r, info in routes.items()],
        "types": [{"id": t, "length": traci.vehicletype.getLength(t)} for t in sorted({k["type"] for k in known.values()})],
        "signals": {j: [links[0][0] for links in traci.trafficlight.getControlledLinks(j)] for j in junctions},
    }
