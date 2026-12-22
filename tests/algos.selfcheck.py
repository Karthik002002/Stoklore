"""The Algos page's backend (app/services/algos.py) with a pretend engine, in a scratch folder.
Run: .venv/bin/python tests/algos.selfcheck.py - no network, no database, no broker."""
import base64
import json
import os
import sys
import tempfile
import threading
import time
from datetime import datetime, timedelta
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO))
from fastapi import HTTPException  # noqa: E402
from pydantic import ValidationError  # noqa: E402

from app.core import db, dhan_orders, minute_data  # noqa: E402
from app.routers import algos as api  # noqa: E402
from app.routers import engine  # noqa: E402
from app.schemas import AlgoStartRequest  # noqa: E402
from app.services import algos, workflow_triggers  # noqa: E402

root = Path(tempfile.mkdtemp())
(root / "build").mkdir()


def script(name, text):
    (root / "build" / name).write_text(f"#!{sys.executable}\n{text}")
    (root / "build" / name).chmod(0o755)


script("backtest", """print('[{"name":"toy","params":{"qty":1}},{"name":"toy2","params":{}}]')""")
script("live", """
import json, os, signal, sys, time
s = {"done": False, "why": "", "pnl": 0, "argv": sys.argv[1:], "env": dict(os.environ)}
def write(**k):
    s.update(k); open(os.environ["STATUS_FILE"] + ".t", "w").write(json.dumps(s)); os.replace(os.environ["STATUS_FILE"] + ".t", os.environ["STATUS_FILE"])
def end(*_):
    write(why="stop signal"); time.sleep(.4); write(done=True)
    open(os.environ["STATE_FILE"], "w").write(f"{(int(time.time()) + 19800) // 86400} 0 0 1\\n"); sys.exit()
signal.signal(signal.SIGTERM, end)
print("hello", flush=True); write()
while True: time.sleep(.02)
""")


def jwt(**hours):
    exp = int((datetime.now(algos.IST) + timedelta(**hours)).timestamp())
    return "h." + base64.urlsafe_b64encode(json.dumps({"exp": exp}).encode()).decode().rstrip("=") + ".s"


creds = {"client_id": "100", "access_token": jwt(hours=20)}
clock = {"t": time.gmtime() and datetime.now(algos.IST).replace(hour=10, minute=0)}
db.get_dhan_credentials = lambda: creds
db.get_setting_value = lambda k, *a: str(root) if k == "engine_dir" else None
workflow_triggers.trading_holidays = lambda: clock.get("holidays", set())
workflow_triggers.is_trading_day = lambda day, holidays: day not in holidays
algos._now = lambda: clock["t"]
dhan_orders.security_id = lambda s, *a: {"INFY": "1594", "TCS": "11536"}.get(s)
fetched = []
minute_data.refresh = fetched.append
stale = set()


def bars(s, interval, limit, start):
    d = clock["t"].date() - timedelta(days=30 if s in stale else 1)
    return {"bars": [{"date": d.isoformat(), "time": 1000 + i, "open": 1, "high": 2, "low": 1, "close": 2, "volume": 5} for i in range(3)]}


minute_data.get_minute_bars = bars
os.environ.update(PAPER="0", STOKLORE_LEAK="1")  # must never reach the engine


def wait(ok, what):
    end = time.monotonic() + 10
    while time.monotonic() < end:
        a = algos.state()["algos"][0]
        if ok(a):
            return a
        time.sleep(0.02)
    raise AssertionError(f"{what}: {a}")


def refused(text, fn, *a):
    try:
        fn(*a)
    except HTTPException as e:
        assert text in str(e.detail), e.detail
        return e.status_code
    raise AssertionError(f"not refused: {text}")


go = AlgoStartRequest(symbols=["infy", "TCS"], params={"qty": 3}, max_loss=500, max_qty=7)
toy = root / "runs/local/toy"

