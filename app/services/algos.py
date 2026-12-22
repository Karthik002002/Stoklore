"""Runs the C++ engine's strategies on this machine, on live prices with pretend money (/algos).

Each strategy is a process of its own, `build/live` from the engine folder, so it carries on when the API
restarts. Everything about it is in <engine folder>/runs/local/<strategy>/:

    settings.json  what it was last started with       warm.csv     past bars it warms up on
    status.json    P&L and positions, every second     algo.state   the engine's own book, for a restart
    log.txt        today's log                         pause        exists = no new positions
    lock, pid      held for exactly as long as it runs
    auto           exists = start it every trading day  stopped      the day you pressed stop
    tries.json     {"day", "auto", "crash"}: how often the scheduler started it today
    levels         "SYM stop target" lines from the phone; the engine closes a position at either
<engine folder>/runs/local/actions.jsonl: what you did from the phone and what the scheduler did, for Activity.

Auto start (tick(), every 30 s from start_scheduler()): from 09:05 to 14:30 on a trading day, each algo with
`auto` starts with its last settings; one that crashed today starts again until 15:10, at most 3 times a day.
Never one you stopped, one its loss limit halted, or one that finished. While any has `auto`, the Mac is
kept awake (caffeinate) from 08:50 to 15:35.

PAPER ONLY: launch() hands the engine PAPER=1 in an environment built from nothing, and no request
field, setting or variable of ours can change that. Real orders would need a change to this file.
"""
import base64
import fcntl
import json
import os
import re
import signal
import subprocess
import sys
import threading
import time as clock
from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo

from app.core import db, dhan_orders, minute_data, scraper, trade_costs
from app.services import workflow_triggers

IST = ZoneInfo("Asia/Kolkata")
SQUARE_OFF, CLOSE = time(15, 15), time(15, 30)  # the engine's own, src/live.cpp
SECONDS = {"1m": 60, "5m": 300, "15m": 900, "1H": 3600}
MAX_RUNNING = 4  # Dhan allows five price connections per account
WARM_DAYS = 60
AUTO_FROM, AUTO_UNTIL, RESTART_UNTIL = time(9, 5), time(14, 30), time(15, 10)
AWAKE_FROM, AWAKE_UNTIL = time(8, 50), time(15, 35)
MAX_TRIES = 3  # a day, for each of auto start and crash restart
_prep = {}  # strategy -> {"step", "error"}: getting ready, or why that failed
_awake_proc = None  # the day's caffeinate, while any algo starts by itself
_guard = threading.Lock()


def _now():
    return datetime.now(IST)


def _root():
    from app.routers import engine

    return engine._root()


def _dir(strategy):
    return _root() / "runs" / "local" / strategy


def _read(path):
    try:
        return json.loads(path.read_text())
    except (FileNotFoundError, ValueError):
        return None


def _write(path, text):
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(text)
    tmp.replace(path)


def _lock(folder):
    """The strategy's lock, or None while it runs: its process inherits the lock, so it is held for
    exactly as long as that lives, however it ends."""
    folder.mkdir(parents=True, exist_ok=True)
    f = open(folder / "lock", "w")
    try:
        fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
        return f
    except BlockingIOError:
        f.close()
        return None


def _alive(folder):
    if not (folder / "lock").exists():
        return False
    if f := _lock(folder):
        f.close()
    return f is None


def _book(folder):
    """What the engine saved today: {"halted", "held": [symbols]}, or None. First line: day cash orders
    halted; then one line per open position, and lines starting with "="."""
    try:
        head, *rest = (folder / "algo.state").read_text().splitlines()
        day, _, _, halted = head.split()[:4]
    except (FileNotFoundError, ValueError):
        return None
    if int(day) != _now().date().toordinal() - datetime(1970, 1, 1).toordinal():
        return None
    return {"halted": halted == "1", "held": [r.split()[0] for r in rest if r.strip() and not r.startswith("=")]}


def token():
    """Today's Dhan login: {"set", "until" (ISO) or None when the token doesn't say}."""
    creds = db.get_dhan_credentials()
    until = None
    if creds:
        try:
            part = creds["access_token"].split(".")[1]
            exp = json.loads(base64.urlsafe_b64decode(part + "=" * (-len(part) % 4)))["exp"]
            until = datetime.fromtimestamp(exp, IST).isoformat()
        except (IndexError, KeyError, ValueError, TypeError):
            pass
    return {"set": bool(creds), "until": until}


