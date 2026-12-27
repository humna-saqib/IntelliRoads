"""
IntelliRoads – RL Environment evaluation and Controller mode management API endpoints.
"""

from __future__ import annotations

from typing import Dict, Any
from fastapi import APIRouter, Depends, HTTPException, Request, Body

from app.models.rl import RLStats
from app.services.db_logger import DBLogger
from app.core.state_store import InMemoryStateStore
from app.controllers.dqn_controller import DQNController, ControllerMode

router = APIRouter(prefix="/rl", tags=["rl"])


def get_db_logger(request: Request) -> DBLogger:
    return request.app.state.db_logger


def get_store(request: Request) -> InMemoryStateStore:
    return request.app.state.store


def get_dqn_controller(request: Request) -> DQNController:
    return request.app.state.dqn_controller


@router.get("/stats", response_model=RLStats)
async def get_rl_stats(db_logger: DBLogger = Depends(get_db_logger)) -> RLStats:
    """
    Evaluation utility: inspect collected RL state vectors, rewards, and
    transition counts.
    """
    return await db_logger.get_rl_stats()


@router.get("/mode")
async def get_controller_mode(store: InMemoryStateStore = Depends(get_store)) -> Dict[str, str]:
    """
    Get current signal controller operating mode (RULE_BASED or DQN).
    """
    mode = await store.get_controller_mode()
    return {"mode": mode}


@router.get("/model")
async def get_active_model(dqn_controller: Any = Depends(get_dqn_controller)) -> Dict[str, Any]:
    """
    Which model drives the live DQN mode: the final obs-v2 FYP model (with its checkpoint hash, observation schema,
    selected episode and decision statistics) or the legacy 5-feature demo model.
    """
    describe = getattr(dqn_controller, "describe", None)
    if callable(describe):
        return describe()
    return {"model": "legacy 5-feature demo model", "mode": dqn_controller.get_mode().value}


@router.post("/mode")
async def set_controller_mode(
    payload: Dict[str, str] = Body(..., example={"mode": "DQN"}),
    store: InMemoryStateStore = Depends(get_store),
    dqn_controller: DQNController = Depends(get_dqn_controller),
) -> Dict[str, str]:
    """
    Select active signal controller operating mode (RULE_BASED or DQN).
    Allows switching to DQN controller while maintaining old rule-based controller for comparison.
    """
    requested_mode = payload.get("mode", "").upper()
    if requested_mode not in ("RULE_BASED", "DQN"):
        raise HTTPException(
            status_code=400,
            detail=f"Invalid controller mode '{requested_mode}'. Supported modes: 'RULE_BASED', 'DQN'."
        )

    mode_enum = ControllerMode(requested_mode)
    locked = getattr(dqn_controller, "locked_rule_based", False) is True
    if locked and mode_enum != ControllerMode.RULE_BASED:
        raise HTTPException(status_code=409, detail="The DDQN model is not loaded. The rule-based system stays in control.")
    dqn_controller.set_mode(mode_enum)
    await store.set_controller_mode(requested_mode)
    return {"status": "success", "mode": requested_mode}


@router.get("/state/{intersection_id}")
async def get_intersection_rl_state(intersection_id: str) -> Dict[str, Any]:
    """
    Qasim's Deliverable API:
    Fetch live RL state vector and feature breakdown for a given intersection.
    Returns:
      rl_state_vector: [vehicle_count, queue_length, avg_waiting_time, lane_occupancy, current_phase]
    """
    from app.services.traffic_state_service import get_traffic_state_service

    service = get_traffic_state_service()
    raw_details = service.get_raw_state(intersection_id)
    vector = service.get_state_vector(intersection_id)
    return {
        "intersection_id": intersection_id,
        "rl_state_vector": vector,
        "features": raw_details,
    }


@router.get("/state")
async def get_all_intersections_rl_state() -> Dict[str, Any]:
    """
    Qasim's Deliverable API:
    Fetch live RL state vectors for all monitored intersections.
    """
    from app.services.traffic_state_service import get_traffic_state_service

    service = get_traffic_state_service()
    intersections = ["junctionA", "junctionB", "junctionC", "junctionD"]
    return {
        j: {
            "rl_state_vector": service.get_state_vector(j),
            "features": service.get_raw_state(j),
        }
        for j in intersections
    }

