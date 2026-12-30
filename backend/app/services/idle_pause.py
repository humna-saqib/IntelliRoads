"""
IntelliRoads - lets the live simulation rest while nobody looks at the site.

The simulator and all values stay in memory, so the traffic goes on from where it stopped.
A viewer is an open live connection or a REST call, both only with a valid sign in.
"""

from __future__ import annotations

import asyncio
import os
import time

from app.utils.logger import get_logger

logger = get_logger(__name__)

GRACE_SECONDS = 120.0     # a page reload or a short network cut does not pause it
FIRST_SECONDS = 600       # simulated time after a start: fills the roads and the 2 minute estimate
FRESH_SECONDS = 5.0       # longest wait of a request for new values after a pause


class IdlePause:
    """Used by the live loop (due, rest, fresh) and by everything a viewer calls (seen)."""

    def __init__(self, enabled: bool) -> None:
        self.enabled = enabled
        self.paused = False
        self._ticks = 0
        self._last_seen = time.monotonic()
        self._wake = asyncio.Event()
        self._fresh = asyncio.Event()

    @classmethod
    def from_env(cls) -> "IdlePause":
        return cls(os.environ.get("RUN_WHEN_WATCHED") == "1")

    async def seen(self) -> None:
        """A signed in viewer is here. After a pause this waits for new values, so old ones are not shown as live."""
        self._last_seen = time.monotonic()
        if not self.paused:
            return
        self._wake.set()
        try:
            await asyncio.wait_for(self._fresh.wait(), FRESH_SECONDS)
        except asyncio.TimeoutError:
            self.paused = False      # the next requests need not wait too
            logger.warning("No new values yet after the pause.")

    def due(self, viewers: int) -> bool:
        """Asked before each step. True when the loop must rest now."""
        now = time.monotonic()
        if viewers:
            self._last_seen = now
        if not self.enabled or self._ticks < FIRST_SECONDS or now - self._last_seen < GRACE_SECONDS:
            return False
        self.paused = True
        self._wake.clear()
        self._fresh.clear()
        return True

    async def rest(self) -> float:
        """Sleep until a viewer comes. Returns the seconds slept."""
        logger.info("Nobody is watching: the simulation is paused.")
        begun = time.time()     # not monotonic: that clock can stand still while the machine sleeps
        await self._wake.wait()
        slept = max(time.time() - begun, 0.0)
        logger.info(f"Somebody is watching: the simulation goes on after {slept:.0f} seconds.")
        return slept

    def fresh(self) -> None:
        """New values are stored."""
        self._ticks += 1
        self.paused = False
        self._fresh.set()