def dhan_ok(now=None):
    """A Dhan login that is good for at least a minute more. Without one the algos still paper trade, on the
    free quotes the rest of the app uses (see _free_feed)."""
    t = token()
    return t["set"] and not (t["until"] and datetime.fromisoformat(t["until"]) <= (now or _now()) + timedelta(minutes=1))


FREE_EVERY = 5  # seconds between rounds of free quotes


def _free_feed(folder, ids, pid):
    """Feeds the engine (QUOTES_FILE) the free price of each stock every FREE_EVERY seconds while it runs.
    ponytail: polling, so a stop or target fills up to ~5 s late and bars have no volume; renew the Dhan
    login for the tick feed."""
    path, tmp = folder / "quotes", folder / "quotes.tmp"
    while True:
        try:
            os.kill(pid, 0)
        except OSError:
            return
        lines = []
        for s, i in ids.items():
            try:
                px = scraper.get_price(s)["price"]
            except Exception:  # noqa: BLE001 - one dead quote skips that stock this round
                px = None
            if px:
                lines.append(f"{i} {px:.10g} 0\n")
        if lines:
            tmp.write_text("".join(lines))
            tmp.replace(path)  # whole rounds only: the engine never reads half a file
        clock.sleep(FREE_EVERY)


def closed_why(now=None):
    """Why nothing can start right now, or None."""
    now = now or _now()
    if not workflow_triggers.is_trading_day(now.date(), workflow_triggers.trading_holidays()):
        return "The market is closed today"
    if now.time() >= SQUARE_OFF:
        return "Too late for today: everything is closed at 15:15"
    return None


def _why_not(strategy, req, folder):
    if why := closed_why():
        return why
    book = _book(folder)
    if book and book["halted"]:
        return "It was stopped for today. It can start again on the next trading day"
    if book and (gone := sorted(set(book["held"]) - set(req["symbols"]))):
        return f"It still holds {', '.join(gone)} from earlier today: keep that in the list"
    ready = sum(bool(p["step"]) for p in list(_prep.values()))  # on their way, when several start at once
    if sum(_alive(p) for p in folder.parent.glob("*/")) + ready >= MAX_RUNNING:
        return f"At most {MAX_RUNNING} at once"
    return None


def start(strategy, req):
    """Checks, then gets past prices and starts the engine on a thread: the first time a stock is used
    its history takes a while. `state()` shows how far it is."""
    from app.routers import engine

    root = _root()
    if not (root / "build" / "live").exists():
        raise ValueError(f"The engine isn't built: run `make` in {root}")
    req = {**req, "symbols": engine._check(root, strategy, req["symbols"], req["interval"])}
    folder = _dir(strategy)
    with _guard:
        if _alive(folder) or (_prep.get(strategy) or {}).get("step"):
            raise BlockingIOError("It is running already")
        if why := _why_not(strategy, req, folder):
            raise ValueError(why)
        me = _prep[strategy] = {"step": "Getting ready", "error": None}
    threading.Thread(target=_prepare, args=(strategy, req, folder, me), daemon=True, name=f"algo-{strategy}").start()


def save(strategy, req):
    """New settings without starting: for the next start or auto start, also after it was stopped for today.
    Today's day stays on them, so what ran today keeps showing as today's."""
    from app.routers import engine

    req = {**req, "symbols": engine._check(_root(), strategy, req["symbols"], req["interval"])}
    folder = _dir(strategy)
    with _guard:
        if _alive(folder) or (_prep.get(strategy) or {}).get("step"):
            raise BlockingIOError("It is running: its settings are fixed until it stops")
        folder.mkdir(parents=True, exist_ok=True)
        old = _read(folder / "settings.json") or {}
        _write(folder / "settings.json", json.dumps({**req, "day": old.get("day", "")}))


