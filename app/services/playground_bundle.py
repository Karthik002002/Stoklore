"""The morning Dhan Cloud bundle: for each playground script set up for it, today's stocks from its
source with their Dhan security ids, and the files, packages and variables to paste into Dhan Cloud.
Made once each trading morning by the minute tick (services/jobs.py) and shown by the web app when it
opens. Nothing is ever sent to Dhan: the user pastes it in.

    playground/<script>/bundle.json              the setup: where the stocks come from, and when
    playground/<script>/bundles/<YYYY-MM-DD>.json  each morning's bundle (or the error that stopped it)
"""
import json
import threading
from datetime import datetime, time

from app.core import autopilot as ap, db, dhan_orders, playground as pg
from app.services.autopilot import IST

SOURCES = ("autopilot", "watchlist", "scan", "symbols")
DEFAULT_AT = "08:50"
# An Autopilot source waits for that morning's pick until then, and is then made without it.
WAIT_UNTIL = time(10, 0)
_lock = threading.Lock()


def _now():
    return datetime.now(IST)


def setup(name):
    p = pg._dir(name) / "bundle.json"
    return json.loads(p.read_text()) if p.exists() else None


def save_setup(name, cfg):
    """cfg None switches the bundle off. The source's own ids and names are checked when it's made."""
    pg.read(name)
    p = pg._dir(name) / "bundle.json"
    if cfg is None:
        p.unlink(missing_ok=True)
        return None
    if cfg.get("source") not in SOURCES:
        raise ValueError(f"source is one of {', '.join(SOURCES)}")
    h, _, m = (cfg.get("at") or DEFAULT_AT).partition(":")
    if not (h.isdigit() and m.isdigit() and int(h) < 24 and int(m) < 60):
        raise ValueError("at is HH:MM")
    cfg = {**cfg, "at": f"{int(h):02d}:{int(m):02d}"}
    p.write_text(json.dumps(cfg, indent=1))
    return cfg


def _stocks(cfg, day):
    """(symbols, label), or None while an Autopilot hasn't picked today's stocks yet."""
    kind = cfg["source"]
    if kind == "autopilot":
        row = db.get_autopilot(cfg.get("autopilot_id"))
        if not row:
            raise ValueError("That Autopilot is gone")
        name = row["config"].get("name") or f"#{row['id']}"
        today = db.get_autopilot_day(row["id"], day) or {}
        if ((today.get("steps") or {}).get("check") or {}).get("status") not in ("ok", "failed"):
            return None
        return [u["symbol"] for u in today.get("universe") or []], f"Autopilot “{name}”, today's pick"
    if kind == "watchlist":
        names = cfg.get("watchlists") or []
        have = set(db.list_watchlist_names())
        if not any(n in have for n in names):
            raise ValueError("None of those watchlists exist any more")
        return ap.merge_lists([(n, db.watchlist_symbols(n)) for n in names if n in have], []), \
            "Watchlist " + " + ".join(n for n in names if n in have)
    if kind == "scan":
        scan = db.get_scan(cfg.get("scan_id"))
        if not scan:
            raise ValueError("That scan is gone")
        marked = set(cfg.get("marks") or [])
        syms = [m["symbol"] for m in scan["marks"] if m["priority"] in marked] if marked else scan["symbols"]
        return syms, f"Scan “{scan['name']}”" + (f", marked {'/'.join(sorted(marked))}" if marked else "")
    return list(cfg.get("symbols") or []), "Picked stocks"


def _path(name, day):
    return pg._dir(name) / "bundles" / f"{day.isoformat()}.json"


def _before(name, day):
    """The newest good bundle before `day`."""
    for p in sorted((pg._dir(name) / "bundles").glob("*.json"), reverse=True):
        if p.stem < day.isoformat():
            b = json.loads(p.read_text())
            if not b.get("error"):
                return b
    return None


def _tested(name, script):
    """Whether this script's newest playground run ran exactly these files and packages (the
    variables change every morning, so they don't count). None without an engine folder."""
    from app.routers import engine

    root = engine._root(required=False)
    if not root:
        return None
    for p in sorted(engine._runs(root)[0].glob("pg-*.json"), reverse=True):  # pg-<YYYYmmdd-HHMMSS>
        run = json.loads(p.read_text())
        if run.get("strategy") == name:
            ran = run.get("playground") or {}
            return ran.get("files") == script["files"] and \
                (ran.get("requirements") or "").strip() == script["requirements"].strip()
    return False


def build(name, day=None, now=None, manual=False):
    """Makes and saves the day's bundle. None = an Autopilot source hasn't picked yet (the tick
    tries again next minute); `manual` makes it anyway, without those stocks."""
    now = now or _now()
    day = day or now.date()
    cfg = setup(name)
    if not cfg:
        raise ValueError(f"'{name}' has no morning bundle set up")
    out = {"script": name, "day": day.isoformat(), "made": now.isoformat(timespec="seconds"), "manual": manual}
    try:
        script = pg.read(name)
        got = _stocks(cfg, day)
        if got is None and not manual and now.time() < WAIT_UNTIL:
            return None
        symbols, label = got or ([], "Autopilot (no pick yet today)")
        symbols = list(dict.fromkeys(s.strip().upper() for s in symbols if s.strip()))
        ids = {s: dhan_orders.security_id(s, day) for s in symbols}
        out |= {"source": label, "symbols": symbols, "ids": ids,
                "files": script["files"], "requirements": script["requirements"],
                "tested": _tested(name, script),
                "vars": {**script["vars"], "SYMBOLS": ",".join(f"{s}:{ids[s]}" for s in symbols if ids[s])},
                "note": None if got is not None else "The Autopilot hadn't picked today's stocks, so SYMBOLS is empty"}
        out["changes"] = pg.changes(_before(name, day), out)
    except Exception as e:  # noqa: BLE001 - a gone list, a bad script: the bundle says so, the app shows it
        out["error"] = str(e)[:300]
    p = _path(name, day)
    p.parent.mkdir(exist_ok=True)
    p.write_text(json.dumps(out))
    return out


def today(now=None):
    """Today's bundles, one per script set up for one (made or not yet)."""
    now = now or _now()
    out = []
    for name in pg.scripts():
        cfg = setup(name)
        if cfg:
            p = _path(name, now.date())
            out.append(json.loads(p.read_text()) if p.exists()
                       else {"script": name, "day": now.date().isoformat(), "pending": cfg["at"]})
    return out


def tick(now=None):
    """Every minute: on a trading day, makes each due bundle that hasn't been made today."""
    from app.services import workflow_triggers

    now = now or _now()
    if not workflow_triggers.is_trading_day(now.date(), workflow_triggers.trading_holidays()):
        return
    if not _lock.acquire(blocking=False):  # the last tick's bundles are still being made
        return

    def work():
        try:
            for name in pg.scripts():
                cfg = setup(name)
                if cfg and now.strftime("%H:%M") >= cfg["at"] and not _path(name, now.date()).exists():
                    build(name, now=now)
        finally:
            _lock.release()

    threading.Thread(target=work, daemon=True).start()
