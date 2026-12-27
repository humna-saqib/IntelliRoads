"""
IntelliRoads – TraCI session manager.

Wraps the SUMO TraCI API and provides transparent MOCK mode when SUMO
is not installed so the REST/WebSocket backend can run standalone.
"""

from __future__ import annotations

import os
import random
import subprocess
import time
from pathlib import Path
from typing import Optional

from app.services.sumo_view import FAILED, STOPPED, SumoView
from app.utils.logger import get_logger

logger = get_logger(__name__)

RESTART_ATTEMPTS = 3     # headless relaunches after sumo-gui stops
RESTART_RETRIES = 15     # TraCI connection retries (1 s apart) in each

# ---------------------------------------------------------------------------
# Optional TraCI import – graceful fallback to MOCK mode
# ---------------------------------------------------------------------------
try:
    import traci  # type: ignore
    import sumolib  # type: ignore

    SUMO_AVAILABLE: bool = True
    logger.info("TraCI / SUMO libraries detected – LIVE mode available.")
except ImportError:
    SUMO_AVAILABLE = False
    logger.warning(
        "TraCI / SUMO libraries NOT found.  "
        "TraCISession will operate in MOCK mode."
    )


class TraCISession:
    """
    Manages the lifecycle of a TraCI connection to a running SUMO process.

    If SUMO is not installed (``SUMO_AVAILABLE is False``), the session
    enters *mock* mode: ``start()`` and ``step()`` succeed immediately,
    and helper methods return plausible fake data so the frontend works
    without any SUMO installation.

    Parameters
    ----------
    config_path : str | Path
        Path to the ``.sumocfg`` configuration file.
    host : str
        Hostname for the TraCI TCP connection (default ``'localhost'``).
    port : int
        Port for the TraCI TCP connection (default ``8813``).
    step_length : float
        Simulation step length in seconds (default ``1.0``).
    view : SumoView, optional
        Run ``sumo-gui`` on a virtual screen so the dashboard can show it.
        Only the live application passes this.
    """

    def __init__(
        self,
        config_path: str | Path,
        host: str = "localhost",
        port: int = 8813,
        step_length: float = 1.0,
        view: Optional[SumoView] = None,
    ) -> None:
        self.config_path: Path = Path(config_path)
        self.host: str = host
        self.port: int = port
        self.step_length: float = step_length
        self.view: Optional[SumoView] = view

        self._process: Optional[subprocess.Popen] = None  # type: ignore[type-arg]
        self._connected: bool = False
        self._sim_time: float = 0.0
        self._mock_mode: bool = not SUMO_AVAILABLE

        if self._mock_mode:
            logger.warning(
                "TraCISession initialised in MOCK mode – "
                "no real SUMO process will be spawned."
            )

    # ------------------------------------------------------------------
    # Public interface
    # ------------------------------------------------------------------

    def start(self) -> None:
        """
        Launch the SUMO subprocess and connect via TraCI.

        In mock mode this is a no-op (just sets the connected flag).

        Raises
        ------
        FileNotFoundError
            If the SUMO binary or config file cannot be located.
        ConnectionRefusedError
            If TraCI cannot connect within the expected window.
        """
        if self._mock_mode:
            logger.info("MOCK start() – skipping SUMO subprocess launch.")
            self._connected = True
            self._sim_time = 0.0
            return

        if not self.config_path.exists():
            raise FileNotFoundError(
                f"SUMO config file not found: {self.config_path}"
            )

        if self.view is not None and self.view.reason is None:
            try:
                binary, options, env = self.view.prepare()
                # Bounded retries, and stop at once if sumo-gui exits.
                self._launch(binary, "0", options, env=env, num_retries=30)
                self.view.attach(traci)
                return
            except Exception as exc:  # noqa: BLE001 - the site must work without the view
                logger.warning(f"SUMO view could not start ({exc}); using headless SUMO.")
                self._drop_view()

        if self.view is not None:          # the view failed: headless, whatever SUMO_USE_GUI says
            self._launch(self._find_sumo_binary(gui=False), "0")
            return

        sumo_binary: str = self._find_sumo_binary()

        sumo_delay = os.environ.get("SUMO_DELAY")
        if sumo_delay is None:
            want_gui = os.environ.get("SUMO_USE_GUI", "1").lower() in ("1", "true", "yes")
            sumo_delay = "200" if want_gui else "0"

        self._launch(sumo_binary, sumo_delay)

    def _launch(
        self,
        sumo_binary: str,
        sumo_delay: str,
        options: Optional[list] = None,
        env: Optional[dict] = None,
        num_retries: Optional[int] = None,
    ) -> None:
        """Start one SUMO program and connect TraCI to it."""
        cmd = [
            sumo_binary,
            "-c", str(self.config_path),
            "--remote-port", str(self.port),
            "--step-length", str(self.step_length),
            "--delay", sumo_delay,
            "--no-step-log", "true",
            "--verbose", "false",
            "--no-warnings", "true",   # stderr goes to the log: keep it to errors
            "--start",  # auto-run instead of waiting for a manual GUI click
            "--quit-on-end",
            *(options or []),
        ]

        logger.info(f"Spawning SUMO: {' '.join(cmd)}")
        try:
            self._process = subprocess.Popen(
                cmd,
                stdout=subprocess.DEVNULL,
                # stderr is inherited, so SUMO's errors reach the container log.
                env=env,
            )
        except FileNotFoundError as exc:
            raise FileNotFoundError(
                f"SUMO binary '{sumo_binary}' not found on PATH."
            ) from exc

        # Give SUMO a moment to open the TraCI socket
        time.sleep(1.5)

        try:
            if num_retries is None:
                traci.init(port=self.port, host=self.host)
            else:
                traci.init(port=self.port, host=self.host, numRetries=num_retries, proc=self._process)
            self._connected = True
            self._sim_time = traci.simulation.getTime()
            logger.info(
                f"TraCI connected on {self.host}:{self.port}  "
                f"sim_time={self._sim_time:.1f}s"
            )
        except ConnectionRefusedError as exc:
            self._terminate_process()
            raise ConnectionRefusedError(
                f"TraCI could not connect to SUMO on "
                f"{self.host}:{self.port}.  Is SUMO running?"
            ) from exc
        except Exception:
            self._discard_connection()     # leave nothing behind for the next attempt
            self._terminate_process()
            raise

    def step(self) -> float:
        """
        Advance the simulation by one step.

        Returns
        -------
        float
            The new simulation time in seconds.
        """
        if self._mock_mode:
            self._sim_time += self.step_length
            return self._sim_time

        if not self._connected:
            logger.warning("step() called while not connected – returning cached time.")
            return self._sim_time

        viewing = self.view is not None and self.view.active
        try:
            if viewing:
                self.view.before_step()
            traci.simulationStep()
            self._sim_time = traci.simulation.getTime()
            if viewing:
                self.view.after_step()
        except Exception as exc:  # noqa: BLE001
            logger.error(f"TraCI step() error: {exc}")
            if viewing:
                self._restart_headless()
            else:
                self._connected = False

        return self._sim_time

    def close(self) -> None:
        """Close the TraCI connection and terminate the SUMO subprocess."""
        if self._mock_mode:
            logger.info("MOCK close() – nothing to tear down.")
            self._connected = False
            return

        if self._connected:
            try:
                traci.close()
                logger.info("TraCI connection closed.")
            except Exception as exc:  # noqa: BLE001
                logger.warning(f"Error while closing TraCI: {exc}")
            finally:
                self._connected = False

        self._terminate_process()
        if self.view is not None:
            self.view.stop()

    def reload(self) -> None:
        """Close and restart the session, re-reading the config/route files
        from disk. Used between training/evaluation episodes when the route
        file has been regenerated (see app.sumo_tools.route_generator) so
        each episode runs against fresh, independently randomized traffic
        demand rather than reusing the same SUMO process state.
        """
        self.close()
        self.start()

    def simulator_died(self) -> bool:
        """``True`` when sumo-gui has stopped and the next ``step()`` will replace it."""
        if self.view is None or not self.view.active or self._process is None:
            return False
        try:
            self._process.wait(timeout=0.5)    # a killed program takes a moment to end
        except subprocess.TimeoutExpired:
            return False
        return True

    def is_connected(self) -> bool:
        """Return ``True`` if the session is active (including mock mode)."""
        return self._connected

    def get_simulation_time(self) -> float:
        """Return the current simulation time in seconds."""
        if not self._mock_mode and self._connected:
            try:
                self._sim_time = traci.simulation.getTime()
            except Exception:  # noqa: BLE001
                pass
        return self._sim_time

    # ------------------------------------------------------------------
    # Mock helpers – used by VehicleDataService when SUMO not available
    # ------------------------------------------------------------------

    @property
    def mock_mode(self) -> bool:
        """``True`` when SUMO is not available or connection is closed."""
        return self._mock_mode or not self._connected

    # ------------------------------------------------------------------
    # Internal helpers
    # ------------------------------------------------------------------

    def _drop_view(self, reason: str = FAILED) -> None:
        """Close sumo-gui and the virtual screen and do not try them again."""
        self._discard_connection()
        self._terminate_process()
        self.view.fail(reason)

    def _discard_connection(self) -> None:
        """Forget the TraCI connection, even when its program is already gone."""
        try:
            traci.close(False)
        except Exception:  # noqa: BLE001 - there may be no connection
            # close() keeps the connection registered if it cannot send, and
            # that would make every later traci.init() fail.
            pool = traci.connection._connections
            pool.pop("default", None)
            pool.pop("", None)
        self._connected = False

    def _restart_headless(self) -> None:
        """sumo-gui stopped while running: carry on without it from the same time.

        Vehicles on the road are lost, but the clock keeps going and the data stays real.
        If no headless SUMO can be started, the server process exits so that it is
        restarted (Docker), instead of serving mock data.
        """
        logger.warning("sumo-gui stopped; restarting the simulation with headless SUMO.")
        self._drop_view(STOPPED)
        for attempt in range(1, RESTART_ATTEMPTS + 1):
            try:
                self.port = sumolib.miscutils.getFreeSocketPort()
                self._launch(
                    self._find_sumo_binary(gui=False), "0",
                    ["--begin", str(self._sim_time)], num_retries=RESTART_RETRIES,
                )
                return
            except Exception as exc:  # noqa: BLE001
                logger.error(f"Headless restart {attempt}/{RESTART_ATTEMPTS} failed: {exc}")
        logger.critical("SUMO cannot be restarted; stopping the server so that it is started again.")
        getattr(logger, "complete", lambda: None)()   # queued log lines are lost by _exit
        os._exit(1)

    @staticmethod
    def _find_sumo_binary(gui: Optional[bool] = None) -> str:
        """
        Locate the SUMO binary from the SUMO_HOME env variable or PATH.

        Prefers the headless ``sumo`` binary since this is an unattended
        backend service — ``sumo-gui`` opens a window that (without
        ``--start``) waits for a manual play click and has no display to
        render to on a server, which hangs application startup. Set
        ``SUMO_USE_GUI=1`` to explicitly opt into the GUI binary instead.
        """
        binary_override: str | None = os.environ.get("SUMO_BINARY")
        if binary_override and gui is None:
            return binary_override

        want_gui = os.environ.get("SUMO_USE_GUI", "1").lower() in ("1", "true", "yes") if gui is None else gui
        names = ["sumo-gui", "sumo"] if want_gui else ["sumo", "sumo-gui"]

        sumo_home: str | None = os.environ.get("SUMO_HOME")
        if sumo_home:
            for name in names:
                candidate = Path(sumo_home) / "bin" / name
                if candidate.exists():
                    return str(candidate)
                candidate_exe = candidate.with_suffix(".exe")
                if candidate_exe.exists():
                    return str(candidate_exe)

        # Fall back to whatever is on PATH, preferring the headless binary.
        return names[0]

    def _terminate_process(self) -> None:
        """Terminate the SUMO subprocess if it is still running."""
        if self._process is not None:
            try:
                self._process.terminate()
                self._process.wait(timeout=5)
                logger.info("SUMO subprocess terminated.")
            except Exception as exc:  # noqa: BLE001
                logger.warning(f"Could not terminate SUMO process: {exc}")
            finally:
                self._process = None
