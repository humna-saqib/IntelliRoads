"""
Average of 10 matched runs for each traffic level, for the Compare tab.

    python compare_average.py [--workers 2]

Uses the same code, traffic and measurement as the Compare tab, without extra cars, on seeds
1 to 10. Writes data/compare_average.json. Run it again after another model is approved.
"""

from __future__ import annotations

import argparse
import json
import statistics as st
import time
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from app.compare.pair import LEVELS, check_same_traffic, verdict
from app.compare.simulation import MEASURED_S, SIDES, WARMUP_S, run_side

SEEDS = range(1, 11)
OUTPUT = Path(__file__).resolve().parent / "data" / "compare_average.json"


def level_summary(level: str, pairs: list) -> dict:
    """``pairs``: (seed, fixed run, ddqn run). A positive difference means DDQN waited less."""
    fixed = [f["summary"]["avg_wait"] for _, f, _ in pairs]
    ddqn = [d["summary"]["avg_wait"] for _, _, d in pairs]
    saved = [f - d for f, d in zip(fixed, ddqn)]
    winners = [verdict(f, d)["winner"] for f, d in zip(fixed, ddqn)]
    average = verdict(round(st.mean(fixed), 2), round(st.mean(ddqn), 2))
    return {
        "traffic": level, "label": LEVELS[level]["label"], "scale": LEVELS[level]["scale"], "runs": len(pairs),
        "wait_fixed": average["avg_wait_fixed"], "wait_ddqn": average["avg_wait_ddqn"],
        "winner": average["winner"], "percent": average["percent"],
        "seconds_saved": round(st.mean(saved), 2), "seconds_saved_spread": round(st.stdev(saved), 2),
        "seconds_saved_min": round(min(saved), 2), "seconds_saved_max": round(max(saved), 2),
        "wins_ddqn": winners.count("ddqn"), "wins_fixed": winners.count("fixed"), "ties": winners.count("tie"),
        "not_finished_fixed": round(st.mean(f["summary"]["not_finished"] for _, f, _ in pairs), 1),
        "not_finished_ddqn": round(st.mean(d["summary"]["not_finished"] for _, _, d in pairs), 1),
        "vehicles": round(st.mean(len(f["vehicles"]) for _, f, _ in pairs)),
        "vehicles_at_start": round(st.mean(f["load_at_start"] for _, f, _ in pairs)),
        "each_run": [{"seed": s, "wait_fixed": f["summary"]["avg_wait"], "wait_ddqn": d["summary"]["avg_wait"]}
                     for s, f, d in pairs],
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--workers", type=int, default=2)
    workers = parser.parse_args().workers
    levels = []
    with ProcessPoolExecutor(workers, max_tasks_per_child=1) as pool:
        jobs = {(level, seed, side): pool.submit(run_side, side, LEVELS[level]["scale"], 0, seed)
                for level in LEVELS for seed in SEEDS for side in SIDES}
        for level in LEVELS:
            pairs = [(seed, *(jobs[level, seed, side].result() for side in SIDES)) for seed in SEEDS]
            for _, fixed, ddqn in pairs:
                check_same_traffic(fixed, ddqn)
            levels.append(level_summary(level, pairs))
            model = pairs[0][2]["model"]
            print({k: v for k, v in levels[-1].items() if k != "each_run"}, flush=True)
    data = {"made_on": time.strftime("%Y-%m-%d"), "seconds": MEASURED_S, "warmup_seconds": WARMUP_S,
            "seeds": list(SEEDS), "model": model, "levels": levels}
    OUTPUT.write_text(json.dumps(data, indent=1) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
