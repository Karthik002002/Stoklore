"""Python playground: Dhan Cloud strategies written here, run unchanged on past days.

A script is a folder of plain files that Dhan Cloud takes as they are - `main.py`, the modules it
imports, `requirements.txt` - plus `vars.json`, the values for its {{NAME}} placeholders:

    playground/<script>/main.py, strategy.py, ..., requirements.txt, vars.json

A run fills in the placeholders the way Dhan does, then starts playground_runner.py on Python 3.11
inside macOS's sandbox: no network, no writes outside its temporary folder, no reads of your home
folder but the playground's Python. The runner answers the script's Dhan calls from Stoklore's
collected 5-minute bars, a day at a time. Its orders come back as fills; this module pairs them into
trades, charges Dhan's real costs and saves an ordinary engine run file, so the run page opens it.
"""
import hashlib
import json
import os
import re
import shutil
import subprocess
import tempfile
import threading
import time
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from app.core import trade_costs

REPO = Path(__file__).resolve().parents[2]
ROOT = Path(os.environ.get("PLAYGROUND_DIR", REPO / "playground"))
PYTHON = Path(os.environ.get("PLAYGROUND_PYTHON", REPO / ".venv-playground" / "bin" / "python"))
RUNNER = Path(__file__).with_name("playground_runner.py")
IST = 19800
NAME = re.compile(r"^[A-Za-z0-9_-]{1,60}$")
FILE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*\.py$")
VAR = re.compile(r"\{\{(\w+)\}\}")
MAX_FILE = 500_000
MAX_DAYS = 120
TIMEOUT = 15 * 60
# Never needed on past days; a script is given these stand-ins, so a real token can't leak into a log.
STAND_IN = {"ACCESS_TOKEN": "playground-token", "CLIENT_ID": "1000000000"}


def _dir(name):
    if not NAME.match(name or ""):
        raise ValueError("A script name is letters, digits, - and _")
    return ROOT / name


def scripts():
    return sorted(p.parent.name for p in ROOT.glob("*/main.py"))


def read(name):
    d = _dir(name)
    if not (d / "main.py").exists():
        raise FileNotFoundError(f"No script '{name}'")
    vars_ = d / "vars.json"
    req = d / "requirements.txt"
    return {"name": name, "files": {p.name: p.read_text() for p in sorted(d.glob("*.py"))},
            "requirements": req.read_text() if req.exists() else "",
            "vars": json.loads(vars_.read_text()) if vars_.exists() else {}}


def save(name, files, requirements, vars_):
    """Writes the script as given; a .py file no longer in `files` is removed."""
    d = _dir(name)
    if "main.py" not in files:
        raise ValueError("A script needs a main.py")
    for f, text in files.items():
        if not FILE.match(f) or len(text) > MAX_FILE:
            raise ValueError(f"Bad file: {f}")
    if not all(isinstance(k, str) and re.match(r"^\w+$", k) and isinstance(v, str) for k, v in vars_.items()):
        raise ValueError("Variables are NAME: text")
    d.mkdir(parents=True, exist_ok=True)
    for p in d.glob("*.py"):
        if p.name not in files:
            p.unlink()
    for f, text in files.items():
        (d / f).write_text(text)
    (d / "requirements.txt").write_text(requirements)
    (d / "vars.json").write_text(json.dumps(vars_, indent=2) + "\n")
    return read(name)


def copy(source, name):
    if _dir(name).exists():
        raise ValueError(f"'{name}' already exists")
    src = read(source)
    return save(name, src["files"], src["requirements"], src["vars"])


def placeholders(files):
    return sorted({m for text in files.values() for m in VAR.findall(text)})


def fill(text, values):
    """Dhan's substitution: {{NAME}} -> its value; one with no value is left as it is."""
    return VAR.sub(lambda m: values.get(m[1], m[0]), text)


def trading_days(bars, n, now=None):
    """The last `n` days any of the stocks has bars for. Today only once its session is over."""
    now = now or datetime.now(timezone.utc) + timedelta(seconds=IST)
    done = now.date() if now.hour * 60 + now.minute >= 15 * 60 + 35 else now.date() - timedelta(days=1)
    days = sorted({b["date"] for rows in bars.values() for b in rows if b["date"] <= done.isoformat()})
    return days[-n:]


