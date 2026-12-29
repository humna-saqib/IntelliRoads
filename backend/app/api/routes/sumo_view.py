"""IntelliRoads - the latest sumo-gui picture of the live simulation (view only)."""

from __future__ import annotations

import asyncio
import time
from typing import Optional

from fastapi import APIRouter, HTTPException, Request, Response
from fastapi.responses import JSONResponse

from app.services.sumo_view import OFF

router = APIRouter(tags=["SUMO view"])

NO_STORE = {"Cache-Control": "no-store"}
HOLD_SECONDS = 3.0     # longest wait for a new picture; shorter than WATCH_SECONDS
CHECK_SECONDS = 0.04


@router.get("/sumo-view/frame")
async def sumo_view_frame(request: Request, after: Optional[str] = None) -> Response:
    """200 with a PNG, 202 while the first picture is being taken, 503 when the view cannot be used.

    With ``after`` (the X-Frame-Id of the picture the caller has) the answer is held until there is
    another picture, or 204 when none comes. This does not make the simulator take more pictures.
    Each request also tells the server that somebody is watching."""
    view = getattr(request.app.state, "sumo_view", None)
    if view is None or not view.active:
        raise HTTPException(status_code=503, detail=(view and view.reason) or OFF, headers=NO_STORE)
    view.watch()
    if after is not None:
        deadline = time.monotonic() + HOLD_SECONDS
        while view.active and time.monotonic() < deadline:
            if view.latest_frame() is not None and view.frame_id != after:
                break
            await asyncio.sleep(CHECK_SECONDS)
        if not view.active:
            raise HTTPException(status_code=503, detail=view.reason or OFF, headers=NO_STORE)
    frame = view.latest_frame()
    if frame is None:
        return JSONResponse({"status": "starting"}, status_code=202, headers=NO_STORE)
    if view.frame_id == after:
        return Response(status_code=204, headers=NO_STORE)
    return Response(frame, media_type="image/png", headers={**NO_STORE, "X-Frame-Id": view.frame_id})
