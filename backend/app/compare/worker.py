"""
The process that runs one comparison for the website.

    python -m app.compare.worker <job id> <normal|busy|heavy> <extra cars> <seed> <output file>

It gives way to the live site: lowest CPU priority, and first to be ended if memory runs out.
Progress and errors go to stdout as ``PROGRESS 0.42`` and ``ERROR text``. The result is written
as gzip JSON. When the server that started it is gone (stdin closes), it ends itself and SUMO.
"""

from __future__ import annotations

import gzip
import json
import os
import signal
import sys
import threading
import time
from pathlib import Path


def give_way() -> None:
    if hasattr(os, "nice"):
        os.nice(19)
    if hasattr(os, "SCHED_IDLE"):
        try:
            os.sched_setscheduler(0, os.SCHED_IDLE, os.sched_param(0))
        except OSError:
            pass
    try:
        Path("/proc/self/oom_score_adj").write_text("1000")
    except OSError:
        pass


def end_with_server() -> None:
    sys.stdin.read()
    if hasattr(os, "killpg") and os.getpgrp() == os.getpid():
        os.killpg(0, signal.SIGKILL)
    os._exit(1)


def say(text: str) -> None:
    print(text, flush=True)


def main() -> int:
    job_id, level, extra, seed, output = sys.argv[1:6]
    give_way()
    threading.Thread(target=end_with_server, daemon=True).start()

    from app.compare.pair import CompareError, run_pair

    try:
        result = run_pair(level, int(extra), int(seed), on_progress=lambda p: say(f"PROGRESS {p:.3f}"))
    except CompareError as exc:
        say(f"ERROR {exc}")
        return 1
    result = {"id": job_id, "finished_at": round(time.time()), **result}
    Path(output).write_bytes(gzip.compress(json.dumps(result, separators=(",", ":")).encode(), 6))
    return 0


if __name__ == "__main__":
    sys.exit(main())
