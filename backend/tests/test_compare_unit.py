"""Compare tab without SUMO: the winner, the checks, the job runner and the API."""

import gzip
import json
import os
import sys
import time
from pathlib import Path

import pytest

import compare_average
from app.api.routes import compare as compare_api
from app.compare.pair import CompareError, combine, verdict
from app.services import compare_service as service_module
from app.services.compare_service import KEEP_JOBS, Busy, CompareService, LowMemory

posix_only = pytest.mark.skipif(not hasattr(os, "killpg"), reason="process groups need Linux")


# ---------------------------------------------------------------------- the winner
@pytest.mark.parametrize("fixed,ddqn,winner,percent", [
    (20.0, 12.0, "ddqn", 40.0),
    (12.0, 20.0, "fixed", 40.0),        # DDQN worse is said just as clearly
    (20.0, 19.7, "tie", 1.5),           # under half a second
    (60.0, 59.0, "tie", 1.7),           # under two percent
    (0.0, 0.0, "tie", 0.0),
])
def test_verdict_names_the_true_winner(fixed, ddqn, winner, percent):
    result = verdict(fixed, ddqn)
    assert (result["winner"], result["percent"]) == (winner, percent)
    start = {"ddqn": "DDQN AI performs better", "fixed": "Fixed timing performs better", "tie": "It is a tie"}[winner]
    assert result["headline"].startswith(start)
    assert result["difference_seconds"] == pytest.approx(abs(fixed - ddqn), abs=0.01)


def test_headline_rounds_like_the_browser():
    assert "waited 12.3 seconds" in verdict(12.25, 12.2)["headline"]             # toFixed(1) gives 12.3
    assert "12.3 seconds each instead of 48.3" in verdict(48.25, 12.25)["headline"]
    assert "48.1 seconds each" in verdict(60.0, 48.15)["headline"]               # stored just under the half


def side(wait=10.0, vehicles=None, added=0):
    vehicles = {"a": ("bus", "r1", 0), "b": ("bus", "r1", 3)} if vehicles is None else vehicles
    return {
        "vehicles": vehicles, "tracks": {"a": [0, 5, "1z"]}, "signals": {"junctionA": [[0, "GGrr"]]},
        "series": {"due": [1, 2], "avg_wait": [0, wait]}, "summary": {"avg_wait": wait}, "added": added,
        "load_at_start": 195, "model": {"file": "m.pt"},
        "map": {"routes": [{"id": "r1", "segments": []}], "types": [{"id": "bus", "length": 12}], "signals": {}},
    }


def test_combine_shares_the_vehicle_list_and_keeps_each_track():
    result = combine("busy", 0, 7, 600, 300, side(20.0), side(10.0))
    assert result["vehicles"] == [[0, 0], [0, 0]]
    assert result["fixed"]["tracks"] == [[0, 5, "1z"], None]      # the second vehicle never got in
    assert result["verdict"]["winner"] == "ddqn" and result["seed"] == 7
    assert result["extra_cars"]["message"] is None


def test_no_result_when_the_traffic_was_not_the_same():
    other = side(vehicles={"a": ("bus", "r1", 0), "b": ("bus", "r1", 4)})
    with pytest.raises(CompareError, match="same traffic"):
        combine("normal", 0, 7, 600, 300, side(), other)


def test_missing_room_for_extra_cars_is_said():
    message = combine("normal", 20, 7, 600, 300, side(added=5), side(added=5))["extra_cars"]["message"]
    assert message.startswith("5 of your 20 extra cars were added") and "195 vehicles" in message


