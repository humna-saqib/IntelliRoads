"""
IntelliRoads – which DDQN model drives the live signals.

Without ``active_model.json`` the evaluated model is used. ``approve`` points the
file at a retrained model and remembers the previous one, ``undo`` goes back.
"""

from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
from typing import Any, Dict, Optional, Tuple

MODELS_DIR = Path(__file__).resolve().parents[2] / "data" / "models"
MANIFEST_NAME = "active_model.json"
MIN_TEST_RUNS = 10


class RegistryError(RuntimeError):
    """The manifest or a requested promotion is not usable."""


def _sha(path: Path) -> str:
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def read_manifest(models_dir: Path = MODELS_DIR) -> Optional[Dict[str, Any]]:
    path = Path(models_dir) / MANIFEST_NAME
    if not path.exists():
        return None
    try:
        data = json.loads(path.read_text())
        assert isinstance(data["file"], str) and isinstance(data["sha256"], str)
        assert isinstance(data.get("history", []), list)
    except Exception as exc:
        raise RegistryError(f"{MANIFEST_NAME} is damaged: {exc!r}") from exc
    return data


def active_model(default_path: Path, default_sha: str, models_dir: Path = MODELS_DIR) -> Tuple[Path, str]:
    """Path and expected SHA-256 of the model to load."""
    data = read_manifest(models_dir)
    if data is None:
        return Path(default_path), default_sha
    return Path(models_dir) / Path(data["file"]).name, data["sha256"]


def _write(data: Optional[Dict[str, Any]], models_dir: Path) -> None:
    path = Path(models_dir) / MANIFEST_NAME
    if data is None:
        path.unlink(missing_ok=True)
        return
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, indent=2))
    os.replace(tmp, path)


def approve(candidate: Path, gate: Dict[str, Any], approved_by: str, default_sha: str,
            models_dir: Path = MODELS_DIR) -> Path:
    """Make *candidate* the live model. Needs a passed test of exactly this file."""
    candidate, models_dir = Path(candidate), Path(models_dir)
    if not approved_by.strip():
        raise RegistryError("a person's name is needed to approve a model")
    sha = _sha(candidate)
    if gate.get("test_runs", 0) < MIN_TEST_RUNS:
        raise RegistryError(f"the test needs at least {MIN_TEST_RUNS} runs per traffic level")
    if not gate.get("passed") or gate.get("candidate_sha256") != sha:
        raise RegistryError("this model has not passed the test; run 'retrain.py test' first")
    current = read_manifest(models_dir)
    live_sha = current["sha256"] if current else default_sha
    if gate.get("current_sha256") != live_sha:
        raise RegistryError("the test compared against a model that is no longer live; test again")
    target = models_dir / f"ddqn_{sha[:12]}.pt"
    target.write_bytes(candidate.read_bytes())
    history = (current or {}).get("history", [])
    history.append({k: current[k] for k in ("file", "sha256")} if current else None)
    _write({"file": target.name, "sha256": sha, "approved_by": approved_by.strip(), "history": history}, models_dir)
    return target


def undo(models_dir: Path = MODELS_DIR) -> Optional[str]:
    """Go back one model. Returns the file now live, or None for the original model.

    A damaged manifest is set aside, which makes the original model live again.
    """
    try:
        current = read_manifest(models_dir)
    except RegistryError:
        path = Path(models_dir) / MANIFEST_NAME
        os.replace(path, path.with_suffix(".damaged"))
        return None
    if current is None:
        raise RegistryError("nothing to undo: the original model is live")
    history = current.get("history", [])
    previous = history.pop() if history else None
    _write({**previous, "history": history} if previous else None, models_dir)
    return previous["file"] if previous else None
