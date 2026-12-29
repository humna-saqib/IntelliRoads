"""Compare tab with real SUMO: matched traffic, honest waiting time, and an untouched live simulation."""

import json
import gzip
import xml.etree.ElementTree as ET
from concurrent.futures import ProcessPoolExecutor
from multiprocessing import get_context
from pathlib import Path

import pytest

traci = pytest.importorskip("traci")
sumolib = pytest.importorskip("sumolib")

from app.compare.pair import run_pair  # noqa: E402
from app.compare.simulation import CONFIG, DIGITS, UNITS_PER_M, run_side  # noqa: E402
from app.services.compare_service import CompareService  # noqa: E402


def own_process(function, *args):
    """``run_side`` needs a process of its own."""
    with ProcessPoolExecutor(1, mp_context=get_context("spawn")) as pool:
        return pool.submit(function, *args).result()


@pytest.fixture(scope="module")
def pair():
    return run_pair("normal", 40, 3, measured_s=120, warmup_s=60)


def frames(track):
    """Metres along the route for each second, as the website decodes it."""
    first, at, moves = track
    out = {first: at / UNITS_PER_M}
    for i, move in enumerate(moves, 1):
        at += DIGITS.index(move)
        out[first + i] = at / UNITS_PER_M
    return out


def test_both_sides_start_from_the_same_picture(pair):
    def start(side):
        return [t[1] if t and t[0] == 0 else None for t in pair[side]["tracks"]]

    assert start("fixed") == start("ddqn") and any(p is not None for p in start("fixed"))
    assert {j: s[0] for j, s in pair["fixed"]["signals"].items()} == {j: s[0] for j, s in pair["ddqn"]["signals"].items()}
    assert pair["fixed"]["signals"] != pair["ddqn"]["signals"]       # then only the lights differ
    assert pair["extra_cars"] == {**pair["extra_cars"], "requested": 40, "added": 40, "message": None}


def test_recording_is_complete(pair):
    assert set(pair["map"]["signals"]) == {"junctionA", "junctionB", "junctionC", "junctionD"}
    assert len(pair["vehicles_so_far"]) == 121 and pair["vehicles_so_far"][-1] == len(pair["vehicles"])
    for side in ("fixed", "ddqn"):
        data = pair[side]
        seen = [frames(t) for t in data["tracks"] if t]
        for name, values in data["series"].items():
            assert len(values) == 121, name
        for second in (0, 50, 120):
            assert sum(second in f for f in seen) == data["series"]["on_road"][second]
        assert all(0 <= p <= 1000 for f in seen for p in f.values())
        summary = data["summary"]
        assert summary["finished"] + summary["not_finished"] == pair["vehicle_count"]


@pytest.mark.parametrize("side", ["fixed", "ddqn"])
def test_waiting_matches_sumos_own_trip_report(side, tmp_path):
    """Heavy traffic: standing still plus waiting to enter, with unfinished trips, as SUMO itself reports it."""
    report = tmp_path / "trips.xml"
    options = ("--tripinfo-output", str(report), "--tripinfo-output.write-unfinished", "true",
               "--tripinfo-output.write-undeparted", "true")
    run = own_process(run_side, side, 2.0, 0, 7, 400, 1, None, options)
    trips = ET.parse(report).getroot().findall("tripinfo")
    expected = sum(max(float(t.get("waitingTime")), 0) + float(t.get("departDelay")) for t in trips)
    assert len(trips) == len(run["vehicles"]) and expected > 1000
    assert run["wait_total"] == pytest.approx(expected, rel=0.03)


def _live_run(at_step=None):
    """60 seconds of the default TraCI connection, as the live site uses it."""
    traci.start([sumolib.checkBinary("sumo"), "-c", str(CONFIG), "--no-step-log", "true", "--no-warnings", "true"])
    try:
        seen = []
        for step in range(60):
            if step == 20 and at_step:
                at_step()
            traci.simulationStep()
            seen.append((traci.simulation.getTime(), [
                (v, traci.vehicle.getPosition(v), traci.vehicle.getSpeed(v)) for v in traci.vehicle.getIDList()]))
        return seen
    finally:
        traci.close()


def test_a_comparison_does_not_touch_the_live_simulation(monkeypatch):
    service = CompareService()
    job = {}

    def compare():
        job.update(service.start("normal", 0))
        while service.job(job["id"])["progress"] < 0.2:         # both SUMO programs are running now
            assert service.job(job["id"])["status"] == "running"
            service._thread.join(timeout=0.1)

    try:
        assert _live_run(compare) == _live_run()
        service._thread.join(timeout=100)
        done = service.job(job["id"])
        assert done["status"] == "done", done
        result = json.loads(gzip.decompress(service.result(job["id"])))
        assert result["id"] == job["id"] and result["seconds"] == 600
    finally:
        service.close()


@pytest.mark.skipif(not Path("/proc").is_dir(), reason="reads /proc")
def test_stopping_a_job_ends_its_sumo_programs():
    service = CompareService()
    job = service.start("heavy", 0)
    while service.job(job["id"])["progress"] < 0.05:
        assert service.job(job["id"])["status"] == "running"
        service._thread.join(timeout=0.1)
    group = service._process.pid
    assert _group(group).count("sumo") == 2
    service.close()
    assert _group(group) == []


def _group(pgid: int) -> list:
    """Names of the programs in a process group that have not ended."""
    names = []
    for stat in Path("/proc").glob("[0-9]*/stat"):
        try:
            name, rest = stat.read_text().split("(", 1)[1].rsplit(")", 1)
        except OSError:
            continue
        state, _, group = rest.split()[:3]
        if int(group) == pgid and state != "Z":
            names.append(name)
    return names
