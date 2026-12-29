"""
IntelliRoads - estimate of the traffic 2 minutes from now. Read only.
"""

from __future__ import annotations

from typing import Any, Dict

from fastapi import APIRouter, HTTPException, Request

router = APIRouter(prefix="/prediction", tags=["prediction"])


@router.get("")
async def get_prediction(request: Request) -> Dict[str, Any]:
    """The estimate for each junction, or why there is none, and how close the last estimates were."""
    service = getattr(request.app.state, "prediction", None)
    if service is None:
        raise HTTPException(status_code=503, detail="The estimate is not ready yet.")
    return service.snapshot()