def _prepare(strategy, req, folder, me):
    try:
        rows, ids, day = [], {}, _now().date()
        for i, s in enumerate(req["symbols"], 1):
            if _prep.get(strategy) is not me:
                return  # stopped while getting ready
            me["step"] = f"Getting past prices: {s} ({i} of {len(req['symbols'])})"
            ids[s] = dhan_orders.security_id(s)
            if not ids[s]:
                raise ValueError(f"Dhan has no NSE stock called {s}")
            try:
                minute_data.refresh(s)
            except Exception:  # noqa: BLE001 - a feed that is down; the age check below decides
                pass
            bars = minute_data.get_minute_bars(s, req["interval"], limit=None, start=(day - timedelta(days=WARM_DAYS)).isoformat())["bars"]
            if not bars or (day - datetime.fromisoformat(bars[-1]["date"]).date()).days > 7:
                raise ValueError(f"No recent past prices for {s}, so its indicators would be wrong. Try again, or leave it out")
            rows += [(b["time"], s, b["open"], b["high"], b["low"], b["close"], int(b["volume"] or 0)) for b in bars]
        rows.sort(key=lambda r: r[:2])
        with _guard:
            if _prep.get(strategy) is not me:
                return
            launch(strategy, req, folder, ids, rows)
            _prep.pop(strategy)
    except Exception as e:  # noqa: BLE001 - shown on the page; nobody is waiting for this thread
        me.update(step=None, error=str(getattr(e, "detail", e))[:300])


def launch(strategy, req, folder, ids, rows):
    creds, root, today = db.get_dhan_credentials(), _root(), _now().date().isoformat()
    lock = _lock(folder)
    if not lock:
        raise BlockingIOError("It is running already")
    with lock:
        again = (_read(folder / "settings.json") or {}).get("day") == today
        if not again:  # a pause and the levels last for the day, also across a restart
            (folder / "pause").unlink(missing_ok=True)
            (folder / "levels").unlink(missing_ok=True)
        (folder / "status.json").unlink(missing_ok=True)
        _write(folder / "warm.csv", "".join(f"{s},{t},{o},{h},{l},{c},{v}\n" for t, s, o, h, l, c, v in rows))
        _write(folder / "settings.json", json.dumps({**req, "day": today}))
        params = {"cost_bps": round(trade_costs.flat_bps(trade_costs.SLIPPAGE_BPS), 2), **req["params"]}
        free = not dhan_ok()
        (folder / "quotes").unlink(missing_ok=True)
        (folder / "free").touch() if free else (folder / "free").unlink(missing_ok=True)  # which feed, for the phone
        env = {
            "PAPER": "1",
            **({"QUOTES_FILE": str(folder / "quotes")} if free else
               {"DHAN_CLIENT_ID": creds["client_id"], "DHAN_ACCESS_TOKEN": creds["access_token"]}),
            "SYMBOLS": ",".join(f"{s}:{i}" for s, i in ids.items()),
            "BAR_SECONDS": str(SECONDS[req["interval"]]),
            "MAX_LOSS": f"{req['max_loss']:g}",
            "MAX_QTY": str(req["max_qty"]),
            "MAX_ORDERS": str(req["max_orders"]),
            "STATE_FILE": str(folder / "algo.state"),
            "STATUS_FILE": str(folder / "status.json"),
            "PAUSE_FILE": str(folder / "pause"),
            "LEVELS_FILE": str(folder / "levels"),
            "WARM_FILE": str(folder / "warm.csv"),
            # beside the server's reports, so the day is on /engine too, but never under their names
            "REPORT_DIR": str(root / "runs" / "live"),
            "REPORT_NAME": f"local-{strategy}",
        }
        with open(folder / "log.txt", "a" if again else "w") as log:
            p = subprocess.Popen(
                [str(root / "build" / "live"), strategy, *(f"{k}={v:.10g}" for k, v in sorted(params.items()))],
                cwd=folder, env=env, stdin=subprocess.DEVNULL, stdout=log, stderr=log,
                start_new_session=True, pass_fds=(lock.fileno(),),
            )
        _write(folder / "pid", str(p.pid))
    threading.Thread(target=p.wait, daemon=True).start()  # reaps it
    if free:
        threading.Thread(target=_free_feed, args=(folder, ids, p.pid), daemon=True, name=f"prices-{strategy}").start()
    if sys.platform == "darwin":  # an asleep Mac gets no prices; lets go by itself when the engine ends
        subprocess.Popen(["caffeinate", "-i", "-s", "-w", str(p.pid)], stdin=subprocess.DEVNULL,
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)


