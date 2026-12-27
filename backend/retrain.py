"""
Offline retraining of the DDQN model. Run from the backend folder.

    python retrain.py train --run-id r1          # learn in the simulator
    python retrain.py test --run-id r1           # compare with the live model
    python retrain.py approve --run-id r1 --by "Your Name"
    python retrain.py undo                       # go back to the model before

The app picks up an approved model the next time it starts.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from app.controllers import model_registry as registry  # noqa: E402
from app.controllers.fyp_dqn_controller import DEFAULT_MODEL_PATH, DEFAULT_MODEL_SHA256  # noqa: E402
from app.training import retrain as R  # noqa: E402
from app.training.runs import write_json_atomic  # noqa: E402

RUNS = Path(__file__).resolve().parent / "training_runs" / "retrain"


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("step", choices=["train", "test", "approve", "undo"])
    p.add_argument("--run-id")
    p.add_argument("--episodes", type=int, default=120)
    p.add_argument("--test-runs", type=int, default=10)
    p.add_argument("--seed", type=int, default=0, help="change it to get a different training run")
    p.add_argument("--by", default="", help="name of the person who approves")
    a = p.parse_args()
    try:
        if a.step == "undo":
            print(f"Live model is now: {registry.undo() or 'the original model'}. Restart the app.")
            return 0
        if not a.run_id:
            p.error("--run-id is required")
        live, _ = registry.active_model(DEFAULT_MODEL_PATH, DEFAULT_MODEL_SHA256)
        run = RUNS / a.run_id
        if a.step == "train":
            best = R.train(live, a.run_id, RUNS, episodes=a.episodes, seed=a.seed)
            print(f"Best copy: {best}\nNext: python retrain.py test --run-id {a.run_id}")
            return 0
        candidate = run / json.loads((run / "best.json").read_text())["file"]
        if a.step == "test":
            if (run / "gate.json").exists():     # one test per copy: no retrying until it passes
                print("Stopped: this copy was already tested. Train a new one with a new --run-id and --seed.")
                return 2
            gate = R.test(candidate, live, n_seeds=a.test_runs)
            write_json_atomic(run / "gate.json", gate)
            if gate["passed"]:
                print(f"PASSED. To use it: python retrain.py approve --run-id {a.run_id} --by \"Your Name\"")
                return 0
            print("NOT PASSED, the live model stays:\n  " + "\n  ".join(gate["reasons"]))
            return 1
        gate = json.loads((run / "gate.json").read_text())
        target = registry.approve(candidate, gate, a.by, DEFAULT_MODEL_SHA256)
        print(f"Approved. Live model is now {target.name}. Restart the app.")
        return 0
    except (registry.RegistryError, FileNotFoundError) as exc:
        print(f"Stopped: {exc}")
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