def trades_of(fills, names):
    """Fills [IST time, securityId, signed qty, price, tag] -> engine trades [symbol, in, out, signed
    qty, px in, px out, gross], one per position from flat back to flat (a flip closes, then opens)."""
    out, held = [], {}
    for t, i, q, px, _ in fills:
        sym = names.get(i, i)
        pos = held.get(sym)
        while q:
            if not pos:
                pos = held[sym] = {"t": t, "q": 0, "cost": 0.0, "out_q": 0, "out": 0.0, "max": 0}
            if pos["q"] == 0 or (pos["q"] > 0) == (q > 0):  # opens or adds
                pos["q"] += q
                pos["cost"] += q * px
                pos["max"] += abs(q)
                q = 0
            else:
                take = q if abs(q) <= abs(pos["q"]) else -pos["q"]
                pos["q"] += take
                pos["out_q"] += abs(take)
                pos["out"] += abs(take) * px
                q -= take
                if pos["q"] == 0:
                    size = pos["max"] if pos["cost"] > 0 else -pos["max"]
                    p_in, p_out = abs(pos["cost"]) / pos["max"], pos["out"] / pos["out_q"]
                    out.append([sym, pos["t"], t, size, round(p_in, 4), round(p_out, 4), round((p_out - p_in) * size, 4)])
                    pos = held[sym] = None
    return out


def summarize(trades, days):
    """The engine's summary (src/core.hpp summarize) from trades with their costs, the equity marked
    at each exit rather than every bar - so max_dd can only read lower than the engine's."""
    nets = [t[6] - t[7] for t in trades]
    gross = [t[6] for t in trades]
    wins = [g for g in gross if g > 0]
    losses = [g for g in gross if g <= 0]
    eq, cum, peak, dd = [], 0.0, 0.0, 0.0
    daily = {d: 0.0 for d in days}
    for t, n in sorted(zip(trades, nets), key=lambda x: x[0][2]):
        cum += n
        eq.append([t[2], cum])
        peak, dd = max(peak, cum), max(dd, max(peak, cum) - cum)
        daily[t[2] - t[2] % 86400] = daily.get(t[2] - t[2] % 86400, 0) + n
    vals = list(daily.values())
    mean = sum(vals) / len(vals) if vals else 0
    var = sum((x - mean) ** 2 for x in vals) / len(vals) if vals else 0
    net, costs, n = sum(nets), sum(t[7] for t in trades), len(trades)
    return {
        "net": net, "gross": net + costs, "costs": costs, "trades": n,
        "win_rate": 100 * len(wins) / n if n else 0,
        "avg_win": sum(wins) / len(wins) if wins else 0, "avg_loss": sum(losses) / len(losses) if losses else 0,
        "max_dd": dd, "sharpe": mean / var ** 0.5 * 252 ** 0.5 if var > 0 else 0,
        "profit_factor": sum(wins) / -sum(losses) if sum(losses) < 0 else (99 if wins else 0),
        "expectancy": net / n if n else 0,
        "avg_hold_min": sum((t[2] - t[1]) / 60 for t in trades) / n if n else 0,
        "trades_per_day": n / len(vals) if vals else 0, "ret_dd": net / dd if dd > 0 else 0, "days": len(vals),
        "from": days[0] + 9 * 3600 + 15 * 60 if days else 0, "to": days[-1] + 15 * 3600 + 30 * 60 if days else 0,
    }, [[days[0], 0], *eq] if days else eq, sorted([d, v] for d, v in daily.items())


def sandbox(work):
    """macOS sandbox profile: no network, writes only in `work`, nothing under your home folder but
    the playground's own Python and `work` (names and sizes stay visible: Python resolves its own path
    through them). Later rules win."""
    home, py = str(Path.home()), str(PYTHON.parent.parent.resolve())
    return f"""(version 1)
(allow default)
(deny network*)
(deny file-write*)
(allow file-write* (subpath "{work}") (literal "/dev/null"))
(deny file-read* (subpath "{home}"))
(allow file-read* (subpath "{py}") (subpath "{work}"))
(allow file-read-metadata)
"""