def pause(strategy, on):
    folder = _dir(strategy)
    if not _alive(folder):
        raise ValueError("It isn't running")
    (folder / "pause").touch() if on else (folder / "pause").unlink(missing_ok=True)


def stop(strategy):
    """Closes every position and stops for the day (the engine does both on SIGTERM)."""
    folder = _dir(strategy)
    with _guard:
        if (_prep.get(strategy) or {}).get("step"):
            _prep.pop(strategy)
            _write(folder / "stopped", _now().date().isoformat())
            return
        if not _alive(folder):
            raise ValueError("It isn't running")
        _write(folder / "stopped", _now().date().isoformat())  # you stopped it: no auto start or restart today
        try:
            os.kill(int((folder / "pid").read_text()), signal.SIGTERM)
        except ProcessLookupError:
            pass  # it ended by itself just now


def _awake():
    """Every strategy running or getting ready."""
    running = {p.name for p in (_root() / "runs" / "local").glob("*/") if _alive(p)}
    return sorted(running | {s for s, p in list(_prep.items()) if p["step"]})


def every(fn, *args):
    """pause() or stop() for all of them; one that just ended by itself must not keep the rest running."""
    for s in _awake():
        try:
            fn(s, *args)
        except ValueError:
            pass


def battery():
    """This Mac's {"percent", "plugged"}, or None on a machine that can't say."""
    if sys.platform != "darwin":
        return None
    try:
        out = subprocess.run(["pmset", "-g", "batt"], capture_output=True, text=True, timeout=3).stdout
    except (OSError, subprocess.TimeoutExpired):
        return None
    m = re.search(r"(\d+)%", out)
    return m and {"percent": int(m[1]), "plugged": "'AC Power'" in out}


def sleep():
    """Puts this Mac to sleep. Nothing on the network can wake it again, so never under a running algo."""
    if sys.platform != "darwin":
        raise ValueError("Only a Mac can be put to sleep from here")
    if on := _awake():
        raise ValueError(f"Stop {', '.join(on)} first: asleep, the laptop can't close what they hold")
    t = threading.Timer(2, subprocess.run, [["pmset", "sleepnow"]])  # after the answer has left
    t.daemon = True
    t.start()


# ---- what happened, levels, charts, past days -----------------------------------------------------------
def note(who, what):
    """One line for Activity: who is "you" or "auto"."""
    try:
        path = _root() / "runs" / "local" / "actions.jsonl"
        path.parent.mkdir(parents=True, exist_ok=True)
        with open(path, "a") as f:
            f.write(json.dumps({"t": int(clock.time()) + 19800, "who": who, "what": what}) + "\n")
    except OSError:
        pass


