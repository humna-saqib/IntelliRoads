"""
IntelliRoads - estimate of the density at each junction 2 minutes from now.

Only for reading: nothing here changes a light, an alert or the map. The inputs and the network are the code
of the study (``prediction``), fed with the last 5 minutes of the live simulator. Everything is kept in memory.

"Density now" is the fullest road of a junction at one second. What is estimated, and what an estimate is later
compared with, is the fullest road averaged over the minute around the moment 2 minutes later, as in the study.
The plain word compares the estimate with the average of the last minute: one second mostly shows the red light.
"""

from __future__ import annotations

import asyncio
import hashlib
import io
import time
from collections import deque
from pathlib import Path
from typing import Any, Deque, Dict, List, Optional, Tuple

import numpy as np
import torch

from app.utils.logger import get_logger
from prediction.features import HISTORY, LENGTH_KM, build
from prediction.make_data import HORIZONS, JUNCTIONS, LANES
from prediction.train_eval import HALF, Net, weighted_inputs

logger = get_logger(__name__)

MODEL_PATH = Path(__file__).resolve().parents[2] / "data" / "models" / "prediction_2min.pt"
MODEL_SHA256 = "1c51a6e00924e8d02ffc2e6e85c465ae7f63dd825541c641433d32a21de6d151"

EVERY = 10                                 # seconds between two estimates
AHEAD = HORIZONS[0]                        # 120 seconds; the other outputs of the model are not used
CHECK_AFTER = AHEAD + HALF - 1             # the last second of the minute an estimate is compared with
SCORE_SECONDS = 1800
MAX_AGE = 30                               # an older estimate is not shown
STALE_SECONDS = 15.0                       # wall time without new data

MOCK = "The estimate is not available, because the simulator is not connected."
NO_MODEL = "The estimate is not available, because its model file is missing or wrong."
STOPPED = "The estimate is not available, because the live data has stopped."
FAILED = "The estimate is not available now, because of a fault on the server."

READING = ("Density now is this second. The expected value is the average of one minute, so a red light can make them "
           "differ. The words compare the expected value with the average of the last minute.")

Row = Tuple[np.ndarray, ...]
READINGS = (("count", np.int16), ("halt", np.int16), ("speed", np.float32), ("entered", np.int8), ("phase", np.int8))


class PredictionModel:
    """The average of the five networks of the study, for the 2 minute output only."""

    def __init__(self, path: Path = MODEL_PATH, sha256: str = MODEL_SHA256) -> None:
        raw = Path(path).read_bytes()
        if hashlib.sha256(raw).hexdigest() != sha256:
            raise ValueError("wrong checksum")
        data = torch.load(io.BytesIO(raw), map_location="cpu", weights_only=True)
        self.tested: Dict[str, Dict[str, float]] = data["tested"]
        self._members = []
        with torch.random.fork_rng(devices=[]):    # new networks draw random numbers; leave the server's own alone
            for m in data["members"]:
                net = Net(len(m["cols"]), m["hidden"])
                net.load_state_dict(m["state"])
                self._members.append((net.eval(), m["cols"], m["mu"], m["sd"], m["base"].numpy()))

    def estimate(self, run: Dict[str, np.ndarray]) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
        """Of the four junctions, from the last 5 minutes: density now, average of the last minute, expected density."""
        last = len(run["count"]) - 1
        worst = (run["count"] / LENGTH_KM).reshape(-1, 4, 4).max(2)
        past = worst[last - HISTORY + 1:]
        recent = past[-60:].mean(0)
        x = torch.as_tensor(build(run, [last])[0])
        base = weighted_inputs({"simple": {
            name: value[None, :, None] for name, value in (
                ("stays as now", worst[last]), ("average of last minute", recent),
                ("average of 5 minutes", past.mean(0)))}})
        out = []
        with torch.no_grad():
            for net, cols, mu, sd, weights in self._members:
                d, _ = net(((x[..., cols] - mu) / sd).clamp(-6, 6))
                out.append((d.numpy() + base @ weights).clip(0)[0, :, 0])
        return worst[last], recent, np.mean(out, 0)