def run(script, bars, ids, days, slippage_bps, progress=lambda i, n: None, stop=None):
    """Runs `script` (read()'s dict) on `days` (ISO dates) with `bars` {symbol: [bar dicts]} and Dhan
    ids {symbol: securityId}. Returns {trades, logs, refused, error}; trades carry their cost."""
    stop = stop or threading.Event()
    if not shutil.which("sandbox-exec"):
        raise RuntimeError("The playground needs macOS's sandbox-exec, so it can't run here")
    if not PYTHON.exists():
        raise RuntimeError(f"No Python for scripts at {PYTHON}: python3.11 -m venv .venv-playground, then pip install requests pandas numpy dhanhq")
    values = {**script["vars"], "SYMBOLS": ",".join(f"{s}:{ids[s]}" for s in bars), **STAND_IN}
    if "PAPER" in values:
        values["PAPER"] = "0"  # orders must reach the pretend Dhan for there to be fills
    names = {ids[s]: s for s in bars}
    midnight = lambda d: int(datetime.fromisoformat(d).replace(tzinfo=timezone.utc).timestamp())  # noqa: E731 - IST-shifted
    job = {"days": [midnight(d) for d in days],
           "bars": {ids[s]: [[b["time"], b["open"], b["high"], b["low"], b["close"], b["volume"]] for b in rows] for s, rows in bars.items()}}
    with tempfile.TemporaryDirectory(prefix="playground-") as work:
        work = str(Path(work).resolve())
        for f, text in script["files"].items():
            Path(work, f).write_text(fill(text, values))
        Path(work, "_job.json").write_text(json.dumps(job))
        shutil.copy(RUNNER, Path(work, "_runner.py"))
        proc = subprocess.Popen(
            ["sandbox-exec", "-p", sandbox(work), str(PYTHON), "-I", "-B", "_runner.py", "_job.json"],
            cwd=work, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
            env={"PATH": "/usr/bin:/bin", "HOME": work, "TZ": "UTC", "LANG": "en_US.UTF-8"})
        killer = threading.Timer(TIMEOUT, proc.kill)
        killer.start()
        result = None
        try:
            for line in proc.stdout:
                if stop.is_set():
                    proc.kill()
                    break
                msg = json.loads(line)
                if "result" in msg:
                    result = msg["result"]
                else:
                    progress(msg["day"], msg["of"])
            proc.wait()
        finally:
            killer.cancel()
            if proc.poll() is None:
                proc.kill()
        if stop.is_set():
            return None
        if result is None:
            err = proc.stderr.read()[-4000:]
            raise RuntimeError(f"The run stopped after {TIMEOUT // 60} minutes" if proc.returncode == -9 else f"The runner failed: {err or proc.returncode}")
    trades = [[*t, round(trade_costs.trade_cost(t, slippage_bps), 4)] for t in trades_of(result["fills"], names)]
    tags = {f[0]: f[4] for f in result["fills"]}
    return {"trades": trades, "logs": result["logs"], "refused": result["refused"], "error": result["error"],
            "squared_off": sum(1 for t in trades if tags.get(t[2]) == "square-off")}


def code_hash(script):
    """Short id of a script's code, so the runs list can tell a rerun from a run of edited code."""
    blob = json.dumps([script["files"], script["requirements"]], sort_keys=True)
    return hashlib.sha1(blob.encode()).hexdigest()[:10]


