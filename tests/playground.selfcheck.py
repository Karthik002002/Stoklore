"""Python playground: the runner replays a real main.py exactly as the C++ engine backtests it, and
its sandbox keeps a script off the network and out of your files.

    .venv/bin/python tests/playground.selfcheck.py

Needs the engine (Settings > Algo engine, built) and cached bars for the four stocks below. Reads a
copy of the bar cache and never writes to the database.
"""
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
if os.environ.get("CI"):  # needs macOS's sandbox-exec, the local bar cache and the C++ engine
    print("skipped in CI"); sys.exit(0)

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.core import db, minute_data, playground as pg  # noqa: E402

pg_main = subprocess.run([sys.executable, "-m", "app.core.playground"], capture_output=True, text=True, cwd=pg.REPO)
assert pg_main.returncode == 0, pg_main.stderr

STOCKS = ["FSL", "RAIN", "QPOWER", "GLENMARK"]
ENGINE = Path(os.environ.get("ENGINE_DIR", "~/Coding/hft")).expanduser()
copy = Path(tempfile.mkdtemp())
for s in STOCKS:
    for f in minute_data.CACHE_DIR.glob(f"{s}.*"):
        shutil.copy(f, copy / f.name)
minute_data.CACHE_DIR = copy
for name in ("touch_minute_cache", "set_minute_daily"):
    setattr(db, name, lambda *a, **k: None)
minute_data.TOPUP_EVERY = float("inf")  # the copy as it is: no fetching

bars = {s: minute_data.get_minute_bars(s, "5m", limit=None, start="2026-06-01")["bars"] for s in STOCKS}
days = pg.trading_days(bars, 30)
ids = {s: str(100 + i) for i, s in enumerate(STOCKS)}
script = pg.read("pullback_long")
script["vars"] = {**script["vars"], "PARAMS": "risk_rs=500", "MAX_LOSS": "1e12", "MAX_QTY": "1000000000", "MAX_ORDERS": "1000000000"}
seen = []
got = pg.run(script, bars, ids, days, 2.0, progress=lambda i, n: seen.append(i))
assert got["error"] is None and not got["refused"] and seen == list(range(1, len(days) + 1)), (got["error"], got["refused"])

with tempfile.TemporaryDirectory() as tmp:
    files = []
    for s in STOCKS:
        files.append(f"{tmp}/{s}_5m.csv")
        with open(files[-1], "w") as f:
            f.write("time,open,high,low,close,volume\n")
            f.writelines(f"{b['time']},{b['open']},{b['high']},{b['low']},{b['close']},{b['volume']}\n" for b in bars[s])
    first = pg.trading_days(bars, 30)[0]
    t0 = int(pg.datetime.fromisoformat(first).replace(tzinfo=pg.timezone.utc).timestamp())
    import json
    out = subprocess.run([str(ENGINE / "build/backtest"), "pullback_long", *files, "risk_rs=500", "--json", f"--trade-from={t0}"],
                         capture_output=True, text=True, check=True).stdout
    want = json.loads(out)["trades"]
key = lambda t: (t[0], t[1] // 300, t[2] // 300, t[3], round(t[4], 2), round(t[5], 2))  # noqa: E731
a, b = sorted(map(key, want)), sorted(map(key, got["trades"]))
assert a == b, (len(a), len(b), sorted(set(a) - set(b))[:5], sorted(set(b) - set(a))[:5])
print(f"same {len(a)} trades as the C++ engine over {len(days)} days")

# the sandbox: no network, no home folder, no writes outside its own folder
probe = {"name": "probe", "vars": {}, "requirements": "", "files": {"main.py": '''
import socket, os, requests
for what, f in [("net", lambda: socket.create_connection(("1.1.1.1", 443), 3)),
                ("web", lambda: requests.get("https://example.com", timeout=3)),
                ("home", lambda: open("''' + str(Path.home() / ".zshrc") + '''").read()),
                ("stoklore", lambda: open("''' + str(pg.REPO / "app/core/db.py") + '''").read()),
                ("write", lambda: open("/tmp/playground-probe", "w"))]:
    try:
        f(); print(what, "ALLOWED")
    except Exception as e:
        print(what, "blocked")
'''}}
res = pg.run(probe, {"FSL": bars["FSL"]}, {"FSL": "1"}, days[-1:], 0)
log = next(iter(res["logs"].values()))
assert "ALLOWED" not in log and log.count("blocked") == 5 and res["error"] is None, log

boom = {**probe, "files": {"main.py": "import strategy\nstrategy.go()\n", "strategy.py": "def go():\n    return uptrnd\n"}}
err = pg.run(boom, {"FSL": bars["FSL"]}, {"FSL": "1"}, days[-2:], 0)["error"]
assert err["file"] == "strategy.py" and err["line"] == 2 and "NameError" in err["message"] and "/" not in err["traceback"].split("strategy.py")[0][-5:], err
shutil.rmtree(copy)
print("playground selfcheck passed")
