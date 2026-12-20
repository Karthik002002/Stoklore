"""The Simulator page's backend (app/services/simulator.py, simulator/live.py), in a scratch folder.
Run: .venv/bin/python tests/simulator_live.selfcheck.py - no network, no database."""
import os
import shutil
import sys
import tempfile
import time
from datetime import date
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO))
if os.environ.get("CI") or not shutil.which("sandbox-exec") or not (REPO / ".venv-playground/bin/python").exists():
    print("skipped: needs macOS and .venv-playground")
    sys.exit(0)
tmp = Path(tempfile.mkdtemp())
os.environ.update(SIMULATOR_DIR=str(tmp / "out"), PLAYGROUND_DIR=str(tmp / "playground"))
(tmp / "playground/toy").mkdir(parents=True)
(tmp / "playground/toy/main.py").write_text("""
import time, requests
ids = [x.split(":")[1] for x in "{{SYMBOLS}}".split(",")][:2]
def order(side, i): requests.post("https://api.dhan.co/v2/orders", json={"orderType": "MARKET", "transactionType": side, "quantity": 5, "securityId": i})
time.sleep(900)
for i in ids: order("BUY", i)
print("RISK refused BUY 99 INFY: MAX_QTY 50")
for _ in range(7200): time.sleep(1)
for i in ids: order("SELL", i)
""")
(tmp / "playground/bad").mkdir()
(tmp / "playground/bad/main.py").write_text("import time\ntime.sleep(3600)\n1 / 0\n")
from app.schemas import SimulatorStartRequest  # noqa: E402
from app.services import simulator as sim  # noqa: E402


def wait(ok, secs=40):
    end = time.monotonic() + secs
    while time.monotonic() < end:
        if (s := sim.state()) and ok(s):
            return s
        time.sleep(0.05)
    raise AssertionError((s["status"], s.get("error"), s.get("now")))


def fails(error, fn, *a, **k):
    try:
        fn(*a, **k)
    except error as e:
        return str(e)
    raise AssertionError("should have failed")


go = lambda **k: sim.start(SimulatorStartRequest(**{"strategies": ["toy"], **k}).model_dump())  # noqa: E731
tod = lambda s: s["now"] % 86400  # noqa: E731
try:
    assert sim.state() is None and sim.runs() == []
    fails(ValueError, go, strategies=["nope"])
    fails(ValueError, go, mood="nope")
    fails(ValueError, go, tune={"chances": {"nope": 1}})
    fails(ValueError, go, tune={"chances": dict.fromkeys(sim.setup()["chances"], 0)})
    fails(ValueError, go, source="past", start=date(2026, 12, 2), end=date(2026, 12, 1))
    fails(ValueError, sim.control, paused=True)

    go(speed=600, strategies=["toy", "bad"])
    assert "already" in fails(BlockingIOError, go)
    s = wait(lambda s: s.get("now") and tod(s) > 9 * 3600 + 40 * 60)
    toy = s["strategies"][0]
    assert len(s["stocks"]) == 15 and [p["qty"] for p in toy["positions"]] == [5, 5] and toy["refused_count"] == 1
    assert all(x["bars"][-1][0] <= s["now"] and x["moods"][-1][0] * 60 <= tod(s) - 33300 for x in s["stocks"]), "nothing from later"
    sim.control(paused=True)
    a = wait(lambda s: s["paused"])
    time.sleep(0.6)
    assert sim.state()["now"] - a["now"] <= 1, "paused"
    t, sim_t = time.monotonic(), a["now"]
    sim.control(paused=False, speed=300)
    b = wait(lambda s: s["now"] > sim_t + 600)
    rate = (b["now"] - sim_t) / (time.monotonic() - t)
    assert 180 < rate < 420, f"300x ran at {rate:.0f}x"
    sim.control(stop=True)
    s = wait(lambda s: s["status"] == "stopped")
    assert not s["strategies"][0]["positions"] and len(s["strategies"][0]["trades"]) == 2 and s["runs"]["toy"]
    assert sim.run(s["runs"]["toy"])["simulator"]["stopped"] is True
    print("ok - watch, pause, speed, stop")

    time.sleep(0.5)
    go(speed=0, days=3, strategies=["toy", "bad"], mood="crash", tune={"move": 2})
    s = wait(lambda s: s["status"] == "finished")
    cards = {x["name"]: x for x in s["strategies"]}
    assert s["day_no"] == 3 and len(cards["toy"]["trades"]) == 6 and "ZeroDivisionError" in cards["bad"]["error"]["message"]
    saved = sim.run(s["runs"]["toy"])
    assert saved["summary"]["trades"] == 6 and abs(saved["summary"]["net"] - cards["toy"]["net"]) < 0.01, "the page and the saved run agree"
    assert len(sim.runs()) == 4 and fails(FileNotFoundError, sim.run, "../live/state")
    print("ok - several days, a crash, saved runs")

    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    from app.routers import simulator as routes

    api = FastAPI()
    api.include_router(routes.router)
    api = TestClient(api)
    assert api.get("/api/simulator/setup").json()["strategies"] == ["bad", "toy"] and len(api.get("/api/simulator/runs").json()) == 4
    assert api.post("/api/simulator/start", json={"strategies": ["nope"]}).status_code == 422
    assert api.post("/api/simulator/control", json={"paused": True}).status_code == 409 and api.get("/api/simulator/runs/sim-x").status_code == 404
    time.sleep(0.5)
    assert api.post("/api/simulator/start", json={"strategies": ["toy"], "speed": 1, "mood": "shock"}).json()["status"] == "starting"
    assert api.post("/api/simulator/start", json={"strategies": ["toy"]}).status_code == 409
    assert api.post("/api/simulator/control", json={"stop": True}).status_code == 200
    wait(lambda s: s["status"] == "stopped")
    print("ok - the API")
finally:
    time.sleep(0.5)
    shutil.rmtree(tmp, ignore_errors=True)