def actions():
    """Today's notes, oldest first."""
    path = _root() / "runs" / "local" / "actions.jsonl"
    day = (int(clock.time()) + 19800) // 86400
    try:
        rows = [json.loads(x) for x in path.read_text().splitlines()[-500:] if x.strip()]
    except (FileNotFoundError, ValueError):
        return []
    return [r for r in rows if r.get("t", 0) // 86400 == day]


def _levels(folder):
    out = {}
    try:
        for line in (folder / "levels").read_text().splitlines():
            s, stop, target = line.split()
            out[s] = {"stop": float(stop) or None, "target": float(target) or None}
    except (FileNotFoundError, ValueError):
        pass
    return out


def set_levels(strategy, symbol, stop, target):
    """Stop and target for one open position; None clears one. The engine closes it at either."""
    folder = _dir(strategy)
    if not _alive(folder):
        raise ValueError("It isn't running")
    live = _read(folder / "status.json") or {}
    pos = next((p for p in live.get("positions", []) if p[0] == symbol), None)
    if not pos:
        raise ValueError(f"It doesn't hold {symbol} now")
    qty, last = pos[1], pos[3]
    if stop is not None and (stop <= 0 or (stop >= last if qty > 0 else stop <= last)):
        raise ValueError(f"The stop has to be {'below' if qty > 0 else 'above'} the price now ({last:g})")
    if target is not None and (target <= 0 or (target <= last if qty > 0 else target >= last)):
        raise ValueError(f"The target has to be {'above' if qty > 0 else 'below'} the price now ({last:g})")
    lv = _levels(folder)
    lv[symbol] = {"stop": stop, "target": target}
    _write(folder / "levels", "".join(f"{s} {v['stop'] or 0:g} {v['target'] or 0:g}\n" for s, v in lv.items() if v["stop"] or v["target"]))
    note("you", f"set {strategy}'s {symbol} stop {stop or 'none'}, target {target or 'none'}")


def bars(symbol, interval):
    """Today's candles for a position's chart (last trading day's when the market hasn't opened)."""
    try:
        minute_data.refresh(symbol)
    except Exception:  # noqa: BLE001 - a feed that is down: show what the cache has
        pass
    rows = minute_data.get_minute_bars(symbol, interval, limit=None, start=(_now().date() - timedelta(days=6)).isoformat())["bars"]
    if not rows:
        return []
    last = rows[-1]["date"]
    return [{"t": b["time"], "o": b["open"], "h": b["high"], "l": b["low"], "c": b["close"], "v": int(b["volume"] or 0)} for b in rows if b["date"] == last]


def history(days=7):
    """Finished trades of the past `days` days before today, from each day's saved report, newest first."""
    out, today = [], _now().date()
    for path in (_root() / "runs" / "live").glob("local-*-paper-*.json"):
        m = re.match(r"local-(.+)-paper-(\d{4}-\d{2}-\d{2})\.json$", path.name)
        if not m:
            continue
        d = datetime.fromisoformat(m[2]).date()
        if not (today - timedelta(days=days) <= d < today):
            continue
        for t in (_read(path) or {}).get("trades", []):
            out.append({"algo": m[1], "day": m[2], "sym": t[0], "at": t[1], "out": t[2], "qty": t[3], "pin": t[4], "pout": t[5], "pnl": t[6]})
    return sorted(out, key=lambda r: r["out"], reverse=True)


# ---- auto start, crash restart, staying awake -----------------------------------------------------------
def _tries(folder):
    t = _read(folder / "tries.json") or {}
    return t if t.get("day") == _now().date().isoformat() else {"day": _now().date().isoformat(), "auto": 0, "crash": 0}


def set_auto(strategy, on):
    folder = _dir(strategy)
    if on and not _read(folder / "settings.json"):
        raise ValueError("Start it once first, so it knows which stocks and limits to use")
    (folder / "auto").touch() if on else (folder / "auto").unlink(missing_ok=True)


def _next_close(now):
    """The close of the session an auto start would trade: today's until 15:30, else the next trading day's."""
    day, holidays = now.date(), workflow_triggers.trading_holidays()
    if now.time() >= CLOSE or not workflow_triggers.is_trading_day(day, holidays):
        day += timedelta(days=1)
        while not workflow_triggers.is_trading_day(day, holidays):
            day += timedelta(days=1)
    return datetime.combine(day, CLOSE, IST)


def auto_warning(now=None):
    """Why the next auto start would fail, or None."""
    now = now or _now()
    if not any((p / "auto").exists() for p in (_root() / "runs" / "local").glob("*/")):
        return None
    t = token()
    if not t["set"]:
        return "No Dhan login: auto start uses free prices, a few seconds behind. Add it in ⋯ › Dhan login for live ticks"
    close = _next_close(now)
    if t["until"] and datetime.fromisoformat(t["until"]) < close:
        return f"Your Dhan login ends before the close on {close:%a %d %b}: auto start will use free prices, a few seconds behind. Renew it after 15:30 for live ticks"
    return None


def _start_quietly(name, settings, kind, folder, tries):
    tries[kind] += 1
    _write(folder / "tries.json", json.dumps(tries))
    req = {k: v for k, v in settings.items() if k != "day"}
    try:
        start(name, req)
        note("auto", f"{'Restarted ' + name + ' after a crash' if kind == 'crash' else 'Auto start: ' + name}")
    except (ValueError, BlockingIOError) as e:
        _prep[name] = {"step": None, "error": f"Auto start: {e}"[:300]}


def tick(now=None):
    """One pass of the scheduler: auto starts, crash restarts, and the day's caffeinate."""
    now = now or _now()
    local = _root() / "runs" / "local"
    folders = [p for p in local.glob("*/")] if local.exists() else []
    autos = [p for p in folders if (p / "auto").exists()]
    _stay_awake(now, bool(autos) and workflow_triggers.is_trading_day(now.date(), workflow_triggers.trading_holidays()))
    if closed_why(now):
        return
    today, t = now.date().isoformat(), now.time()
    for folder in folders:
        name, settings = folder.name, _read(folder / "settings.json")
        if not settings or _alive(folder) or (_prep.get(name) or {}).get("step"):
            continue
        if (folder / "stopped").exists() and (folder / "stopped").read_text().strip() == today:
            continue
        book = _book(folder)
        if book and book["halted"]:
            continue  # stopped or its loss limit: done for the day
        tries = _tries(folder)
        if settings.get("day") == today:  # it ran today and isn't running now
            live = _read(folder / "status.json")
            if (live and live.get("done")) or t >= RESTART_UNTIL or tries["crash"] >= MAX_TRIES:
                continue
            _start_quietly(name, settings, "crash", folder, tries)
        elif (folder / "auto").exists() and AUTO_FROM <= t < AUTO_UNTIL and tries["auto"] < MAX_TRIES:
            _start_quietly(name, settings, "auto", folder, tries)


def _stay_awake(now, want):
    """Keeps the Mac awake (caffeinate -i -s, plugged in) until 15:35 on a day an algo starts by itself."""
    global _awake_proc
    running = _awake_proc is not None and _awake_proc.poll() is None
    if not want or sys.platform != "darwin" or not (AWAKE_FROM <= now.time() < AWAKE_UNTIL):
        if running and not want:
            _awake_proc.terminate()
        return
    if running:
        return
    secs = int((datetime.combine(now.date(), AWAKE_UNTIL, IST) - now).total_seconds())
    _awake_proc = subprocess.Popen(["caffeinate", "-i", "-s", "-t", str(max(secs, 60))], stdin=subprocess.DEVNULL,
                                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)


def staying_awake():
    return _awake_proc is not None and _awake_proc.poll() is None


def start_scheduler():
    def loop():
        while True:
            try:
                tick()
            except Exception:  # noqa: BLE001 - an engine folder not set yet, a disk hiccup: try again next pass
                pass
            clock.sleep(30)

    threading.Thread(target=loop, daemon=True, name="algos-auto").start()


def _one(name, defaults, log_lines):
    folder = _dir(name)
    prep = _prep.get(name)
    alive = _alive(folder)  # asked before reading: one that ends in between has written its last status
    settings, live = _read(folder / "settings.json"), _read(folder / "status.json")
    today = bool(settings) and settings["day"] == _now().date().isoformat()
    if prep and prep["step"]:
        status = "preparing"
    elif alive:
        status = "stopping" if live and live["why"] == "stop signal" else "running"
    elif not today:
        status, live = "off", None
    else:
        status = "done" if live and live["done"] else "crashed"
    log = []
    if today and (folder / "log.txt").exists():
        log = (folder / "log.txt").read_text(errors="replace").splitlines()[-log_lines:]
    tries = _tries(folder)
    return {"strategy": name, "defaults": defaults, "status": status, "step": prep and prep["step"],
            "auto": (folder / "auto").exists(), "restarts": tries["crash"], "levels": _levels(folder), "free": (folder / "free").exists(),
            "gave_up": status == "crashed" and tries["crash"] >= MAX_TRIES,
            "error": prep and prep["error"], "settings": settings, "live": live, "log": log,
            "pausing": alive and (folder / "pause").exists()}


def state(log_lines=40):
    from app.routers import engine

    now = _now()
    return {
        "now": int(clock.time()) + 19800,
        "open": closed_why(now) is None and now.time() >= time(9, 15),
        "closed": closed_why(now),
        "token": token(),
        "battery": battery(),
        "auto_warning": auto_warning(now),
        "awake": staying_awake(),
        "actions": actions(),
        "algos": [_one(s["name"], s["params"], log_lines) for s in engine._engine(_root(), "--list")],
    }
