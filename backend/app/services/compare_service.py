"""
Runs Compare tab jobs in a separate process, one at a time.

Nothing here touches the live simulation: the job has its own Python processes, its own SUMO
programs and its own TraCI connections (see ``app.compare``). A small thread follows the job, so
the event loop never waits for it.
"""

from __future__ import annotations

import os
import random
import secrets
import shutil
import signal
import subprocess
import sys
import tempfile
import threading
import time
from collections import OrderedDict
from pathlib import Path
from typing import Any, Dict, List, Optional

from app.utils.logger import get_logger

logger = get_logger(__name__)

BACKEND = Path(__file__).resolve().parents[2]
TIMEOUT_S = 300
KEEP_JOBS = 3
MIN_FREE_MB = 700             # both sides together use about 550 MB
SECRET_WORDS = ("PASSWORD", "SECRET", "TOKEN", "KEY")
FAILED = "The comparison did not finish because of a server error. Please try again."


class Busy(RuntimeError):
    """A comparison is already running."""

    def __init__(self, job: Dict[str, Any]) -> None:
        super().__init__("A comparison is already running. Please wait until it is finished.")
        self.job = job


class LowMemory(RuntimeError):
    """Starting now could harm the live site."""


def free_memory_mb() -> Optional[int]:
    try:
        for line in Path("/proc/meminfo").read_text().splitlines():
            if line.startswith("MemAvailable:"):
                return int(line.split()[1]) // 1024
    except OSError:
        pass
    return None                # not Linux: no check


class CompareService:
    def __init__(self, timeout_s: float = TIMEOUT_S) -> None:
        self.timeout_s = timeout_s
        self._lock = threading.Lock()
        self._jobs: "OrderedDict[str, Dict[str, Any]]" = OrderedDict()
        self._results: Dict[str, bytes] = {}
        self._process: Optional[subprocess.Popen] = None  # type: ignore[type-arg]
        self._thread: Optional[threading.Thread] = None
        self._closed = False

    # ------------------------------------------------------------------ used by the API
    def start(self, traffic: str, extra_cars: int) -> Dict[str, Any]:
        with self._lock:
            running = next((j for j in self._jobs.values() if j["status"] == "running"), None)
            if running is not None:
                raise Busy(dict(running))
            free = free_memory_mb()
            if free is not None and free < MIN_FREE_MB:
                raise LowMemory("The server is low on memory right now. Please try again later.")
            job = {
                "id": secrets.token_hex(6), "status": "running", "progress": 0.0, "traffic": traffic,
                "extra_cars": extra_cars, "started_at": round(time.time(), 1), "seconds_taken": None, "error": None,
            }
            self._jobs[job["id"]] = job
            while len(self._jobs) > KEEP_JOBS:
                old, _ = self._jobs.popitem(last=False)
                self._results.pop(old, None)
            # A new seed each time, away from the seeds 1 to 10 of the saved average.
            seed = random.randint(1000, 999_999)
            self._thread = threading.Thread(target=self._follow, args=(job, seed), daemon=True)
            self._thread.start()
            return dict(job)

    def job(self, job_id: str) -> Optional[Dict[str, Any]]:
        job = self._jobs.get(job_id)
        return dict(job) if job else None

    def latest(self) -> Optional[Dict[str, Any]]:
        with self._lock:
            return dict(next(reversed(self._jobs.values()))) if self._jobs else None

    def result(self, job_id: str) -> Optional[bytes]:
        """The result as gzip JSON."""
        return self._results.get(job_id)

    def close(self) -> None:
        """End a running job. Called when the server stops."""
        self._closed = True
        self._kill()
        if self._thread is not None:
            self._thread.join(timeout=10)

    # ------------------------------------------------------------------ the job
    def _command(self, job: Dict[str, Any], seed: int, output: Path) -> List[str]:
        return [sys.executable, "-m", "app.compare.worker", job["id"], job["traffic"],
                str(job["extra_cars"]), str(seed), str(output)]

    def _follow(self, job: Dict[str, Any], seed: int) -> None:
        begun = time.monotonic()
        folder = tempfile.mkdtemp(prefix="compare-")
        timer = None
        timed_out = threading.Event()
        error: Optional[str] = FAILED
        result = b""
        try:
            env = {k: v for k, v in os.environ.items() if not any(w in k.upper() for w in SECRET_WORDS)}
            env.update(PYTHONPATH=str(BACKEND), OMP_NUM_THREADS="1", PYTHONDONTWRITEBYTECODE="1")
            output = Path(folder) / "result.json.gz"
            with open(Path(folder) / "errors.txt", "wb") as errors:
                # The working folder is temporary, so the job's log files stay apart from the live ones.
                process = self._process = subprocess.Popen(
                    self._command(job, seed, output), cwd=folder, env=env, stdin=subprocess.PIPE,
                    stdout=subprocess.PIPE, stderr=errors, text=True, start_new_session=True)

            def stop() -> None:
                timed_out.set()
                self._kill(process)

            # The programs it started also hold its output open. So when it ends early, end them too,
            # or the loop below would wait for them until the time limit.
            threading.Thread(target=lambda: (process.wait(), self._kill(process)), daemon=True).start()
            timer = threading.Timer(self.timeout_s, stop)
            timer.daemon = True
            timer.start()
            if self._closed:
                self._kill(process)
            for line in process.stdout:  # type: ignore[union-attr]
                if line.startswith("PROGRESS "):
                    job["progress"] = min(float(line.split()[1]), 0.99)
                elif line.startswith("ERROR "):
                    error = line[6:].strip()
            if process.wait() == 0:
                result, error = output.read_bytes(), None
            else:
                tail = (Path(folder) / "errors.txt").read_text(errors="replace")[-1500:]
                logger.error(f"Comparison {job['id']} failed: {tail}")
        except Exception as exc:  # noqa: BLE001 - the job must always end with a clear status
            logger.error(f"Comparison {job['id']} failed: {exc!r}")
        finally:
            if timer is not None:
                timer.cancel()
            self._kill()                       # also ends a SUMO that is still running
            shutil.rmtree(folder, ignore_errors=True)
        if timed_out.is_set() and not result:
            error = "The comparison took too long and was stopped. Please try again later."
        with self._lock:
            self._process = None
            job["seconds_taken"] = round(time.monotonic() - begun, 1)
            if result:
                self._results[job["id"]] = result
                job.update(status="done", progress=1.0)
            else:
                job.update(status="failed", error=error)

    def _kill(self, process: Optional[subprocess.Popen] = None) -> None:  # type: ignore[type-arg]
        """End the job's process and everything it started, SUMO included."""
        process = process or self._process
        if process is None:
            return
        try:
            if hasattr(os, "killpg"):
                os.killpg(process.pid, signal.SIGKILL)   # it leads its own process group
            else:
                process.kill()
        except (ProcessLookupError, PermissionError):
            pass                                          # everything has ended already
        if process.stdin is not None:
            try:
                process.stdin.close()
            except OSError:
                pass


compare_service = CompareService()