# ---------------------------------------------------------------------- the saved average
def test_saved_average_matches_its_runs():
    data = json.loads(compare_average.OUTPUT.read_text())
    assert [row["traffic"] for row in data["levels"]] == ["normal", "busy", "heavy"]
    for row in data["levels"]:
        runs = row["each_run"]
        assert [r["seed"] for r in runs] == list(range(1, 11))
        assert row["wait_fixed"] == pytest.approx(sum(r["wait_fixed"] for r in runs) / 10, abs=0.01)
        assert row["wait_ddqn"] == pytest.approx(sum(r["wait_ddqn"] for r in runs) / 10, abs=0.01)
        winners = [verdict(r["wait_fixed"], r["wait_ddqn"])["winner"] for r in runs]
        assert [row["wins_ddqn"], row["wins_fixed"], row["ties"]] == [winners.count(w) for w in ("ddqn", "fixed", "tie")]


# ---------------------------------------------------------------------- the job runner
def runner(monkeypatch, code: str, timeout_s: float = 20) -> CompareService:
    """A service whose job is a small Python program instead of a simulation."""
    service = CompareService(timeout_s)
    monkeypatch.setattr(service, "_command", lambda job, seed, output: [sys.executable, "-c", code, str(output)])
    return service


def finish(service: CompareService, job: dict) -> dict:
    service._thread.join(timeout=30)
    return service.job(job["id"])


GOOD = "import sys,gzip; print('PROGRESS 0.5', flush=True); open(sys.argv[1],'wb').write(gzip.compress(b'{}'))"


def test_a_job_finishes_and_only_the_last_few_are_kept(monkeypatch):
    service = runner(monkeypatch, GOOD)
    ids = []
    for _ in range(KEEP_JOBS + 1):
        job = service.start("normal", 0)
        ids.append(job["id"])
        done = finish(service, job)
        assert (done["status"], done["progress"], done["error"]) == ("done", 1.0, None)
    assert service.job(ids[0]) is None and service.result(ids[0]) is None
    assert gzip.decompress(service.result(ids[-1])) == b"{}"
    assert service.latest()["id"] == ids[-1] and len(service._results) == KEEP_JOBS


def test_only_one_job_at_a_time_and_close_ends_it(monkeypatch):
    service = runner(monkeypatch, "import time; time.sleep(60)")
    job = service.start("normal", 0)
    with pytest.raises(Busy) as busy:
        service.start("heavy", 0)
    assert busy.value.job["id"] == job["id"]
    begun = time.monotonic()
    service.close()
    assert time.monotonic() - begun < 5
    assert service.job(job["id"])["status"] == "failed"


def test_an_error_text_from_the_job_is_shown(monkeypatch):
    service = runner(monkeypatch, "import sys; print('ERROR Something simple.'); sys.exit(1)")
    assert finish(service, service.start("normal", 0))["error"] == "Something simple."
    service = runner(monkeypatch, "raise SystemExit('a trace with /secret/paths')")
    assert finish(service, service.start("normal", 0))["error"] == service_module.FAILED


@posix_only
def test_timeout_ends_the_job_and_the_programs_it_started(monkeypatch, tmp_path):
    pid_file = tmp_path / "child"
    code = ("import subprocess,sys,time; p=subprocess.Popen([sys.executable,'-c','import time; time.sleep(60)']);"
            f"open({str(pid_file)!r},'w').write(str(p.pid)); time.sleep(60)")
    service = runner(monkeypatch, code, timeout_s=2)
    done = finish(service, service.start("normal", 0))
    assert done["status"] == "failed" and "too long" in done["error"]
    assert not _alive(int(pid_file.read_text()))


@posix_only
def test_a_job_that_is_killed_ends_at_once_with_its_programs(monkeypatch, tmp_path):
    pid_file = tmp_path / "child"
    code = ("import os,signal,subprocess,sys; p=subprocess.Popen([sys.executable,'-c','import time; time.sleep(60)']);"
            f"open({str(pid_file)!r},'w').write(str(p.pid)); os.kill(os.getpid(), signal.SIGKILL)")
    service = runner(monkeypatch, code)
    done = finish(service, service.start("normal", 0))
    assert (done["status"], done["error"]) == ("failed", service_module.FAILED)
    assert done["seconds_taken"] < 8                 # the child would hold the output open for 60 s
    assert not _alive(int(pid_file.read_text()))


