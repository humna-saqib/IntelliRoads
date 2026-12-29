"""
Real sumo-gui picture of the live simulation, for the dashboard. View only.

The live SUMO program itself runs as ``sumo-gui`` on a virtual screen (Xvfb),
so the picture shows the same simulation the dashboard reads. Turned on with
``SUMO_VIEW=1``. ``TraCISession`` falls back to headless ``sumo`` when any part
of this cannot start.

A picture is taken only while somebody asked for one in the last few seconds.
"""

from __future__ import annotations

import os
import select
import shutil
import subprocess
import tempfile
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from app.utils.logger import get_logger

logger = get_logger(__name__)

SETTINGS_FILE = Path(__file__).resolve().parents[2] / "sumo" / "config" / "view.xml"
WATCH_SECONDS = 5.0       # capture stops this long after the last request
MAX_FRAME_AGE_S = 5.0     # an older picture is not "live" and is not served
HALF_WIDTH_M = 330.0      # part of the map shown: all four junctions

OFF = "SUMO view is turned off on this server."
FAILED = "SUMO view could not start. The simulation is running without it."
STOPPED = "SUMO view stopped. The simulation is running without it."


class SumoView:
    """Virtual screen, sumo-gui options and the latest picture."""

    def __init__(self) -> None:
        self.reason: Optional[str] = None      # set when the view cannot be used
        self.active = False                    # sumo-gui is the running simulator
        self._xvfb: Optional[subprocess.Popen] = None  # type: ignore[type-arg]
        self._dir: Optional[str] = None
        self._traci: Any = None
        self._view_id = ""
        self._bars: List[Tuple[str, str, int]] = []    # polygon id, junction, link index
        self._colours: Dict[str, Tuple[int, int, int, int]] = {}
        self._watched_until = 0.0
        self._pending = False
        self._frame: Optional[bytes] = None
        self._frame_time = 0.0
        self.frame_id = ""                     # names the picture; grows, also over a restart

    @classmethod
    def from_env(cls) -> Optional["SumoView"]:
        return cls() if os.environ.get("SUMO_VIEW") == "1" else None

    # ------------------------------------------------------------------ start and stop
    def prepare(self) -> Tuple[str, List[str], Dict[str, str]]:
        """Start the virtual screen. Returns (sumo-gui path, extra options, environment)."""
        home = os.environ.get("SUMO_HOME")
        binary = str(Path(home) / "bin" / "sumo-gui") if home else ""
        if not os.path.isfile(binary):
            binary = shutil.which("sumo-gui") or ""
        if not binary:
            raise FileNotFoundError("sumo-gui was not found")

        self._dir = tempfile.mkdtemp(prefix="sumo-view-")
        display = self._start_xvfb()
        env = {**os.environ, "DISPLAY": display}
        if not os.access(env.get("HOME") or "/nonexistent", os.W_OK):
            env["HOME"] = self._dir            # sumo-gui and Mesa write small cache files
        options = [
            "--gui-settings-file", str(SETTINGS_FILE),
            "--window-size", "1000,1150",
            "--window-pos", "0,0",
        ]
        return binary, options, env

    def _start_xvfb(self) -> str:
        # -displayfd: Xvfb picks a free display itself, so an old lock file cannot stop it.
        read_fd, write_fd = os.pipe()
        try:
            self._xvfb = subprocess.Popen(
                ["Xvfb", "-displayfd", str(write_fd), "-screen", "0", "1280x1280x24", "-nolisten", "tcp"],
                pass_fds=(write_fd,), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            )
            os.close(write_fd)
            write_fd = -1
            text = b""
            deadline = time.monotonic() + 10.0
            while not text.endswith(b"\n"):
                ready, _, _ = select.select([read_fd], [], [], max(deadline - time.monotonic(), 0.0))
                chunk = os.read(read_fd, 16) if ready else b""
                if not chunk:
                    raise RuntimeError("Xvfb did not start")
                text += chunk
            return f":{int(text)}"
        finally:
            os.close(read_fd)
            if write_fd >= 0:
                os.close(write_fd)

    def attach(self, traci: Any) -> None:
        """Set up the picture once TraCI is connected to sumo-gui."""
        self._traci = traci
        self._view_id = traci.gui.getIDList()[0]
        w = HALF_WIDTH_M
        traci.gui.setBoundary(self._view_id, -w, -w, w, w)
        self._add_signal_bars()
        self.active = True

    def fail(self, reason: str = FAILED) -> None:
        self.stop()
        self.reason = reason

    def stop(self) -> None:
        self.active = False
        self._pending = False
        self._frame = None
        self._bars, self._colours = [], {}
        if self._xvfb is not None:
            try:
                self._xvfb.terminate()
                self._xvfb.wait(timeout=5)
            except Exception as exc:  # noqa: BLE001
                logger.warning(f"Could not stop Xvfb: {exc}")
                self._xvfb.kill()
            self._xvfb = None
        if self._dir is not None:
            shutil.rmtree(self._dir, ignore_errors=True)
            self._dir = None

    # ------------------------------------------------------------------ pictures
    def watch(self) -> None:
        """Somebody is looking: keep taking pictures for a few seconds."""
        self._watched_until = time.monotonic() + WATCH_SECONDS

    def latest_frame(self) -> Optional[bytes]:
        if self._frame is None or time.monotonic() - self._frame_time > MAX_FRAME_AGE_S:
            return None
        return self._frame

    def before_step(self) -> None:
        """Ask for a picture; sumo-gui writes it during the next simulation step."""
        self._pending = False
        if not self.active or time.monotonic() >= self._watched_until:
            return
        try:
            self._paint_signal_bars()
            path = self._path()
            if os.path.exists(path):
                os.remove(path)
            self._traci.gui.screenshot(self._view_id, path)
            self._pending = True
        except Exception as exc:  # noqa: BLE001 - the picture must never stop the simulation
            logger.warning(f"SUMO view capture failed: {exc}")

    def after_step(self) -> None:
        if not self._pending:
            return
        self._pending = False
        try:
            data = Path(self._path()).read_bytes()
        except OSError as exc:
            logger.warning(f"SUMO view picture is missing: {exc}")
            return
        if data[-8:-4] == b"IEND":      # a complete PNG
            self._frame, self._frame_time = data, time.monotonic()
            self.frame_id = str(time.time_ns() // 1_000_000)

    def _path(self) -> str:
        return os.path.join(self._dir or tempfile.gettempdir(), "frame.png")

    # ------------------------------------------------------------------ signal colours
    # The built in stop lines are too thin at this zoom, so a thick bar beside
    # each incoming lane shows its signal. The bars do not affect traffic.
    def _add_signal_bars(self) -> None:
        traci = self._traci
        for junction in traci.trafficlight.getIDList():
            seen = set()
            for index, links in enumerate(traci.trafficlight.getControlledLinks(junction)):
                if not links or links[0][0] in seen:
                    continue
                lane = links[0][0]
                seen.add(lane)
                (x0, y0), (x1, y1) = traci.lane.getShape(lane)[-2:]
                length = ((x1 - x0) ** 2 + (y1 - y0) ** 2) ** 0.5
                ux, uy = (x1 - x0) / length, (y1 - y0) / length
                # 11 m to the driver's right of the lane, from 34 m to 8 m before its end
                ends = [(x1 - ux * m + uy * 11, y1 - uy * m - ux * 11) for m in (34, 8)]
                bar = f"view_signal_{lane}"
                traci.polygon.add(bar, ends, (255, 0, 0, 255), layer=200, lineWidth=5)
                self._bars.append((bar, junction, index))

    def _paint_signal_bars(self) -> None:
        states: Dict[str, str] = {}
        for bar, junction, index in self._bars:
            if junction not in states:
                states[junction] = self._traci.trafficlight.getRedYellowGreenState(junction)
            letter = states[junction][index].lower()
            colour = (0, 220, 0, 255) if letter == "g" else (255, 190, 0, 255) if letter == "y" else (255, 0, 0, 255)
            if self._colours.get(bar) != colour:
                self._traci.polygon.setColor(bar, colour)
                self._colours[bar] = colour
