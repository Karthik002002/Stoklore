"""Autopilot's side effects: the screen, the bar cache, the engine, the VM, Telegram, the clock.

Every decision is made in app/core/autopilot.py; this module fetches what those functions need and
stores what they return. Two halves a day, each run once per Autopilot per trading day:

  morning (at schedule.pick, before 09:00)  pick (screen or watchlist) + check -> hand over to the VM
  evening (at schedule.summary)              collect the VM's report -> shadow backtest -> summary

`tick()` is called from the workflow scheduler's minute loop (app/services/jobs.py). A step that
has an entry in the day's `steps` - even a failed one - is not retried by the clock; the page's
"Run again" does that on purpose. A server asleep at 08:30 catches up when it wakes, but a hand-over
after 09:00 is skipped (the engine has started by then) and says so.
"""
import csv
import gzip
import io
import subprocess
import threading
import traceback
from datetime import datetime, time, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

from fastapi import HTTPException

from app.core import alerts, bhavcopy, db, dhan_orders, minute_data, scraper, trade_costs
from app.core import autopilot as ap

IST = ZoneInfo("Asia/Kolkata")
#: Days of bhavcopy the turnover floor averages over.
TURNOVER_DAYS = 20
#: The engine's per-strategy folder on the VM; algo@.service reads autopilot.env from it.
VM_ROOT = "/var/lib/algo"

_running = set()  # (autopilot id, half) in flight - the minute tick must not start a second one
_lock = threading.Lock()


def _now():
    return datetime.now(IST)


def _setting(key):
    from app.routers import engine
    return engine._setting(key)


# --- morning ----------------------------------------------------------------------------------------


def _turnover():
    days = bhavcopy.cached_days()[-TURNOVER_DAYS:]
    rows = []
    for d in days:  # the cache's own rows: symbol, o, h, l, c, volume, traded value
        try:
            text = gzip.decompress(bhavcopy._path(d).read_bytes()).decode()
        except OSError:
            continue
        rows.append([(r[0], *map(float, r[1:5]), int(r[5]), float(r[6])) for r in csv.reader(io.StringIO(text))])
    return ap.turnover_stats(rows)


def source_rows(cfg):
    """The day's candidate rows from the Autopilot's source, in the source's own order:
    {name, total, truncated, rows: [{symbol, name, ...}]}. A screen is re-run on screener.in; a
    watchlist is read as it stands this morning, merged with any others picked and the hand-picked
    stocks. Raises on a screen that can't be fetched, or when every list picked is gone and there are
    no hand-picked stocks; a deleted list among others is skipped and named."""
    if cfg.get("source") == "watchlist":
        names = cfg.get("watchlists") or ([cfg["watchlist"]] if cfg.get("watchlist") else [])
        symbols = cfg.get("symbols") or []
        have = set(db.list_watchlist_names())
        gone = [n for n in names if n not in have]
        lists = [(n, db.watchlist_symbols(n)) for n in names if n in have]
        if not lists and not symbols:
            raise ValueError(f"no watchlist called “{gone[0]}” any more" if gone else "no watchlists or stocks picked")
        syms = ap.merge_lists(lists, symbols)
        label = " + ".join([n for n, _ in lists] + ([f"{len(symbols)} picked"] if symbols else []))
        if gone:
            label += f" (gone: {', '.join(gone)})"
        return {"name": label, "total": len(syms), "truncated": False,
                "rows": [{"symbol": s, "name": None} for s in syms]}
    return scraper.get_screen(cfg["screen_url"], session_cookie=db.get_screener_cookie() or None)


def pick(row, day):
    """Pick + check: today's stocks from the source, filtered, ranked and capped. Saves the
    point-in-time universe either way; raises nothing - a failure is the step's note."""
    cfg, aid = row["config"], row["id"]
    db.set_autopilot_step(aid, day, "pick", "running")
    try:
        screen = source_rows(cfg)
    except Exception as e:  # noqa: BLE001 - login wall, network, removed screen/list: all just "didn't pick"
        db.set_autopilot_step(aid, day, "pick", "failed", str(e)[:300])
        return None
    kind = "watchlist" if cfg.get("source") == "watchlist" else "screen"
    db.set_autopilot_step(aid, day, "pick", "ok", f"{len(screen['rows'])} from {kind} “{screen.get('name') or kind}”"
                          + (" (first pages only)" if screen.get("truncated") else ""))

    db.set_autopilot_step(aid, day, "check", "running")
    needs_ids = cfg["mode"] != "backtest"
    nse = [r["symbol"] for r in screen["rows"] if r.get("symbol")]
    ids = {s: dhan_orders.security_id(s, day) for s in nse} if needs_ids else {}
    kept, dropped = ap.choose(screen["rows"], cfg["universe"], _turnover(), ids, needs_ids)
    db.save_autopilot_day(aid, day, config_id=db.latest_autopilot_config_id(aid),
                          screen={"name": screen.get("name"), "kind": kind, "total": screen.get("total"), "fetched": len(screen["rows"])},
                          universe=kept, dropped=dropped)
    status = "ok" if kept else "failed"
    db.set_autopilot_step(aid, day, "check", status, f"{len(kept)} kept, {len(dropped)} dropped")
    return kept if kept else None


