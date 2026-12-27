"""IntelliRoads - the latest sumo-gui picture of the live simulation (view only)."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException, Request, Response
from fastapi.responses import JSONResponse

from app.services.sumo_view import OFF

router = APIRouter(tags=["SUMO view"])

NO_STORE = {"Cache-Control": "no-store"}


@router.get("/sumo-view/frame")
async def sumo_view_frame(request: Request) -> Response:
    """200 with a PNG, 202 while the first picture is being taken, 503 when the view cannot be used.

    Each request also tells the server that somebody is watching."""
    view = getattr(request.app.state, "sumo_view", None)
    if view is None or not view.active:
        raise HTTPException(status_code=503, detail=(view and view.reason) or OFF, headers=NO_STORE)
    view.watch()
    frame = view.latest_frame()
    if frame is None:
        return JSONResponse({"status": "starting"}, status_code=202, headers=NO_STORE)
    return Response(frame, media_type="image/png", headers=NO_STORE)