def report(script, result, days, symbols, coverage, slippage_bps, history, ms):
    """An engine run file for the run page, with the code it ran."""
    nights = [int(datetime.fromisoformat(d).replace(tzinfo=timezone.utc).timestamp()) for d in days]
    summary, equity, daily = summarize(result["trades"], nights)
    by = {}
    for t in result["trades"]:
        b = by.setdefault(t[0], {"pnl": 0.0, "trades": 0})
        b["pnl"] += t[6]
        b["trades"] += 1
    params = {}
    for kv in script["vars"].get("PARAMS", "").split():
        k, _, v = kv.partition("=")
        try:
            params[k] = float(v)
        except ValueError:
            pass
    stamp = time.strftime("%Y%m%d-%H%M%S") + "-" + os.urandom(2).hex()
    return {
        "id": f"pg-{stamp}", "source": "backtest", "created": datetime.now(timezone.utc).isoformat(), "batch": None,
        "strategy": script["name"], "label": f"Playground · {script['name']}",
        "params": {**params, "cost_bps": trade_costs.flat_bps(slippage_bps)}, "slippage_bps": slippage_bps,
        "summary": summary, "equity": equity, "daily": daily, "by_symbol": by, "trades": result["trades"],
        "symbols": symbols, "interval": "5m", "varied": [], "code": code_hash(script), "history": history, "coverage": coverage, "skipped": [],
        "job": None, "sizing": None, "request": None,
        "engine": {"cmd": f"playground {script['name']} {' '.join(symbols)} ({len(days)} days)", "build": None, "ms": ms},
        "playground": {"script": script["name"], "files": script["files"], "requirements": script["requirements"],
                       "vars": script["vars"], "days": len(days), "refused": result["refused"],
                       "squared_off": result["squared_off"], "logs": {str(k): v for k, v in result["logs"].items()}},
    }


def with_params(text, overrides):
    """The PARAMS variable ("k=v k=v") with `overrides` {k: number} set, for one run of a batch."""
    kv = dict(t.partition("=")[::2] for t in text.split())
    kv.update({k: str(int(v)) if float(v).is_integer() else str(v) for k, v in overrides.items()})
    return " ".join(f"{k}={v}" for k, v in kv.items())


def changes(before, now):
    """What a morning bundle changed since the one before: stocks in and out, and which files,
    variables and packages differ. `before` None = the first bundle, so nothing is "changed"."""
    if not before:
        return None
    pick = lambda b: (b["files"], b["vars"], b["requirements"].strip(), b["symbols"])  # noqa: E731
    (f0, v0, r0, s0), (f1, v1, r1, s1) = pick(before), pick(now)
    return {"since": before["day"],
            "added": [x for x in s1 if x not in s0], "removed": [x for x in s0 if x not in s1],
            "files": sorted(k for k in {*f0, *f1} if f0.get(k) != f1.get(k)),
            "vars": sorted(k for k in {*v0, *v1} if k != "SYMBOLS" and v0.get(k) != v1.get(k)),
            "requirements": r0 != r1}


if __name__ == "__main__":
    fills = [[100, "1", 10, 5.0, "order"], [200, "1", -15, 6.0, "order"], [300, "1", 5, 4.0, "order"],
             [400, "2", 3, 10.0, "order"], [500, "2", 2, 11.0, "order"], [600, "2", -5, 12.0, "square-off"]]
    got = trades_of(fills, {"1": "A", "2": "B"})
    assert got == [["A", 100, 200, 10, 5.0, 6.0, 10.0], ["A", 200, 300, -5, 6.0, 4.0, 10.0],
                   ["B", 400, 600, 5, 10.4, 12.0, 8.0]], got
    s, eq, daily = summarize([[*t, 1.0] for t in got], [0])
    assert s["net"] == 25 and s["costs"] == 3 and s["trades"] == 3 and s["win_rate"] == 100 and eq[-1] == [600, 25], s
    assert fill('a="{{X}}" b="{{Y}}"', {"X": "1"}) == 'a="1" b="{{Y}}"'
    b0 = {"day": "2026-12-17", "files": {"main.py": "a", "x.py": "1"}, "vars": {"P": "1", "SYMBOLS": "A:1"},
          "requirements": "r==1\n", "symbols": ["A", "B"]}
    b1 = {**b0, "day": "2026-12-18", "files": {"main.py": "b"}, "vars": {"P": "1", "SYMBOLS": "C:3"},
          "requirements": "r==1", "symbols": ["B", "C"]}
    assert changes(None, b1) is None
    assert changes(b0, b1) == {"since": "2026-12-17", "added": ["C"], "removed": ["A"],
                               "files": ["main.py", "x.py"], "vars": [], "requirements": False}
    assert with_params("risk_rs=500 qty=1", {"target_r": 1.5, "qty": 2.0}) == "risk_rs=500 qty=2 target_r=1.5"
    assert with_params("", {}) == ""
    a = {"files": {"m.py": "1"}, "requirements": ""}
    assert code_hash(a) == code_hash(dict(a)) != code_hash({**a, "files": {"m.py": "2"}})
    print("playground selfcheck passed")
