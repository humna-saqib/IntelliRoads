"""Both sides of a comparison together: run them, check the traffic was the same, name the winner."""

from __future__ import annotations

from concurrent.futures import ProcessPoolExecutor
from concurrent.futures.process import BrokenProcessPool
from decimal import ROUND_HALF_UP, Decimal
import multiprocessing
from typing import Any, Callable, Dict, Optional

from app.compare.simulation import MEASURED_S, SIDES, WARMUP_S, run_side

LEVELS = {
    "normal": {"label": "Normal", "scale": 1.0},
    "busy": {"label": "Busy", "scale": 1.5},
    "heavy": {"label": "Heavy", "scale": 2.0},
}
# A difference below either limit is too small to name a winner.
TIE_SECONDS = 0.5
TIE_PERCENT = 2.0
NOTE = "This is a real run made just now. One run can be lucky, so also look at the average of 10 runs."


class CompareError(RuntimeError):
    """The comparison has no usable result. The text is shown to the user."""


_progress: Any = None


def _init(progress: Any) -> None:
    global _progress
    _progress = progress


def _side(index: int, scale: float, extra: int, seed: int, measured_s: int, warmup_s: int) -> Dict[str, Any]:
    def on_step(step: int) -> None:
        _progress[index] = step

    return run_side(SIDES[index], scale, extra, seed, measured_s, warmup_s, on_step)


def run_pair(level: str, extra: int, seed: int, measured_s: int = MEASURED_S, warmup_s: int = WARMUP_S,
             on_progress: Optional[Callable[[float], None]] = None) -> Dict[str, Any]:
    """Run both sides at the same time, each in its own process, and return the full result."""
    scale = LEVELS[level]["scale"]
    ctx = multiprocessing.get_context("spawn")
    progress = ctx.Array("i", len(SIDES))
    try:
        with ProcessPoolExecutor(len(SIDES), mp_context=ctx, initializer=_init, initargs=(progress,)) as pool:
            jobs = [pool.submit(_side, i, scale, extra, seed, measured_s, warmup_s) for i in range(len(SIDES))]
            while not all(j.done() for j in jobs):
                if any(j.done() and j.exception() for j in jobs):
                    break
                if on_progress is not None:
                    on_progress(sum(progress) / (len(SIDES) * (warmup_s + measured_s)))
                try:
                    next(j for j in jobs if not j.done()).result(timeout=0.5)
                except TimeoutError:
                    pass
            fixed, ddqn = (j.result() for j in jobs)
    except BrokenProcessPool as exc:
        raise CompareError("The comparison was stopped. The server may be low on memory.") from exc
    return combine(level, extra, seed, measured_s, warmup_s, fixed, ddqn)


def check_same_traffic(fixed: Dict[str, Any], ddqn: Dict[str, Any]) -> None:
    """Same vehicles, types, routes and times on both sides, or no result at all."""
    if fixed["vehicles"] != ddqn["vehicles"] or fixed["added"] != ddqn["added"]:
        raise CompareError("The two sides did not get the same traffic, so there is no result. Please start again.")


def combine(level: str, extra: int, seed: int, measured_s: int, warmup_s: int,
            fixed: Dict[str, Any], ddqn: Dict[str, Any]) -> Dict[str, Any]:
    check_same_traffic(fixed, ddqn)
    order = list(fixed["vehicles"])
    routes = [r["id"] for r in fixed["map"]["routes"]]
    types = [t["id"] for t in fixed["map"]["types"]]

    def side(data: Dict[str, Any]) -> Dict[str, Any]:
        return {
            "summary": data["summary"],
            "series": {k: v for k, v in data["series"].items() if k != "due"},
            "signals": data["signals"],
            "tracks": [data["tracks"].get(v) for v in order],
        }

    return {
        "traffic": level,
        "label": LEVELS[level]["label"],
        "scale": LEVELS[level]["scale"],
        "seed": seed,
        "seconds": measured_s,
        "warmup_seconds": warmup_s,
        "vehicle_count": len(order),
        "extra_cars": _extra(extra, fixed["added"], fixed["load_at_start"]),
        "model": ddqn["model"],
        "verdict": verdict(fixed["summary"]["avg_wait"], ddqn["summary"]["avg_wait"]),
        "note": NOTE,
        "map": fixed["map"],
        "vehicles": [[types.index(fixed["vehicles"][v][0]), routes.index(fixed["vehicles"][v][1])] for v in order],
        "vehicles_so_far": fixed["series"]["due"],
        "fixed": side(fixed),
        "ddqn": side(ddqn),
    }


def _extra(requested: int, added: int, load: int) -> Dict[str, Any]:
    message = None
    if added < requested:
        message = (f"{added} of your {requested} extra cars were added. "
                   f"There were already {load} vehicles and the limit is 200.")
    return {"requested": requested, "added": added, "vehicles_before": load, "message": message}


def _one_decimal(value: float) -> str:
    """Rounded as toFixed(1) does in the browser, so the headline and the table show the same number."""
    return str(Decimal(value).quantize(Decimal("0.1"), ROUND_HALF_UP))


def verdict(fixed: float, ddqn: float) -> Dict[str, Any]:
    """Who waited less, and by how much. The percentage is measured against the slower side."""
    difference = round(abs(fixed - ddqn), 2)
    slower = max(fixed, ddqn)
    percent = round(100 * difference / slower, 1) if slower else 0.0
    if difference < TIE_SECONDS or percent < TIE_PERCENT:
        winner = "tie"
        headline = (f"It is a tie in this run. Vehicles waited {_one_decimal(fixed)} seconds with fixed timing "
                    f"and {_one_decimal(ddqn)} seconds with DDQN AI.")
    else:
        winner = "ddqn" if ddqn < fixed else "fixed"
        name = {"ddqn": "DDQN AI", "fixed": "Fixed timing"}[winner]
        headline = (f"{name} performs better in this run. Vehicles waited {percent:.0f}% less: "
                    f"{_one_decimal(min(fixed, ddqn))} seconds each instead of {_one_decimal(slower)}.")
    return {"winner": winner, "avg_wait_fixed": fixed, "avg_wait_ddqn": ddqn, "difference_seconds": difference,
            "percent": percent, "headline": headline}
