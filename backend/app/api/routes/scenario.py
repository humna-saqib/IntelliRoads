"""
IntelliRoads – manual traffic injection endpoint.

Lets an operator add a chosen number of vehicles to the running SUMO
simulation from the portal, to observe how the active signal controller
(rule-based or DQN) responds to the extra load.
"""

from __future__ import annotations

import itertools
from typing import Literal

import traci
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from app.services.traci_session import TraCISession

router = APIRouter(prefix="/scenario", tags=["scenario"])

# Limits for manual additions. LOAD_CAP counts vehicles running plus vehicles waiting or scheduled to
# enter. Each value is the highest tested load where the DDQN beat fixed time on every seed when topping
# up with that type: 200 for cars (motorcycles were tested at 200 only), 160 for buses (at 200 buses the
# DDQN won 2 of 10 seeds). Mixes of types were not measured.
LOAD_CAPS = {"passenger": 200, "motorcycle": 200, "bus": 160}
MAX_PER_ADD = 50

ROUTES = [
    "route_top_east", "route_top_west",
    "route_bottom_east", "route_bottom_west",
    "route_left_south", "route_left_north",
    "route_right_south", "route_right_north",
]

_counter = itertools.count(1)
# Manual vehicles that SUMO may not have tried to insert yet: id -> scheduled departure time.
# Without them, quick repeated requests would not see each other and could pass the limit.
_scheduled: dict[str, float] = {}


class InjectRequest(BaseModel):
    count: int = Field(..., ge=1, description=f"Number of vehicles to add (at most {MAX_PER_ADD})")
    vehicle_type: Literal["passenger", "motorcycle", "bus"] = "passenger"
    route: str = Field("all", description="A route id from /scenario/routes, or 'all' to spread evenly")
    spacing: float = Field(1.0, ge=0.5, le=10.0, description="Seconds between departures on the same route")


def _road_load(now: float) -> tuple[int, int]:
    """Return (vehicles on the road, vehicles waiting or scheduled to enter)."""
    running = set(traci.vehicle.getIDList())
    # After its departure time a vehicle is running, pending or gone, so it no longer needs tracking.
    for veh_id, depart in list(_scheduled.items()):
        if veh_id in running or depart < now - 1.0:
            del _scheduled[veh_id]
    waiting = (set(traci.simulation.getPendingVehicles()) | set(_scheduled)) - running
    return len(running), len(waiting)


def _require_live(request: Request) -> TraCISession:
    session: TraCISession = request.app.state.session
    if session.mock_mode:
        raise HTTPException(status_code=409, detail="SUMO is not connected (mock mode); cannot inject vehicles.")
    return session


def _room(vehicle_type: str, load: int) -> int:
    return max(LOAD_CAPS[vehicle_type] - load, 0)


@router.get("/routes")
async def list_routes() -> dict:
    return {"routes": ROUTES, "max_vehicles": MAX_PER_ADD}


@router.get("/capacity")
async def capacity(request: Request) -> dict:
    session = _require_live(request)
    on_road, waiting = _road_load(session.get_simulation_time())
    return {
        "max_per_add": MAX_PER_ADD,
        "on_road": on_road,
        "waiting": waiting,
        "limits": {t: {"cap": cap, "room": _room(t, on_road + waiting)} for t, cap in LOAD_CAPS.items()},
    }


@router.post("/inject")
async def inject_vehicles(body: InjectRequest, request: Request) -> dict:
    session = _require_live(request)
    if body.route != "all" and body.route not in ROUTES:
        raise HTTPException(status_code=422, detail=f"Unknown route '{body.route}'.")

    targets = ROUTES if body.route == "all" else [body.route]
    now = session.get_simulation_time()
    # No await between this check and the adds below, so two requests cannot use the same room.
    on_road, waiting = _road_load(now)
    cap = LOAD_CAPS[body.vehicle_type]
    room = _room(body.vehicle_type, on_road + waiting)
    allowed = min(room, MAX_PER_ADD)
    if body.count > allowed:
        if room == 0:
            full = "No room for buses." if body.vehicle_type == "bus" else "The road is full."
            detail = f"{full} The limit is {cap} vehicles. You can add 0 more until some leave."
        elif body.count > MAX_PER_ADD:
            detail = f"You can add at most {MAX_PER_ADD} vehicles at a time. You can add {allowed} more now."
        else:
            detail = f"Not enough room. The limit is {cap} vehicles. You can add {allowed} more now."
        raise HTTPException(status_code=422, detail=detail)
    added = 0
    per_route: dict[str, int] = {}
    for i in range(body.count):
        route = targets[i % len(targets)]
        slot = per_route.get(route, 0)
        per_route[route] = slot + 1
        veh_id = f"manual_{next(_counter)}"
        depart = now + 1.0 + slot * body.spacing
        try:
            traci.vehicle.add(
                veh_id, route, typeID=body.vehicle_type,
                depart=str(depart),
                departLane="best", departSpeed="max",
            )
            _scheduled[veh_id] = depart
            added += 1
        except traci.TraCIException as exc:
            raise HTTPException(status_code=500, detail=f"SUMO rejected vehicle {veh_id}: {exc}") from exc

    return {"status": "ok", "added": added, "vehicle_type": body.vehicle_type, "per_route": per_route}