def _ssh_write(path, text):
    vps = _setting("engine_vps")
    res = subprocess.run(
        ["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=10", vps,
         f"mkdir -p {Path(path).parent} && cat > {path}.tmp && mv {path}.tmp {path}"],
        input=text, capture_output=True, text=True, timeout=60,
    )
    if res.returncode:
        raise RuntimeError(res.stderr.strip() or "ssh failed")


def _env_path(cfg):
    return f"{VM_ROOT}/{cfg['strategy']}/autopilot.env"


def handover(row, day, kept, now=None):
    """Writes today's override file to the VM. Skipped (with the reason) in backtest mode, without a
    VM, or once the engine's 09:05 start is too close. A failure leaves yesterday's file in place -
    the engine trades yesterday's list rather than nothing, and the day says so."""
    cfg, aid = row["config"], row["id"]
    now = now or _now()
    if cfg["mode"] == "backtest":
        return db.set_autopilot_step(aid, day, "handover", "skipped", "backtest only - nothing sent to the VM")
    if not _setting("engine_vps"):
        return db.set_autopilot_step(aid, day, "handover", "skipped", "no VM set (Settings › Algo engine)")
    if now.date() == day and now.time() >= ap.HANDOVER_BY:
        return db.set_autopilot_step(aid, day, "handover", "skipped", "too late - the engine starts at 09:05")
    if not kept:
        return db.set_autopilot_step(aid, day, "handover", "skipped", "no stocks to hand over")
    try:
        _ssh_write(_env_path(cfg), ap.engine_env(cfg, kept))
    except Exception as e:  # noqa: BLE001
        return db.set_autopilot_step(aid, day, "handover", "failed", f"{e} - the VM keeps yesterday's list"[:300])
    n = sum(1 for k in kept if k.get("security_id"))
    db.set_autopilot_step(aid, day, "handover", "ok", f"{n} stocks, {cfg['mode']}")


def stand_down(cfg):
    """An empty list on the VM - for a paused Autopilot, so the 09:05 start trades nothing instead
    of the last list it was handed. Best effort: no VM, nothing to stand down."""
    if cfg["mode"] == "backtest" or not _setting("engine_vps"):
        return None
    try:
        _ssh_write(_env_path(cfg), ap.engine_env({**cfg, "mode": "paper"}, []))
        return None
    except Exception as e:  # noqa: BLE001
        return str(e)


def morning(row, day, now=None):
    kept = pick(row, day)
    handover(row, day, kept, now)


# --- evening ----------------------------------------------------------------------------------------


def collect(row, day):
    """The engine's own report for the day (paper or live), synced from the VM."""
    from app.routers import engine

    cfg, aid = row["config"], row["id"]
    if cfg["mode"] == "backtest":
        return db.set_autopilot_step(aid, day, "collect", "skipped", "backtest only")
    if not _setting("engine_vps"):
        return db.set_autopilot_step(aid, day, "collect", "skipped", "no VM set")
    try:
        engine.engine_live_sync()
    except HTTPException as e:
        return db.set_autopilot_step(aid, day, "collect", "failed", str(e.detail)[:300])
    name = f"{cfg['strategy']}-{'live' if cfg['mode'] == 'live' else 'paper'}-{day.isoformat()}.json"
    path = engine._runs(engine._root())[1] / name
    if not path.exists():
        return db.set_autopilot_step(aid, day, "collect", "failed", f"no {name} on the VM - did the engine run?")
    # live fills already are what the market gave, slippage included
    nums = ap.day_numbers(engine._load(path), 0 if cfg["mode"] == "live" else ap.slippage(cfg))
    db.save_autopilot_day(aid, day, paper=nums, paper_report=name)
    db.set_autopilot_step(aid, day, "collect", "ok", f"{nums['trades']} trades")


def _day_config(row, today):
    """The config that picked the day's stocks. A later re-run must use it, not today's: otherwise an
    old day's result would be credited to a version that never made it."""
    if today.get("config_id") in (None, db.latest_autopilot_config_id(row["id"])):
        return row["config"]
    return next((h["config"] for h in db.autopilot_history(row["id"]) if h["id"] == today["config_id"]), row["config"])