def _load_model() -> Optional[PredictionModel]:
    try:
        return PredictionModel()
    except Exception as exc:  # noqa: BLE001 - the site works without the estimate
        logger.error(f"The prediction model cannot be used: {exc}")
        return None


class LaneReader:
    """Reads one second of traffic the same way as the recorder of the training data."""

    def __init__(self) -> None:
        self._before: Optional[List[set]] = None

    def restart(self) -> None:
        self._before = None

    def read(self, conn) -> Optional[Row]:
        """The readings of this second, or None for the first one: entering cars need the second before."""
        from traci import constants as tc

        before = self._before
        if before is None:                 # a new simulator forgets what was subscribed
            for lane in LANES:
                conn.lane.subscribe(lane, (tc.LAST_STEP_VEHICLE_ID_LIST, tc.LAST_STEP_VEHICLE_HALTING_NUMBER, tc.LAST_STEP_MEAN_SPEED))
        lanes = [conn.lane.getSubscriptionResults(lane) for lane in LANES]
        here = [set(r[tc.LAST_STEP_VEHICLE_ID_LIST]) for r in lanes]
        phase = [conn.trafficlight.getPhase(j) for j in JUNCTIONS]
        self._before = here
        if before is None:
            return None
        values = ([len(h) for h in here], [r[tc.LAST_STEP_VEHICLE_HALTING_NUMBER] for r in lanes],
                  [r[tc.LAST_STEP_MEAN_SPEED] for r in lanes], [len(h - b) for h, b in zip(here, before)], phase)
        return tuple(np.array(v, kind) for v, (_, kind) in zip(values, READINGS))


