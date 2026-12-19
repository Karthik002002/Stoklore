"""Runs an Autopilot's tuning runs: bars in, one engine sweep (two when days are kept back), a file out.

Like every engine run the result is a file, <engine folder>/runs/autopilot/<autopilot id>/<id>.json,
never a database row. It is written once as "running" and again when finished; a file still saying
"running" that no thread here owns was cut off by a restart. One run works at a time: a sweep
already uses every core.
"""
import json
import secrets
import tempfile
import threading
import time
import traceback
from datetime import date, datetime, timedelta, timezone

from fastapi import HTTPException

from app.core import autopilot as ap
from app.core import autopilot_tune as tune
from app.core import autotune, minute_data, trade_costs
from app.services import autopilot as svc

#: Sessions are complete after this (IST); before it, today is left out.
DAY_DONE = ap.EARLIEST_SUMMARY
#: Calendar days loaded ahead of the test so the slowest averages are warm on its first bar.
WARMUP_DAYS = 45

_live = {}  # run id -> what it is doing now
_turn = threading.Lock()
_heads = {}  # path -> (mtime, the run without its rows)


def _engine():
    from app.routers import engine
    return engine


def _folder(autopilot_id):
    return _engine()._root() / "runs" / "autopilot" / str(int(autopilot_id))


def _save(path, report):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(report))
    tmp.replace(path)  # the page polls this file


def _status(report):
    if report["status"] == "running":
        stage = _live.get(report["id"])
        if not stage:
            return {**report, "status": "failed", "error": "Stopped when the server restarted. Run it again."}
        return {**report, "stage": stage}
    return report


def setup(cfg):
    """What the form starts from: the strategy's params at the Autopilot's values, and the limits."""
    e = _engine()
    strategy = next((s for s in e._engine(e._root(), "--list") if s["name"] == cfg["strategy"]), None)
    if not strategy:
        raise HTTPException(422, f"The engine has no strategy '{cfg['strategy']}'")
    params = {**strategy["params"], **cfg["params"]}
    fixed = {"max_open": cfg["risk"]["max_positions"]} if params.pop("max_open", None) is not None else {}
    return {"strategy": cfg["strategy"], "interval": cfg["interval"], "slippage_bps": ap.slippage(cfg), "params": params,
            "fixed": fixed, "rules": tune.rules(params), "limit": tune.LIMIT}


def stocks(cfg):
    """The stocks the Autopilot would pick now, without saving a pick."""
    rows = svc.source_rows(cfg)["rows"]
    kept, dropped = ap.choose(rows, cfg["universe"], svc._turnover(), {}, False)
    return {"symbols": [k["symbol"] for k in kept], "dropped": len(dropped)}


def list_runs(autopilot_id):
    out = []
    for p in _folder(autopilot_id).glob("tn-*.json"):
        mtime = p.stat().st_mtime
        hit = _heads.get(p)
        if not hit or hit[0] != mtime:
            d = json.loads(p.read_text())
            rows = d.pop("rows", [])
            now = next((i for i, r in enumerate(rows) if r["now"]), None)
            d.update(count=len(rows), best=rows[0] if rows else None, now=rows[now] if now is not None else None,
                     now_rank=None if now is None else now + 1)
            hit = _heads[p] = (mtime, d)
        out.append(_status(hit[1]))
    return sorted(out, key=lambda r: r["created"], reverse=True)


def _path(autopilot_id, run_id):
    path = _folder(autopilot_id) / f"{run_id}.json"
    if not _engine().SAFE_ID.match(run_id) or not run_id.startswith("tn-") or not path.exists():
        raise HTTPException(404, f"No tuning run '{run_id}'")
    return path


def get(autopilot_id, run_id):
    return _status(json.loads(_path(autopilot_id, run_id).read_text()))


def delete(autopilot_id, run_id):
    path = _path(autopilot_id, run_id)
    if run_id in _live:
        raise HTTPException(409, "It is still running")
    path.unlink()
    _heads.pop(path, None)


def start(row, name, values, combine, days, hold, symbols):
    """Checks the request (raising 4xx), saves it as running and works it on its own thread."""
    e, cfg = _engine(), row["config"]
    have = setup(cfg)
    try:
        values = tune.validate(values, have["params"], combine, days, hold)
    except ValueError as err:
        raise HTTPException(422, str(err)) from err
    symbols = e._check(e._root(), cfg["strategy"], symbols, cfg["interval"])
    if len(symbols) > 50:
        raise HTTPException(422, "keep it to 50 stocks")
    report = {
        "id": f"tn-{time.strftime('%Y%m%d-%H%M%S')}-{secrets.token_hex(2)}", "autopilot_id": row["id"],
        "created": datetime.now(timezone.utc).isoformat(), "status": "running", "error": None,
        "name": name.strip() or "Tuning run", "strategy": cfg["strategy"], "interval": cfg["interval"],
        "slippage_bps": ap.slippage(cfg), "symbols": symbols, "combine": combine, "days": days, "hold": hold,
        "values": values, "current": have["params"], "fixed": have["fixed"],
    }
    path = _folder(row["id"]) / f"{report['id']}.json"
    _live[report["id"]] = "Waiting for the run before it"
    try:
        _save(path, report)
        threading.Thread(target=_work, args=(path, report), daemon=True, name=report["id"]).start()
    except Exception:
        _live.pop(report["id"], None)
        raise
    return _status(report)