# what can't start
for bad in ({"symbols": []}, {"symbols": ["A"], "params": {"PAPER": 0}}, {"symbols": ["A"], "max_loss": 0}, {"symbols": ["A"], "params": {"qty": float("nan")}}):
    try:
        AlgoStartRequest(**bad)
        raise AssertionError(bad)
    except ValidationError:
        pass
assert refused("Unknown strategy", api.algos_start, "nope", go) == 422
assert refused("No strategy", api.algos_stop, "../../etc") == 404
refused("isn't running", api.algos_stop, "toy")
clock["holidays"] = {clock["t"].date()}
refused("closed today", api.algos_start, "toy", go)
clock["holidays"] = set()
ten, clock["t"] = clock["t"], clock["t"].replace(hour=15, minute=20)
refused("Too late", api.algos_start, "toy", go)
clock["t"] = ten
creds["access_token"] = jwt(hours=-30)
assert not algos.dhan_ok(), "an expired login means free prices, not a refusal"
creds["access_token"] = jwt(hours=20)
assert algos.dhan_ok()
api.algos_start("toy", AlgoStartRequest(symbols=["NOPE"]))
assert "no NSE stock called NOPE" in wait(lambda a: a["error"], "unknown stock")["error"]
stale.add("TCS")
api.algos_start("toy", go)
assert "No recent past prices for TCS" in wait(lambda a: a["error"], "old prices")["error"]
stale.clear()

# a run: pretend money whatever this process's own environment says
assert algos.state()["algos"][0]["status"] == "off"
api.algos_start("toy", go)
refused("running already", api.algos_start, "toy", go)
a = wait(lambda a: a["status"] == "running" and a["live"], "running")
env = a["live"]["env"]
assert "QUOTES_FILE" not in env and env["DHAN_ACCESS_TOKEN"], "a good login gets Dhan's tick feed"
assert a["free"] is False
assert env["PAPER"] == "1" and "STOKLORE_LEAK" not in env and "PATH" not in env, env
assert (env["SYMBOLS"], env["MAX_LOSS"], env["MAX_QTY"], env["BAR_SECONDS"]) == ("INFY:1594,TCS:11536", "500", "7", "300")
assert a["live"]["argv"][0] == "toy" and "qty=3" in a["live"]["argv"] and a["live"]["argv"][1].startswith("cost_bps=")
assert creds["access_token"] not in json.dumps(a["live"]["argv"]) + (toy / "settings.json").read_text() + (toy / "log.txt").read_text()
assert (toy / "warm.csv").read_text().splitlines()[:2] == ["INFY,1000,1,2,1,2,5", "TCS,1000,1,2,1,2,5"] and set(fetched) >= {"INFY", "TCS"}
assert a["log"] == ["hello"]
refused("running already", api.algos_start, "toy", go)

# pause, and a crash: the restart keeps the pause and must keep a stock it still holds
api.algos_pause("toy", api.AlgoPauseRequest(paused=True))
assert wait(lambda a: a["pausing"], "paused")
os.kill(int((toy / "pid").read_text()), 9)
wait(lambda a: a["status"] == "crashed", "crashed")
today = (clock["t"].date() - datetime(1970, 1, 1).date()).days
(toy / "algo.state").write_text(f"{today} -100.5 1 0\nTCS 5 20 21 1000\n=costs 1.5\n")
refused("still holds TCS", api.algos_start, "toy", AlgoStartRequest(symbols=["INFY"]))
api.algos_start("toy", go)
a = wait(lambda a: a["status"] == "running" and a["live"], "restarted")
assert a["pausing"] and a["log"] == ["hello", "hello"]
api.algos_pause("toy", api.AlgoPauseRequest(paused=False))
assert not wait(lambda a: a["status"] == "running", "resumed")["pausing"]