def _alive(pid: int) -> bool:
    for _ in range(20):
        try:
            state = Path(f"/proc/{pid}/stat").read_text().rsplit(")", 1)[1].split()[0]
        except OSError:
            return False
        if state == "Z":            # ended, waiting to be collected
            return False
        time.sleep(0.1)
    return True


def test_the_job_does_not_get_the_passwords(monkeypatch):
    monkeypatch.setenv("ADMIN_PASSWORD", "x")
    monkeypatch.setenv("JWT_SECRET_KEY", "x")
    code = "import os,sys; print('ERROR', [k for k in os.environ if 'PASSWORD' in k or 'SECRET' in k]); sys.exit(1)"
    service = runner(monkeypatch, code)
    assert finish(service, service.start("normal", 0))["error"] == "[]"


def test_low_memory_is_refused(monkeypatch):
    monkeypatch.setattr(service_module, "free_memory_mb", lambda: 100)
    with pytest.raises(LowMemory):
        CompareService().start("normal", 0)


# ---------------------------------------------------------------------- the API
@pytest.fixture
def api(monkeypatch):
    service = runner(monkeypatch, GOOD)
    monkeypatch.setattr(compare_api, "compare_service", service)
    return service


async def test_options_and_average(async_client, api):
    options = (await async_client.get("/api/compare/options")).json()
    assert [(x["id"], x["scale"]) for x in options["levels"]] == [("normal", 1.0), ("busy", 1.5)]
    assert options["max_vehicles"] == 200 and options["latest_job"] is None
    average = (await async_client.get("/api/compare/average")).json()
    assert [x["traffic"] for x in average["levels"]] == ["normal", "busy"]
    assert average["same_model_as_live"] is True
    assert (await async_client.post("/api/compare/jobs", json={"traffic": "heavy"})).status_code == 422


async def test_start_poll_and_fetch(async_client, api):
    started = await async_client.post("/api/compare/jobs", json={"traffic": "busy", "extra_cars": 10})
    assert started.status_code == 202
    job = finish(api, started.json())
    assert (await async_client.get(f"/api/compare/jobs/{job['id']}")).json() == job
    for encoding in ("gzip", "identity"):
        result = await async_client.get(f"/api/compare/jobs/{job['id']}/result", headers={"Accept-Encoding": encoding})
        assert result.status_code == 200 and result.json() == {}
        assert result.headers.get("content-encoding") == ("gzip" if encoding == "gzip" else None)
    assert (await async_client.get("/api/compare/options")).json()["latest_job"]["id"] == job["id"]


@pytest.mark.parametrize("body", [
    {"traffic": "huge"}, {"extra_cars": -1}, {"extra_cars": 201}, {"extra_cars": 1.5}, {"extra_cars": "many"}])
async def test_wrong_input_is_refused(async_client, api, body):
    assert (await async_client.post("/api/compare/jobs", json=body)).status_code == 422
    assert api.latest() is None


async def test_busy_unknown_and_unfinished_jobs(async_client, api, monkeypatch):
    monkeypatch.setattr(api, "_command", lambda *a: [sys.executable, "-c", "import time; time.sleep(60)"])
    job = (await async_client.post("/api/compare/jobs", json={})).json()
    second = await async_client.post("/api/compare/jobs", json={})
    assert second.status_code == 409 and second.json()["job"]["id"] == job["id"]
    assert (await async_client.get(f"/api/compare/jobs/{job['id']}/result")).status_code == 409
    assert (await async_client.get("/api/compare/jobs/nothing")).status_code == 404
    assert (await async_client.get("/api/compare/jobs/nothing/result")).status_code == 404
    api.close()
    failed = await async_client.get(f"/api/compare/jobs/{job['id']}/result")
    assert failed.status_code == 409 and failed.json()["detail"] == service_module.FAILED