def no_bars(day_row):
    """ap.no_bars for a stored day, read from its run file (engine._row caches by mtime)."""
    from app.routers import engine

    if not day_row.get("backtest_run"):
        return []
    try:
        run = engine._row(engine._path(day_row["backtest_run"]))
    except (HTTPException, OSError, ValueError):  # the run was deleted or the engine folder moved
        return []
    return ap.no_bars(day_row["day"], [k["symbol"] for k in day_row.get("universe") or []], run)


def with_alerts(day_row):
    """A stored day plus what the page shows on top of it: the stocks without bars and the problems."""
    missing = no_bars(day_row)
    symbols = [k["symbol"] for k in day_row.get("universe") or []]
    return {**day_row, "no_bars": missing, "alerts": ap.day_alerts(day_row.get("steps"), symbols, missing)}


def backtest(row, day):
    """Today's list on today's bars, warmed up on the week before. The number paper is compared to."""
    from app.routers import engine
    from app.schemas import BarRange, EngineBacktestRequest

    aid = row["id"]
    today = db.get_autopilot_day(aid, day) or {}
    cfg = _day_config(row, today)
    symbols = [k["symbol"] for k in (today.get("universe") or [])]
    if not symbols:
        return db.set_autopilot_step(aid, day, "backtest", "skipped", "no stocks picked today")
    db.set_autopilot_step(aid, day, "backtest", "running", f"{len(symbols)} stocks")
    errors = []
    for s in symbols:
        try:
            minute_data.refresh(s)
        except Exception as e:  # noqa: BLE001 - a stale cache backtests on what it has; the note says so
            errors.append(f"{s}: {e}")
    req = EngineBacktestRequest(
        strategy=cfg["strategy"], symbols=symbols, interval=cfg["interval"],
        params={k: [float(v)] for k, v in cfg["params"].items()}, slippage_bps=ap.slippage(cfg),
        label=f"Autopilot · {row['config']['name']} · {day.isoformat()}",
        range=BarRange(mode="dates", start=ap.warmup_start(day).isoformat(), end=day.isoformat()),
        trade_from=ap.trading_window_start(day),
    )
    try:
        out = engine.run_backtest(req)
    except HTTPException as e:
        return db.set_autopilot_step(aid, day, "backtest", "failed", str(e.detail)[:300])
    except Exception as e:  # noqa: BLE001
        return db.set_autopilot_step(aid, day, "backtest", "failed", str(e)[:300])
    run = out["runs"][0]
    report = engine._load(engine._path(run["id"]))
    db.save_autopilot_day(aid, day, backtest=ap.day_numbers(report), backtest_run=run["id"])
    missing = ap.no_bars(day, symbols, report)
    note = f"run {run['id']}" + (f", no bars for {', '.join(missing)}" if missing else "")
    if missing and errors:
        note += f" ({errors[0]})"
    db.set_autopilot_step(aid, day, "backtest", "ok", note[:300])


def _closes(name, day):
    data = scraper.get_index_chart(name, "6mo") or {}
    out = []
    for b in data.get("bars", []):
        d = datetime.utcfromtimestamp(b["time"]).date()  # IST wall-clock encoded as UTC
        if d <= day:
            out.append((d, b["close"]))
    return out


def regime(day):
    try:
        nifty = _closes("NIFTY", day)
    except Exception:  # noqa: BLE001
        nifty = []
    try:
        vix = _closes("INDIAVIX", day)
        vix = vix[-1][1] if vix and vix[-1][0] == day else None
    except Exception:  # noqa: BLE001
        vix = None
    if nifty and nifty[-1][0] != day:
        nifty = []  # Yahoo hasn't the day yet; no tag beats yesterday's tag
    return ap.regime(nifty, vix)


