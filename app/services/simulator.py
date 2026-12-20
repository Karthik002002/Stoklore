"""Starts and steers the simulator's one live run (simulator/live.py), a process of its own.

Everything is in files under local_data/simulator/, so a run carries on when the API restarts: live/ has
the settings, control and state of the latest run, and the folder itself every finished run."""
import fcntl
import json
import os
import re
import subprocess
import sys

from app.core import playground as pg
from simulator.feeds.simulated import load
from simulator.live import LIVE, write
from simulator.runner import OUT

TROUBLE = {"none": (0, 0), "some": (5, 0), "lots": (10, 2)}  # % orders rejected, % calls unanswered
ID = re.compile(r"^sim-[\w-]+$")
_rows = {}  # file -> (mtime, row)


def _lock():
    """The run's lock, or None while one is running. The run's process inherits it and so holds it for
    exactly as long as it lives, however it ends."""
    LIVE.mkdir(parents=True, exist_ok=True)
    f = open(LIVE / "lock", "w")
    try:
        fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
        return f
    except BlockingIOError:
        f.close()
        return None


def setup():
    return {"strategies": pg.scripts(), "stocks": load("stocks.json"), "chances": {n: m["chance"] for n, m in load("moods.json").items()}, "days": list(load("days.json"))}


def start(req):
    missing = [n for n in req["strategies"] if n not in pg.scripts()]
    if missing or len(set(req["strategies"])) < len(req["strategies"]):
        raise ValueError(f"No strategy '{missing[0]}'" if missing else "Pick each strategy once")
    moods = load("moods.json")
    if req["mood"] and req["mood"] not in moods and req["mood"] not in load("days.json"):
        raise ValueError(f"No mood '{req['mood']}'")
    if chances := req["tune"]["chances"]:
        if unknown := set(chances) - set(moods):
            raise ValueError(f"No mood '{min(unknown)}'")
        if not any({**{n: m["chance"] for n, m in moods.items()}, **chances}.values()):
            raise ValueError("Give at least one mood a chance")
    if req["source"] == "past":
        if not req["start"] or not req["end"] or req["start"] > req["end"]:
            raise ValueError("Pick the first and last day to replay")
        if (req["end"] - req["start"]).days > 90:
            raise ValueError("At most 90 days at a time")
    lock = _lock()
    if not lock:
        raise BlockingIOError("A run is going already: stop it first")
    with lock:
        reject, errors = TROUBLE[req["trouble"]]
        settings = {**req, "start": req["start"] and str(req["start"]), "end": req["end"] and str(req["end"]), "reject": reject, "errors": errors}
        write(LIVE / "settings.json", settings)
        write(LIVE / "control.json", {"speed": req["speed"], "paused": False, "stop": False})
        write(LIVE / "state.json", {"status": "starting", "settings": settings, "stocks": [], "strategies": [], "runs": {}, "error": None})
        with open(LIVE / "log.txt", "w") as log:
            subprocess.Popen([sys.executable, "-m", "simulator.live"], cwd=pg.REPO, stdin=subprocess.DEVNULL, stdout=log, stderr=log,
                             start_new_session=True, pass_fds=(lock.fileno(),), env={**os.environ, "PYTHONPATH": str(pg.REPO)})


def control(speed=None, paused=None, stop=False):
    free = _lock()
    if free:
        free.close()
        raise ValueError("Nothing is running")
    c = json.loads((LIVE / "control.json").read_text())
    write(LIVE / "control.json", {"speed": c["speed"] if speed is None else speed, "paused": c["paused"] if paused is None else paused, "stop": c["stop"] or stop})


def state():
    """The latest run as the page shows it, or None before the first."""
    path = LIVE / "state.json"
    if not path.exists():
        return None
    free = _lock()  # asked before reading: a run that ends in between has already written its last state
    if free:
        free.close()
    s = json.loads(path.read_text())
    if free and s["status"] in ("starting", "running"):
        s.update(status="failed", error="The simulator stopped unexpectedly - see local_data/simulator/live/log.txt")
    return s


def runs():
    out = []
    for p in OUT.glob("sim-*.json"):
        m = p.stat().st_mtime
        if _rows.get(p, (0,))[0] != m:
            d = json.loads(p.read_text())
            _rows[p] = (m, {**{k: d[k] for k in ("id", "created", "strategy")}, "summary": d["summary"], "error": bool(d.get("error")), "settings": d.get("simulator") or {}})
        out.append(_rows[p][1])
    return sorted(out, key=lambda r: r["created"], reverse=True)


def run(run_id):
    path = OUT / f"{run_id}.json"
    if not ID.match(run_id) or not path.exists():
        raise FileNotFoundError(f"No run '{run_id}'")
    return json.loads(path.read_text())
