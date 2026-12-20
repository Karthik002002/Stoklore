"""Morning Dhan Cloud bundle (app/services/playground_bundle.py) on a copy of playground/pullback_long.
Reads the live DB only: PGOPTIONS='-c default_transaction_read_only=on' .venv/bin/python tests/playground_bundle.selfcheck.py"""
import os, shutil, sys, tempfile
from pathlib import Path
if os.environ.get("CI"):  # reads the local database and Dhan's id list
    print("skipped in CI"); sys.exit(0)
REPO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO))
tmp = tempfile.mkdtemp()
shutil.copytree(REPO / "playground" / "pullback_long", Path(tmp) / "pullback_long")
os.environ["PLAYGROUND_DIR"] = tmp
import json, time
from datetime import datetime, date
from app.core import db
from app.services import playground_bundle as b
from app.services.autopilot import IST
from fastapi import FastAPI
from fastapi.testclient import TestClient
from app.routers import playground as r
app = FastAPI(); app.include_router(r.router); c = TestClient(app)
assert c.get("/api/playground/bundles/today").json() == []
assert c.put("/api/playground/scripts/pullback_long/bundle-setup", json={"source": "symbols", "symbols": ["FSL", "RAIN"], "at": "8:5"}).json()["at"] == "08:05"
assert c.put("/api/playground/scripts/pullback_long/bundle-setup", json={"source": "nope"}).status_code == 422
d1 = datetime(2026, 12, 17, 9, 0, tzinfo=IST)
x = b.build("pullback_long", now=d1)
assert not x.get("error") and x["changes"] is None and x["vars"]["SYMBOLS"] == "FSL:14304,RAIN:15337", x
b.save_setup("pullback_long", {"source": "symbols", "symbols": ["RAIN", "QPOWER"]})
p = b.pg._dir("pullback_long") / "strategy.py"; p.write_text(p.read_text() + "\n# x\n")
d2 = datetime(2026, 12, 18, 9, 0, tzinfo=IST)
y = b.build("pullback_long", now=d2)
print(y["changes"], y["vars"]["SYMBOLS"])
assert y["changes"] == {"since": "2026-12-17", "added": ["QPOWER"], "removed": ["FSL"], "files": ["strategy.py"], "vars": [], "requirements": False}
# a gone watchlist is an error bundle, not an exception
b.save_setup("pullback_long", {"source": "watchlist", "watchlists": ["no-such-list-xyz"]})
z = b.build("pullback_long", now=d2); assert "exist" in z["error"], z
# autopilot source with no pick waits before 10:00, made empty after
b.save_setup("pullback_long", {"source": "autopilot", "autopilot_id": -1})
assert "gone" in b.build("pullback_long", now=d2)["error"]
aps = db.list_autopilots()
if aps:
    b.save_setup("pullback_long", {"source": "autopilot", "autopilot_id": aps[0]["id"]})
    future = datetime(2027, 1, 4, 9, 0, tzinfo=IST)
    assert b.build("pullback_long", now=future) is None
    w = b.build("pullback_long", now=datetime(2027, 1, 4, 10, 5, tzinfo=IST)); assert w["symbols"] == [] and w["note"], w
    print("autopilot today:", b.build("pullback_long", now=datetime.now(IST), manual=True).get("source"))
# tick: makes it once
b.save_setup("pullback_long", {"source": "symbols", "symbols": ["FSL"], "at": "08:50"})
day = datetime(2026, 12, 21, 8, 49, tzinfo=IST)  # a Monday
b.tick(day); time.sleep(.5); assert not b._path("pullback_long", day.date()).exists()
b.tick(day.replace(minute=51)); time.sleep(15); assert b._path("pullback_long", day.date()).exists()
print(c.post("/api/playground/scripts/pullback_long/bundle").json()["source"], len(c.get("/api/playground/bundles/today").json()))
assert c.put("/api/playground/scripts/pullback_long/bundle-setup").json() is None
print("playground bundle selfcheck passed")
