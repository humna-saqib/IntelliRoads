"""IntelliRoads - the Compare tab: fixed timing against DDQN AI on the same traffic."""

from __future__ import annotations

import gzip
import json
from functools import lru_cache
from pathlib import Path
from typing import Any, Dict, Literal

from fastapi import APIRouter, HTTPException, Request, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from app.core.traffic_limits import LOAD_CAPS
from app.compare.pair import LEVELS, NOTE
from app.compare.simulation import MEASURED_S, WARMUP_S
from app.controllers import model_registry
from app.controllers.fyp_dqn_controller import DEFAULT_MODEL_PATH, DEFAULT_MODEL_SHA256
from app.services.compare_service import Busy, LowMemory, compare_service

router = APIRouter(prefix="/compare", tags=["compare"])

AVERAGE_FILE = Path(__file__).resolve().parents[3] / "data" / "compare_average.json"
# The levels shown on the page. "heavy" (2x) stays in LEVELS and in the saved average, for tests and study only.
SHOWN = ("normal", "busy")
GONE = "This comparison is not available any more. Please start a new one."


class StartRequest(BaseModel):
    traffic: Literal["normal", "busy"] = "normal"
    extra_cars: int = Field(0, ge=0, le=LOAD_CAPS["passenger"], description="Cars added when the measured time starts")


@lru_cache(maxsize=1)
def _average() -> Dict[str, Any]:
    return json.loads(AVERAGE_FILE.read_text(encoding="utf-8"))


@router.get("/options")
def options() -> Dict[str, Any]:
    """What can be chosen, and the newest job so a reopened tab can carry on."""
    usual = {row["traffic"]: row["vehicles_at_start"] for row in _average()["levels"]}
    return {
        "levels": [{"id": k, **LEVELS[k], "usual_vehicles_at_start": usual[k]} for k in SHOWN],
        "max_vehicles": LOAD_CAPS["passenger"],
        "seconds": MEASURED_S,
        "warmup_seconds": WARMUP_S,
        "note": NOTE,
        "latest_job": compare_service.latest(),
    }


@router.get("/average")
def average() -> Dict[str, Any]:
    """The saved average of 10 runs for each traffic level on the page (see compare_average.py)."""
    data = _average()
    try:
        live = model_registry.active_model(DEFAULT_MODEL_PATH, DEFAULT_MODEL_SHA256)[1]
    except model_registry.RegistryError:
        live = None
    levels = [row for row in data["levels"] if row["traffic"] in SHOWN]
    return {**data, "levels": levels, "same_model_as_live": live == data["model"]["sha256"]}


@router.post("/jobs", status_code=202)
def start(body: StartRequest) -> Any:
    try:
        return compare_service.start(body.traffic, body.extra_cars)
    except Busy as exc:
        return JSONResponse({"detail": str(exc), "job": exc.job}, status_code=409)
    except LowMemory as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@router.get("/jobs/{job_id}")
def job(job_id: str) -> Dict[str, Any]:
    found = compare_service.job(job_id)
    if found is None:
        raise HTTPException(status_code=404, detail=GONE)
    return found


@router.get("/jobs/{job_id}/result")
def result(job_id: str, request: Request) -> Response:
    found, data = compare_service.job(job_id), compare_service.result(job_id)
    if found is None:
        raise HTTPException(status_code=404, detail=GONE)
    if data is None:
        waiting = found["status"] == "running"
        raise HTTPException(status_code=409, detail="The comparison is still running." if waiting else found["error"])
    headers = {"Vary": "Accept-Encoding"}
    if "gzip" in request.headers.get("accept-encoding", ""):
        headers["Content-Encoding"] = "gzip"
    else:
        data = gzip.decompress(data)
    return Response(data, media_type="application/json", headers=headers)
