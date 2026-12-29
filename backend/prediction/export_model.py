"""Make the file the live site loads from the model of the study.

The study file also holds numpy objects and models used only for comparison, so it cannot be loaded "weights only".
This keeps the chosen model unchanged, as plain tensors, together with its tested errors.

  python -m prediction.export_model --study DIR --to data/models/prediction_2min.pt     (prints the new checksum)
"""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path

import torch


def export(study: Path, target: Path) -> str:
    raw = (study / "model.pt").read_bytes()
    sha = hashlib.sha256(raw).hexdigest()
    if json.loads((study / "frozen.json").read_text())["sha256"]["model.pt"] != sha:
        raise SystemExit("This is not the model that was tested.")
    fitted = torch.load(study / "model.pt", weights_only=False)           # our own file, checked above
    results = json.loads((study / "test.json").read_text())
    error = lambda split, name: float(results[split]["results"]["all"][name]["2"]["error"])
    torch.save({
        "study_sha256": sha,
        "tested": {split: {"error": error(key, "full"), "simple_error": error(key, "stays as now")}
                   for split, key in (("live", "live"), ("mixed", "test2"))},
        "members": [{**{k: m[k] for k in ("state", "mu", "sd", "cols", "hidden")}, "base": torch.as_tensor(m["base"])}
                    for m in fitted["models"]["full"]],
    }, target)
    return hashlib.sha256(target.read_bytes()).hexdigest()


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--study", type=Path, required=True)
    p.add_argument("--to", type=Path, required=True)
    a = p.parse_args()
    print(export(a.study, a.to))
