"""Server health (GET /api/algos/health): is everything the algos need working, on whichever machine runs
Stoklore. Under /api/algos so the phone app's bridge (MainActivity.laptopApi, /api/algos only) can read it.

Each check is {"name", "ok", "detail"}; ok None = not a problem, just information. Stdlib only: memory and
uptime come from /proc, so they are None on a Mac."""
import os
import shutil
import socket
import time

from app.core import backup, db, scraper
from app.services import algos

STARTED = time.time()
PRICE_EVERY = 60  # seconds a price check is reused: the page polls, Yahoo shouldn't be asked each time
_price = {"at": 0, "check": None}


def _meminfo():
    try:
        rows = dict(line.split(":", 1) for line in open("/proc/meminfo"))
        return {k: int(rows[k].split()[0]) * 1024 for k in ("MemTotal", "MemAvailable", "SwapTotal", "SwapFree")}
    except (OSError, KeyError, ValueError):
        return None


def _uptime():
    try:
        return float(open("/proc/uptime").read().split()[0])
    except (OSError, ValueError):
        return None


def _gb(n):
    return f"{n / 1024**3:.1f} GB"


def _span(secs):
    d, h, m = int(secs // 86400), int(secs % 86400 // 3600), int(secs % 3600 // 60)
    return f"{d}d {h}h" if d else f"{h}h {m}m"


def _check(name, fn):
    try:
        ok, detail = fn()
    except Exception as e:  # one broken check shouldn't hide the rest
        ok, detail = False, str(e)[:200]
    return {"name": name, "ok": ok, "detail": detail}


def _database():
    t = time.perf_counter()
    with db.connect() as conn:
        conn.execute("select 1")
    return True, f"answers in {(time.perf_counter() - t) * 1000:.0f} ms"


def _prices():
    if time.time() - _price["at"] > PRICE_EVERY:
        _price["check"] = _check("Free prices", lambda: (
            (q := scraper.get_price("RELIANCE")) and q.get("price") is not None,
            f"RELIANCE ₹{q['price']}" if q and q.get("price") is not None else "no price from Yahoo"))
        _price["at"] = time.time()
    return _price["check"]["ok"], _price["check"]["detail"]


def _memory():
    m = _meminfo()
    if not m:
        return None, "not available on this machine"
    free = m["MemAvailable"] / m["MemTotal"]
    swap = m["SwapTotal"] - m["SwapFree"]
    return free > 0.10, f"{_gb(m['MemAvailable'])} free of {_gb(m['MemTotal'])}, swap used {_gb(swap)}"


def _disk():
    d = shutil.disk_usage("/")
    return d.free / d.total > 0.10, f"{_gb(d.free)} free of {_gb(d.total)}"


def _load():
    one, five, _ = os.getloadavg()
    cpus = os.cpu_count() or 1
    return five < cpus * 2, f"{one:.2f} now, {five:.2f} over 5 min ({cpus} CPUs)"


def _engine():
    from app.routers import engine

    root = engine._root(required=False)
    if not root:
        return False, "engine folder not set"
    if not (root / "build" / "live").exists():
        return False, f"not built in {root}"
    folders = [f for f in (root / "runs" / "local").glob("*/") if f.is_dir()]
    running = [f.name for f in folders if algos._alive(f)]
    return True, f"{len(running)} running" + (f": {', '.join(running)}" if running else "")


def _dhan():
    t = algos.token()
    if not t["set"]:
        return None, "no login, algos use free prices"
    return (True, "logged in until " + t["until"][11:16]) if algos.dhan_ok() else (None, "login expired, algos use free prices")


def _backup():
    s = backup.status()
    if s.get("last_error"):
        return False, s["last_error"][:200]
    days = s.get("retained_days") or []
    return bool(days), f"newest {days[-1]}, {len(days)} kept" if days else "none yet"


def report():
    checks = [
        _check("API", lambda: (True, f"up {_span(time.time() - STARTED)}")),
        _check("Database", _database),
        _check("Free prices", _prices),
        _check("Algo engine", _engine),
        _check("Dhan login", _dhan),
        _check("Backups", _backup),
        _check("Memory", _memory),
        _check("Disk", _disk),
        _check("CPU load", _load),
    ]
    up = _uptime()
    return {
        "ok": all(c["ok"] is not False for c in checks),
        "host": socket.gethostname(),
        "uptime": _span(up) if up else None,
        "checked": int(time.time()),
        "checks": checks,
    }


if __name__ == "__main__":
    r = report()
    assert {c["name"] for c in r["checks"]} >= {"API", "Database", "Disk"}, r
    assert all(c["ok"] in (True, False, None) for c in r["checks"]), r
    print("health ok" if r["ok"] else "health: problems", *(f"\n  {c['name']}: {c['ok']} {c['detail']}" for c in r["checks"]))