class PredictionService:
    """Collects readings, makes an estimate every 10 seconds and checks each one 2 minutes later."""

    def __init__(self, model: Optional[PredictionModel] = None) -> None:
        self.model = model or _load_model()
        self._reader = LaneReader()
        self._rows: Deque[Row] = deque(maxlen=HISTORY)
        self._last_time: Optional[float] = None
        self._last_wall = 0.0
        self._problem: Optional[str] = None
        self._waiting: Deque[Dict[str, Any]] = deque()                          # estimates not checked yet
        self._checked: Deque[Tuple[float, float, float]] = deque(maxlen=SCORE_SECONDS // EVERY)
        self._latest: Optional[Dict[str, Any]] = None
        self._started: Optional[float] = None
        self._job: Optional[asyncio.Future] = None

    # -- called by the live loop, once a second ------------------------------------

    def tick(self, conn, sim_time: float) -> None:
        """Take this second's readings, before the lights are controlled. Never raises."""
        if self.model is None:
            return
        try:
            if self._last_time is None or sim_time != self._last_time + 1:
                self._forget()
            row = self._reader.read(conn)
            self._last_time, self._last_wall = sim_time, time.time()
            if row is not None:
                self.add(sim_time, row)
        except Exception as exc:  # noqa: BLE001 - the live loop must go on
            self._fail(exc)

    def shift(self, seconds: float) -> None:
        """After a pause: the last estimate is as old as before it."""
        if self._latest is not None:
            self._latest["made_at"] += seconds

    def not_live(self) -> None:
        """The simulator is not connected: sample data is never used for an estimate."""
        if self._problem != MOCK:
            self._forget()
            self._last_time, self._problem = None, MOCK

    def add(self, sim_time: float, row: Row) -> None:
        self._rows.append(row)
        self._problem = None
        self._check(sim_time)
        if len(self._rows) < HISTORY or (self._started is not None and sim_time < self._started + EVERY):
            return
        if self._job is not None and not self._job.done():
            return                                                       # never more than one at a time
        self._started = sim_time
        rows = list(self._rows)
        self._job = job = asyncio.get_running_loop().run_in_executor(None, self._estimate, rows)
        job.add_done_callback(lambda done: self._finish(done, sim_time, time.time()))

    def _estimate(self, rows: List[Row]) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
        """Runs in another thread and reads only its arguments and the fixed model."""
        run = {name: np.stack([r[i] for r in rows]) for i, (name, _) in enumerate(READINGS)}
        return self.model.estimate(run)

    def _finish(self, done: asyncio.Future, sim_time: float, wall: float) -> None:
        if done.cancelled() or done is not self._job:
            return                                                       # the readings were dropped in the meantime
        if done.exception() is not None:
            self._fail(done.exception())
            return
        now, recent, expected = done.result()
        if not np.isfinite(expected).all():
            self._fail(ValueError("the result is not a number"))
            return
        self._latest = {"time": sim_time, "made_at": wall, "now": now, "recent": recent, "expected": expected}
        self._waiting.append(self._latest)

    def _check(self, sim_time: float) -> None:
        """Compare the estimates of 2 minutes ago with what really happened."""
        while self._waiting and self._waiting[0]["time"] + CHECK_AFTER <= sim_time:
            old = self._waiting.popleft()
            if old["time"] + CHECK_AFTER == sim_time and len(self._rows) >= 2 * HALF:
                count = np.stack([r[0] for r in list(self._rows)[-2 * HALF:]])
                real = (count / LENGTH_KM).reshape(-1, 4, 4).max(2).mean(0)
                self._checked.append((sim_time, float(np.abs(old["expected"] - real).mean()),
                                      float(np.abs(old["now"] - real).mean())))
        while self._checked and not sim_time - SCORE_SECONDS < self._checked[0][0] <= sim_time:
            self._checked.popleft()

    def _forget(self) -> None:
        """Start collecting again. Finished checks stay true."""
        self._rows.clear()
        self._waiting.clear()
        self._reader.restart()
        self._latest = self._started = self._job = None

    def _fail(self, exc: BaseException) -> None:
        if self._problem != FAILED:
            logger.error(f"The estimate failed: {type(exc).__name__}: {exc}")
        self._forget()
        self._last_time, self._problem = None, FAILED

    # -- called by the API and the traffic assistant ----------------------------------

    @property
    def note(self) -> str:
        """The warning that goes with every estimate."""
        text = ("This is an estimate, not a fact. It works from the last 5 minutes of traffic. "
                "It cannot see sudden jams coming.")
        if self.model is not None:
            live, mixed = (self.model.tested[k]["error"] for k in ("live", "mixed"))
            text += (f" In our tests the usual error was about {live:.1f} vehicles per km with the traffic level of this site, "
                     f"and about {mixed:.1f} with mixed and heavier traffic. "
                     "The tests were made with the AI in control of the lights. With Rules the error can be larger.")
        return text

    def _state(self) -> Tuple[str, str]:
        if self.model is None:
            return "unavailable", NO_MODEL
        if self._problem is not None:
            return "unavailable", self._problem
        if self._last_time is not None and time.time() - self._last_wall > STALE_SECONDS:
            return "unavailable", STOPPED
        if self._latest is not None and self._last_time - self._latest["time"] <= MAX_AGE:
            return "ready", ""
        minutes = len(self._rows) // 60
        return "collecting", f"Collecting data. {minutes} of {HISTORY // 60} minutes are ready."

    def _word(self, recent: float, expected: float) -> str:
        """A change smaller than the usual error means nothing, so it is "about the same"."""
        if abs(expected - recent) <= self.model.tested["live"]["error"]:
            return "about the same"
        return "a little more" if expected > recent else "a little less"

    def snapshot(self) -> Dict[str, Any]:
        status, message = self._state()
        ready = status == "ready"
        checked = self._checked if status != "unavailable" else ()
        return {
            "status": status,
            "message": message,
            "note": self.note,
            "reading": READING if ready else "",
            "made_at": self._latest["made_at"] if ready else None,
            "junctions": [
                {"id": j, "now": round(float(now), 1), "expected": round(float(expected), 1),
                 "change": self._word(float(recent), float(expected))}
                for j, now, recent, expected in zip(JUNCTIONS, *(self._latest[k] for k in ("now", "recent", "expected")))
            ] if ready else [],
            "accuracy": {
                "checks": len(checked),
                "minutes": max(round((checked[-1][0] - checked[0][0] + EVERY) / 60), 1),
                "error": round(float(np.mean([c[1] for c in checked])), 1),
                "simple_error": round(float(np.mean([c[2] for c in checked])), 1),
            } if checked else None,
        }