# all at once, from the phone screen; the laptop can't be put to sleep under a running algo
slept = []
algos.threading = type("T", (), {**vars(threading), "Timer": lambda *a: type("F", (), {"start": lambda s: slept.append(a)})()})
mac, algos.sys = algos.sys, type("S", (), {"platform": "darwin"})
refused("Stop toy first", api.algos_sleep)
assert not slept
algos.sys = mac
api.algos_pause_all(api.AlgoPauseRequest(paused=True))
assert wait(lambda a: a["pausing"], "all paused")
api.algos_pause_all(api.AlgoPauseRequest(paused=False))

# stop closes for the day, and tomorrow is a new one
api.algos_stop_all()
wait(lambda a: a["status"] == "stopping", "stopping")
wait(lambda a: a["status"] == "done", "done")
refused("stopped for today", api.algos_start, "toy", go)
clock["t"] += timedelta(days=1)
creds["access_token"] = jwt(hours=40)
assert (a := algos.state()["algos"][0])["status"] == "off" and a["live"] is None and a["settings"]["params"] == {"qty": 3}
(toy / "pause").touch()
api.algos_start("toy", go)
a = wait(lambda a: a["status"] == "running" and a["live"], "next day")
assert not a["pausing"] and a["log"] == ["hello"]
api.algos_stop("toy")
wait(lambda a: a["status"] == "done", "done again")
api.algos_stop_all()  # nothing running: nothing to do
algos.sys = type("S", (), {"platform": "darwin"})
api.algos_sleep()
assert len(slept) == 1 and slept[0][2] == [["pmset", "sleepnow"]]
algos.sys = mac

# auto start: off until asked; 09:05-14:30 with the last settings; never after you stopped it
toy2 = root / "runs/local/toy2"
refused("Start it once first", api.algos_auto, "toy2", api.AlgoAutoRequest(on=True))
clock["t"] += timedelta(days=1)
creds["access_token"] = jwt(days=30)
clock["t"] = clock["t"].replace(hour=9, minute=0)
algos.tick()
assert algos.state()["algos"][0]["status"] == "off", "no auto start unless switched on"
api.algos_auto("toy", api.AlgoAutoRequest(on=True))
assert algos.state()["algos"][0]["auto"]
algos.tick()
assert algos.state()["algos"][0]["status"] == "off", "not before 09:05"
clock["t"] = clock["t"].replace(minute=5)
algos.tick()
a = wait(lambda a: a["status"] == "running" and a["live"], "auto started")
assert a["settings"]["params"] == {"qty": 3} and a["settings"]["symbols"] == ["INFY", "TCS"]

# a crash restarts it with what it held, at most 3 times a day
for n in (1, 2, 3):
    os.kill(int((toy / "pid").read_text()), 9)
    wait(lambda a: a["status"] == "crashed", f"crash {n}")
    algos.tick()
    a = wait(lambda a: a["status"] == "running" and a["live"], f"restart {n}")
    assert a["restarts"] == n
os.kill(int((toy / "pid").read_text()), 9)
wait(lambda a: a["status"] == "crashed", "crash 4")
algos.tick()
time.sleep(0.3)
assert (a := algos.state()["algos"][0])["status"] == "crashed" and a["gave_up"], a["status"]

# a stop is respected: next day it starts again, a stopped one isn't brought back
clock["t"] += timedelta(days=1)
creds["access_token"] = jwt(days=30)
algos.tick()
wait(lambda a: a["status"] == "running" and a["live"], "auto start, next day")
api.algos_stop("toy")
wait(lambda a: a["status"] == "done", "stopped")
(toy / "algo.state").unlink()  # even without the engine's halted flag, the stop marker holds
algos.tick()
time.sleep(0.3)
assert algos.state()["algos"][0]["status"] == "done", "a stopped algo stays stopped"
api.algos_save("toy", AlgoStartRequest(symbols=["infy"], interval="15m", max_loss=900))
a = algos.state()["algos"][0]
assert a["status"] == "done" and a["settings"]["symbols"] == ["INFY"] and a["settings"]["interval"] == "15m", "stopped: settings change for next time"
assert a["settings"]["day"] == clock["t"].date().isoformat(), "today's run still shows as today's"