def _work(path, report):
    try:
        with _turn:
            report = {**report, **run(report, lambda s: _live.__setitem__(report["id"], s)), "status": "done"}
    except Exception as err:  # noqa: BLE001 - whatever went wrong, the page has to say so
        if not isinstance(err, (HTTPException, ValueError)):
            traceback.print_exc()
        report = {**report, "status": "failed", "error": str(getattr(err, "detail", None) or err)[:500]}
    try:
        _save(path, report)
    finally:
        _live.pop(report["id"], None)


def last_done_day():
    now = svc._now()
    return svc.last_trading_day(now if now.time() >= DAY_DONE else now - timedelta(days=1))


def _bars(symbols, interval, start, end, stage):
    """Every stock's bars up to `end`. One whose cache stops short is topped up once; if it still
    does, it runs on what it has and is named in `stale`."""
    e = _engine()
    got, coverage, skipped, stale = {}, {}, [], []
    for i, s in enumerate(symbols, 1):
        stage(f"Loading bars, stock {i} of {len(symbols)}")
        g, c, skip = e._stock_bars([s], interval, start, end)
        if g and c[s]["to"] < end:
            try:
                minute_data.refresh(s)
                g, c, skip = e._stock_bars([s], interval, start, end)
            except Exception:  # noqa: BLE001 - a failed top-up leaves the bars it had
                pass
            if c.get(s, {}).get("to", "") < end:
                stale.append(s)
        got.update(g)
        coverage.update(c)
        skipped += skip
    if not got:
        raise ValueError(e._nothing_left(skipped))
    return got, coverage, skipped, stale


def run(report, stage=lambda s: None):
    """The work itself: what it adds to the report."""
    e, root = _engine(), _engine()._root()
    values, current, combine = report["values"], report["current"], report["combine"]
    end = last_done_day()
    start_day = end - timedelta(days=int(report["days"] * 1.5) + WARMUP_DAYS)
    got, coverage, skipped, stale = _bars(report["symbols"], report["interval"], start_day.isoformat(), end.isoformat(), stage)
    sessions = {b["date"] for bars in got.values() for b in bars}
    tune_days, check_days = tune.split_days(sessions, report["days"], report["hold"])

    fixed = [f"{k}={v:.12g}" for k, v in report["fixed"].items()]
    eng = trade_costs.dhan_engine(lambda *a: e._engine(root, *a), report["slippage_bps"], report["interval"])
    has_now = any(all(c[k] == float(current[k]) for k in current) for c in tune.combos(values, current, combine))

    def trade(first, last, only=None):
        """Every combination over first..last -> [(params, summary)], or with `only` a full report of
        that one set. Bars before `first` only warm
        the indicators; bars after `last` are not given to the engine at all."""
        since = f"--trade-from={ap.trading_window_start(date.fromisoformat(first))}"
        with tempfile.TemporaryDirectory() as tmp:
            files = [e._bars_csv(tmp, s, report["interval"], cut) for s, bars in got.items()
                     if (cut := [b for b in bars if b["date"] <= last])]
            one = lambda p: eng(report["strategy"], *files, *(f"{k}={v:.12g}" for k, v in p.items()), *fixed, "--json", since)  # noqa: E731
            if only:
                return one(only)
            out = eng(report["strategy"], *files, *tune.sweep_args(values, current, combine), *fixed, since)
            sets = [(r["params"], r["summary"]) for r in out["runs"]]
            if not has_now:  # the Autopilot's own values always run too, so there is something to beat
                sets.append((current, one(current)["summary"]))
        return sets

    stage(f"Testing {tune.count(values, current, combine):,} combinations")
    tuned = trade(tune_days[0], tune_days[-1])
    checked = []
    if check_days:
        stage("Checking them on the days kept back")
        checked = trade(check_days[0], check_days[-1])
    keys = [k for k, v in values.items() if v != [float(current[k])]]
    span = lambda d: {"from": d[0], "to": d[-1], "days": len(d)} if d else None  # noqa: E731
    rows, luck = tune.rank(tuned, checked, current, keys), None
    if rows and rows[0]["net"] > 0:
        stage("Checking the best set against luck")
        best = trade(tune_days[0], tune_days[-1], only={**current, **rows[0]["params"]})
        trials, spread = tune.trial_spread(tuned)
        luck = {"dsr": autotune.deflated_sharpe(best["daily"], trials, spread), "trials": trials}
    return {"rows": rows, "luck": luck, "keys": keys, "tuned_on": span(tune_days),
            "checked_on": span(check_days), "skipped": skipped, "stale": stale,
            "coverage": {s: {"from": c["from"], "to": c["to"], "sessions": c["sessions"]} for s, c in coverage.items()}}