def summary(row, day):
    cfg, aid = row["config"], row["id"]
    reg = regime(day)
    today = db.get_autopilot_day(aid, day) or {}
    nums, source = (today.get("paper"), cfg["mode"]) if today.get("paper") else (today.get("backtest"), "backtest")
    line = ap.summary_line(day, nums, reg, source)
    lines = [f"Autopilot · {cfg['name']}", line]
    if nums and nums["trades"]:
        lines.append(f"Before costs {ap.money(nums['net'] + nums['costs'])}, costs ₹{nums['costs']:,.0f}, after costs {ap.money(nums['net'])}.")
    if today.get("paper") and today.get("backtest"):
        gap = today["paper"]["net"] - today["backtest"]["net"]
        lines.append(f"Backtest of the same list: {ap.money(today['backtest']['net'])} (gap {ap.money(gap)}).")
    failed = [k for k, v in (today.get("steps") or {}).items() if v.get("status") == "failed"]
    if failed:
        lines.append("Failed: " + ", ".join(failed) + " - see the Log tab.")
    missing = no_bars(today)
    if missing:
        lines.append(f"Not tested, no bars for the day: {', '.join(missing)}.")

    rv = ap.review(list(reversed(db.list_autopilot_days(aid))))
    if ap.should_pause(cfg, rv):
        reason = f"drawdown ₹{rv['current_drawdown']:,.0f} passed the ₹{float(cfg['risk']['auto_pause_dd']):,.0f} limit"
        db.set_autopilot_paused(aid, True, reason)
        err = stand_down(cfg)
        lines.append(f"Paused: {reason}." + (f" Couldn't clear the VM's list: {err}" if err else ""))

    text = "\n".join(lines)
    db.save_autopilot_day(aid, day, regime=reg, summary=text)
    alerts.record("autopilot", text, meta={"autopilot_id": aid, "day": day.isoformat()})
    want = cfg["notify"]["telegram"]
    if want == "summary" or (want == "failures" and (failed or missing or "Paused" in text)):
        from app.services import workflow_notify
        err = workflow_notify.send_telegram(text)
        if err and "isn't set up" in err:
            return db.set_autopilot_step(aid, day, "summary", "ok", "saved on the day's page (Telegram isn't set up)")
        return db.set_autopilot_step(aid, day, "summary", "ok", f"Telegram: {err}" if err else "sent to Telegram")
    db.set_autopilot_step(aid, day, "summary", "ok", "saved (Telegram off)")


def evening(row, day):
    """Each step on its own: a VM that can't be reached must not cost the day its summary."""
    for name, step in (("collect", collect), ("backtest", backtest), ("summary", summary)):
        try:
            step(row, day)
        except Exception as e:  # noqa: BLE001
            traceback.print_exc()
            db.set_autopilot_step(row["id"], day, name, "failed", str(getattr(e, "detail", None) or e)[:300])


def all_trades(autopilot_id):
    """Every day's trades, oldest first, each ending in its own cost: the VM's where it traded, else
    the backtest's. A day whose run was deleted is left out."""
    from app.routers import engine

    out = []
    for d in reversed(db.list_autopilot_days(autopilot_id)):
        run = (d.get("paper_report") or "").removesuffix(".json") or d.get("backtest_run")
        if not run:
            continue
        try:
            report = engine._load(engine._path(run))
        except (HTTPException, OSError, ValueError):
            continue
        slip = 0 if report.get("source") == "live" else report.get("slippage_bps", trade_costs.SLIPPAGE_BPS)
        out += [t if len(t) > 7 else [*t, round(trade_costs.trade_cost(t, slip), 4)] for t in report.get("trades") or []]
    return out


# --- the clock --------------------------------------------------------------------------------------


def _spawn(row, half, day, fn):
    key = (row["id"], half)
    with _lock:
        if key in _running:
            return False
        _running.add(key)

    def go():
        try:
            fn(row, day)
        finally:
            with _lock:
                _running.discard(key)

    threading.Thread(target=go, daemon=True, name=f"autopilot-{row['id']}-{half}").start()
    return True


def running(autopilot_id):
    with _lock:
        return sorted(h for a, h in _running if a == autopilot_id)


def run_now(row, half, day):
    """The page's "Run again": re-runs a half for a day whatever its steps say."""
    return _spawn(row, half, day, morning if half == "morning" else evening)


def tick(now=None):
    """Called every minute. Starts whatever half is due for each active Autopilot."""
    from app.services import workflow_triggers

    now = now or _now()
    day = now.date()
    if not workflow_triggers.is_trading_day(day, workflow_triggers.trading_holidays()):
        return
    for row in db.list_autopilots():
        if row["paused"]:
            continue
        cfg = row["config"]
        steps = (db.get_autopilot_day(row["id"], day) or {}).get("steps") or {}
        if ap.due(now, cfg["schedule"]["pick"], "pick" in steps):
            _spawn(row, "morning", day, morning)
        elif ap.due(now, cfg["schedule"]["summary"], "collect" in steps):
            _spawn(row, "evening", day, evening)


def next_runs(cfg, now=None):
    """The next pick and summary times, for the list page."""
    from app.services import workflow_triggers

    now = now or _now()
    holidays = workflow_triggers.trading_holidays()
    out = {}
    for half, at in (("pick", cfg["schedule"]["pick"]), ("summary", cfg["schedule"]["summary"])):
        h, m = (int(x) for x in at.split(":"))
        d = now.date()
        while True:
            when = datetime.combine(d, time(h, m), IST)
            if when > now and workflow_triggers.is_trading_day(d, holidays):
                break
            d += timedelta(days=1)
        out[half] = when.isoformat()
    return out


def last_trading_day(now=None):
    """Today if it is one, else the trading day before - what a manual run means by "today"."""
    from app.services import workflow_triggers

    d = (now or _now()).date()
    holidays = workflow_triggers.trading_holidays()
    while not workflow_triggers.is_trading_day(d, holidays):
        d -= timedelta(days=1)
    return d