# too late for an auto start; the login warning; caffeinate only on auto days in the window
clock["t"] += timedelta(days=1)
clock["t"] = clock["t"].replace(hour=14, minute=31)
creds["access_token"] = jwt(days=30)
algos.tick()
assert algos.state()["algos"][0]["status"] == "off", "no auto start after 14:30"
creds["access_token"] = jwt(hours=(clock["t"] - datetime.now(algos.IST)).total_seconds() / 3600 + 0.5)
assert "ends before the close" in algos.state()["auto_warning"]
creds["access_token"] = jwt(days=30)
assert algos.state()["auto_warning"] is None
started = []
algos.sys = type("S", (), {"platform": "darwin"})
real_popen = algos.subprocess.Popen
algos.subprocess = type("SP", (), {**vars(algos.subprocess), "Popen": lambda argv, **k: started.append(argv) or type("P", (), {"poll": lambda s: None, "terminate": lambda s: None})()})
algos._awake_proc = None
algos.tick()
assert started and started[0][:3] == ["caffeinate", "-i", "-s"] and 63 * 60 < int(started[0][4]) <= 64 * 60, started
algos.tick()
assert len(started) == 1, "one caffeinate a day"
api.algos_auto("toy", api.AlgoAutoRequest(on=False))
assert algos.state()["auto_warning"] is None and not algos.state()["algos"][0]["auto"]
import subprocess  # noqa: E402
algos.subprocess, algos.sys = subprocess, mac

# stop and target from the phone: only for what it holds, on the right side of the price; the engine gets LEVELS_FILE
clock["t"] += timedelta(days=1)
clock["t"] = clock["t"].replace(hour=10)
creds["access_token"] = jwt(days=30)
api.algos_start("toy", go)
a = wait(lambda a: a["status"] == "running" and a["live"], "running for levels")
assert a["live"]["env"]["LEVELS_FILE"] == str(toy / "levels") and not a["levels"]
(toy / "status.json").write_text(json.dumps({**a["live"], "positions": [["TCS", 5, 3000, 3010, 0]]}))
refused("doesn't hold INFY", api.algos_levels, "toy", api.AlgoLevelsRequest(symbol="INFY", stop=1))
refused("stop has to be below", api.algos_levels, "toy", api.AlgoLevelsRequest(symbol="TCS", stop=3020))
refused("target has to be above", api.algos_levels, "toy", api.AlgoLevelsRequest(symbol="TCS", target=3005))
api.algos_levels("toy", api.AlgoLevelsRequest(symbol="tcs", stop=2950.5, target=3100))
assert (toy / "levels").read_text() == "TCS 2950.5 3100\n"
assert algos.state()["algos"][0]["levels"] == {"TCS": {"stop": 2950.5, "target": 3100.0}}
api.algos_levels("toy", api.AlgoLevelsRequest(symbol="TCS", target=3120))
assert (toy / "levels").read_text() == "TCS 0 3120\n"
api.algos_stop("toy")
wait(lambda a: a["status"] == "done", "done after levels")

# Activity: what you did today; past days' trades from the saved reports
said = [x["what"] for x in algos.state()["actions"]]
assert "started toy" in said and "stopped toy for today" in said and any("stop 2950.5" in x for x in said), said
(root / "runs/live").mkdir(parents=True, exist_ok=True)
yday = (clock["t"].date() - timedelta(days=1)).isoformat()
(root / f"runs/live/local-toy-paper-{yday}.json").write_text(json.dumps({"trades": [["SBIN", 100, 200, 10, 800, 810, 100]]}))
(root / f"runs/live/local-toy-paper-{clock['t'].date().isoformat()}.json").write_text(json.dumps({"trades": [["X", 1, 2, 1, 1, 1, 0]]}))
h = api.algos_history(7)["trades"]
assert h == [{"algo": "toy", "day": yday, "sym": "SBIN", "at": 100, "out": 200, "qty": 10, "pin": 800, "pout": 810, "pnl": 100}], h
print("algos ok")
