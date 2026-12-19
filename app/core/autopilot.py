"""Autopilot: a screener.in screen -> a strategy -> a daily summary, with nobody at the keyboard.

Pure functions only - no database, network, clock or engine. The steps that call those live in
app/services/autopilot.py and hand their inputs in here, so everything that decides something
(which stocks, what the market was like, what the day added up to, whether it is still working)
is asserted by tests/autopilot.selfcheck.py.

One Autopilot is a config (see `defaults`):
  source      where the day's stocks come from: "screen" (a screener.in screen URL, re-run each
              morning) or "watchlist" (any of the app's own watchlists plus hand-picked symbols,
              read each morning)
  universe    how many to keep, how to rank when there are more, liquidity and price floors
  strategy    an engine strategy, its params, bar size and cost
  risk        capital, positions a day, the day's loss limit, auto-pause drawdown
  schedule    when to pick (before the open) and when to summarise (after the close)
  notify      what reaches Telegram
"""
import re
from datetime import date, datetime, time, timedelta

from app.core import trade_costs

STEPS = ("pick", "check", "handover", "collect", "backtest", "summary")
MORNING = ("pick", "check", "handover")
EVENING = ("collect", "backtest", "summary")
MODES = ("backtest", "paper", "live")
RANKS = ("screen", "turnover")  # "screen" = the source's own order (the screen's, or the watchlist's)
SOURCES = ("screen", "watchlist")
SYMBOL = re.compile(r"[A-Z0-9][A-Z0-9&_-]{0,19}")
NOTIFY = ("summary", "failures", "off")
INTERVALS = ("1m", "5m", "15m", "1H")

#: The engine is started by its own timer at 09:05; a hand-over after this is too late for today.
HANDOVER_BY = time(9, 0)
#: Evening work needs the day's bars, which exist only after the close.
EARLIEST_SUMMARY = time(15, 35)
#: VIX bands for the regime tag (India VIX, its long-run calm/normal/stressed split).
VIX_LOW, VIX_HIGH = 13.0, 18.0
#: NIFTY within this % of its 20-day average reads as sideways.
FLAT_BAND_PCT = 0.5


def defaults():
    return {
        "name": "",
        "source": "screen",
        "screen_url": "",
        "watchlists": [],
        "symbols": [],
        "universe": {"max": 20, "rank": "screen", "min_turnover_cr": 5.0, "price_min": 50.0, "price_max": 5000.0},
        "strategy": "pullback_long",
        "interval": "5m",
        "params": {},
        "slippage_bps": trade_costs.SLIPPAGE_BPS,
        "risk": {"capital": 100000.0, "max_positions": 15, "max_loss_day": 2000.0, "max_qty": 500,
                 "auto_pause_dd": 8000.0},
        "schedule": {"pick": "08:30", "summary": "16:15"},
        "notify": {"telegram": "summary"},
        "mode": "backtest",
    }


def _hm(value):
    try:
        h, m = (int(x) for x in str(value).split(":"))
    except ValueError:
        raise ValueError(f"'{value}' isn't a time - use HH:MM") from None
    if not (0 <= h < 24 and 0 <= m < 60):
        raise ValueError(f"'{value}' isn't a time - use HH:MM")
    return time(h, m)


def validate(cfg):
    """A complete, checked config from what the user sent (missing keys take defaults). Raises
    ValueError naming the first problem - the form shows it as is."""
    base = defaults()
    cfg = dict(cfg)
    if cfg.get("watchlist") and not cfg.get("watchlists"):  # a config saved when it was one list
        cfg["watchlists"] = [cfg["watchlist"]]
    out = {**base, **{k: v for k, v in cfg.items() if k in base}}
    for key in ("universe", "risk", "schedule", "notify"):
        out[key] = {**base[key], **(cfg.get(key) or {})}
    out["name"] = (out["name"] or "").strip()
    if not out["name"]:
        raise ValueError("give it a name")
    if out["source"] not in SOURCES:
        raise ValueError(f"source must be one of {SOURCES}")
    if out["source"] == "screen" and not out["screen_url"]:
        raise ValueError("paste a screener.in screen URL")
    out["watchlists"] = list(dict.fromkeys(str(n).strip() for n in out["watchlists"] or [] if str(n).strip()))
    out["symbols"] = list(dict.fromkeys(str(s).strip().upper() for s in out["symbols"] or [] if str(s).strip()))
    bad = [s for s in out["symbols"] if not SYMBOL.fullmatch(s)]
    if bad:
        raise ValueError(f"not an NSE symbol: {', '.join(bad[:5])}")
    if out["source"] == "watchlist" and not (out["watchlists"] or out["symbols"]):
        raise ValueError("pick a watchlist or add some stocks")
    u, r, s = out["universe"], out["risk"], out["schedule"]
    u["max"] = int(u["max"])
    if not 1 <= u["max"] <= 50:
        raise ValueError("keep between 1 and 50 stocks - the engine trades one websocket per strategy")
    if u["rank"] not in RANKS:
        raise ValueError(f"rank must be one of {RANKS}")
    if float(u["price_min"]) < 0 or float(u["price_max"]) <= float(u["price_min"]):
        raise ValueError("the price band's top must be above its bottom")
    if float(u["min_turnover_cr"]) < 0:
        raise ValueError("minimum turnover can't be negative")
    if not re.fullmatch(r"[a-z0-9_]{1,40}", str(out["strategy"])):
        raise ValueError("pick a strategy")
    if out["interval"] not in INTERVALS:
        raise ValueError(f"bars must be one of {INTERVALS} - Autopilot is intraday")
    if not isinstance(out["params"], dict) or not all(isinstance(v, (int, float)) for v in out["params"].values()):
        raise ValueError("strategy params must be numbers")
    if not isinstance(out["slippage_bps"], (int, float)) or not 0 <= out["slippage_bps"] <= 100:
        raise ValueError("slippage must be between 0 and 100 bps a side")
    if out["mode"] not in MODES:
        raise ValueError(f"mode must be one of {MODES}")
    if out["notify"]["telegram"] not in NOTIFY:
        raise ValueError(f"Telegram must be one of {NOTIFY}")
    if float(r["capital"]) <= 0 or int(r["max_positions"]) < 1 or float(r["max_loss_day"]) <= 0 or int(r["max_qty"]) < 1:
        raise ValueError("capital, positions, daily loss limit and max qty must all be positive")
    if float(r.get("auto_pause_dd") or 0) < 0:
        raise ValueError("auto-pause drawdown can't be negative (0 = off)")
    pick, summary = _hm(s["pick"]), _hm(s["summary"])
    if pick >= time(9, 15):
        raise ValueError("pick before the open (09:15) - the screen chooses the day's stocks, not entries")
    if summary < EARLIEST_SUMMARY:
        raise ValueError("summarise after 15:35 - the day's bars aren't complete before the close")
    s["pick"], s["summary"] = pick.strftime("%H:%M"), summary.strftime("%H:%M")
    return out


def slippage(cfg):
    return float(cfg.get("slippage_bps", trade_costs.SLIPPAGE_BPS))


def merge_lists(lists, symbols):
    """One candidate list from several watchlists ([(name, [symbols])], in the order picked) and
    hand-picked symbols: the lists' order first, then the extra symbols, each stock once."""
    seen = dict.fromkeys(s for _, syms in lists for s in syms)
    seen.update(dict.fromkeys(symbols))
    return list(seen)


def diff(old, new):
    """What changed between two configs, as short phrases for the config history."""
    out = []
    old = {"slippage_bps": trade_costs.SLIPPAGE_BPS, **old}  # configs from before costs were Dhan's own
    show = lambda v: ", ".join(v) or "—" if isinstance(v, list) else v  # noqa: E731
    for key in ("name", "source", "screen_url", "watchlists", "symbols", "strategy", "interval", "slippage_bps", "mode"):
        if old.get(key) != new.get(key):
            out.append(f"{key.replace('_', ' ')} {show(old.get(key))} → {show(new.get(key))}")
    for group in ("universe", "risk", "schedule", "notify", "params"):
        a, b = old.get(group) or {}, new.get(group) or {}
        for k in sorted(set(a) | set(b)):
            if a.get(k) != b.get(k):
                out.append(f"{k.replace('_', ' ')} {a.get(k, '—')} → {b.get(k, '—')}")
    return out


# --- pick + check ---------------------------------------------------------------------------------


def choose(rows, universe, stats, security_ids, needs_ids):
    """Today's stocks from a screen's rows. Returns (kept, dropped).

    rows          the screen's rows, in the screen's own order ({symbol, bse_code, name, ...})
    stats         {symbol: {"turnover_cr": avg daily traded value, "close": last close}} from the
                  bhavcopy cache; a symbol missing here is kept with a note rather than dropped,
                  because an unsynced cache is not the stock's fault
    security_ids  {symbol: Dhan id or None}
    needs_ids     paper/live trade through Dhan, so a stock without an id is dropped there; a
                  backtest-only Autopilot keeps it

    Ranking happens before the cap so "keep 20" means the best 20 that pass, not the first 20 rows
    with the failures removed after.
    """
    kept, dropped = [], []
    for i, row in enumerate(rows):
        sym = row.get("symbol")
        if not sym:
            dropped.append({"symbol": row.get("bse_code") or row.get("name"), "reason": "BSE only - no NSE listing"})
            continue
        st = stats.get(sym)
        reason = None
        if st:
            if st["turnover_cr"] < float(universe["min_turnover_cr"]):
                reason = f"turnover ₹{st['turnover_cr']:.1f} cr < ₹{float(universe['min_turnover_cr']):g} cr"
            elif not float(universe["price_min"]) <= st["close"] <= float(universe["price_max"]):
                reason = f"price ₹{st['close']:,.0f} outside ₹{float(universe['price_min']):,.0f}–₹{float(universe['price_max']):,.0f}"
        if not reason and needs_ids and not security_ids.get(sym):
            reason = "no Dhan security id"
        if reason:
            dropped.append({"symbol": sym, "reason": reason})
            continue
        kept.append({"symbol": sym, "name": row.get("name"), "order": i + 1,
                     "turnover_cr": st["turnover_cr"] if st else None, "close": st["close"] if st else None,
                     "security_id": security_ids.get(sym), "note": None if st else "no turnover data yet"})
    if universe["rank"] == "turnover":
        kept.sort(key=lambda k: -(k["turnover_cr"] or 0))
    over = kept[int(universe["max"]):]
    kept = kept[: int(universe["max"])]
    dropped += [{"symbol": k["symbol"], "reason": f"over the cap of {universe['max']}"} for k in over]
    for rank, k in enumerate(kept, 1):
        k["rank"] = rank
    return kept, dropped


def turnover_stats(days_rows):
    """{symbol: {turnover_cr, close}} from bhavcopy days, each [(symbol, o, h, l, c, v, value)],
    oldest first. Turnover is the average daily traded value in crore; close is the latest."""
    acc = {}
    for rows in days_rows:
        for sym, _o, _h, _l, c, _v, value in rows:
            a = acc.setdefault(sym, [0.0, 0, 0.0])
            a[0] += value
            a[1] += 1
            a[2] = c
    return {s: {"turnover_cr": total / n / 1e7, "close": close} for s, (total, n, close) in acc.items() if n}


def engine_env(cfg, kept):
    """The engine's override file for today (hft deploy/algo@.service reads it after the base env):
    today's symbols with their Dhan ids, the params, bar size and risk limits. Only stocks with an
    id - the engine refuses a SYMBOLS entry without one."""
    syms = ",".join(f"{k['symbol']}:{k['security_id']}" for k in kept if k.get("security_id"))
    params = {**cfg["params"], "max_open": cfg["risk"]["max_positions"], "cost_bps": round(trade_costs.flat_bps(slippage(cfg)), 2)}
    minutes = {"1m": 1, "5m": 5, "15m": 15, "1H": 60}[cfg["interval"]]
    lines = [
        "# written by Stoklore Autopilot - replaced every trading morning",
        f"SYMBOLS={syms}",
        "PARAMS=" + " ".join(f"{k}={v:g}" for k, v in sorted(params.items())),
        f"BAR_SECONDS={minutes * 60}",
        f"PAPER={0 if cfg['mode'] == 'live' else 1}",
        f"MAX_LOSS={float(cfg['risk']['max_loss_day']):g}",
        f"MAX_QTY={int(cfg['risk']['max_qty'])}",
        f"MAX_ORDERS={max(4 * int(cfg['risk']['max_positions']), 10)}",
    ]
    return "\n".join(lines) + "\n"


# --- the day ---------------------------------------------------------------------------------------


def regime(nifty, vix):
    """The day's market tag from NIFTY closes [(date, close), ...] up to and including the day, and
    India VIX's close that day (None if unknown).

    trend: the close against its 20-day average - up / down beyond FLAT_BAND_PCT, flat inside it.
    vol:   VIX below VIX_LOW is calm, above VIX_HIGH stressed.
    """
    out = {"trend": None, "vol": None, "nifty_pct": None, "vix": vix}
    if len(nifty) >= 2:
        out["nifty_pct"] = (nifty[-1][1] / nifty[-2][1] - 1) * 100
    if len(nifty) >= 20:
        avg = sum(c for _, c in nifty[-20:]) / 20
        gap = (nifty[-1][1] / avg - 1) * 100
        out["trend"] = "up" if gap > FLAT_BAND_PCT else "down" if gap < -FLAT_BAND_PCT else "flat"
    if vix is not None:
        out["vol"] = "low" if vix < VIX_LOW else "high" if vix > VIX_HIGH else "normal"
    return out


def day_numbers(report, slippage_bps=None):
    """The numbers a day's summary shows, from an engine report (backtest or paper/live): net,
    trades, wins, worst trade, costs. None when there is no report. `slippage_bps` redoes the costs
    with Dhan's real charges, for a VM report, whose engine books one flat rate."""
    if not report:
        return None
    s = report.get("summary") or {}
    # engine trades are [symbol, entry t, exit t, signed qty, entry px, exit px, gross pnl]
    pnls = [t[6] for t in report.get("trades") or []]
    net, costs = float(s.get("net") or 0), float(s.get("costs") or 0)
    if slippage_bps is not None and report.get("trades"):
        real = sum(trade_costs.trade_cost(t, slippage_bps) for t in report["trades"])
        net, costs = net + costs - real, real
    return {
        "net": round(net, 2),
        "trades": int(s.get("trades") or len(pnls)),
        "wins": sum(1 for p in pnls if p > 0),
        "worst": round(min(pnls), 2) if pnls else 0,
        "costs": round(costs, 2),
        "profit_factor": s.get("profit_factor"),
    }


def no_bars(day, symbols, run):
    """The day's stocks the shadow backtest had no bars for on the day itself, so they couldn't trade.
    `run` is the engine run's {coverage: {symbol: {to}}, skipped} - a cache that didn't top up ends on
    an earlier day, and the run still says "ok"."""
    if not run:
        return []
    cover = run.get("coverage") or {}
    return [s for s in symbols if (cover.get(s) or {}).get("to", "") < day.isoformat()]


FAILED_TITLE = {
    "pick": "No stocks were picked",
    "check": "No stock passed the filters",
    "handover": "The list never reached the engine",
    "collect": "The engine's report never arrived",
    "backtest": "The backtest failed",
    "summary": "The summary failed",
}


def day_alerts(steps, symbols, missing):
    """What went wrong on a day, most serious first: [{kind, step, title, detail}]. Beyond failed
    steps this catches the quiet ones - a step that says "ok" or "skipped" while a stock had no bars,
    the summary never reached Telegram, or the engine never got its list."""
    out = []
    for step in STEPS:
        st = (steps or {}).get(step) or {}
        note = st.get("note") or ""
        # "backtest only" and "no stocks" are a skip working as intended; these two are not
        late = step == "handover" and st.get("status") == "skipped" and note.startswith(("too late", "no VM"))
        if st.get("status") == "failed" or late:
            out.append({"kind": "failed", "step": step, "title": FAILED_TITLE[step], "detail": note})
    if missing:
        tested = len(symbols) - len(missing)
        names = ", ".join(missing[:4]) + (f" and {len(missing) - 4} more" if len(missing) > 4 else "")
        out.append({"kind": "bars", "step": "backtest", "title": f"{names} could not trade",
                    "detail": f"No bars for the day when the backtest ran, so only {tested} of {len(symbols)} stocks were tested."})
    note = ((steps or {}).get("summary") or {}).get("note") or ""
    if note.startswith("Telegram: ") and "isn't set up" not in note:  # never set up is a choice, not a fault
        out.append({"kind": "telegram", "step": "summary", "title": "The summary was not sent", "detail": note[len("Telegram: "):]})
    return out


def by_config(days):
    """{config id: {days, net, avg}} - what each saved version of the config made, over the days it
    picked the stocks for."""
    out = {}
    for d in days:
        nums = d.get("paper") or d.get("backtest")
        if nums and d.get("config_id"):
            c = out.setdefault(d["config_id"], {"days": 0, "net": 0.0})
            c["days"] += 1
            c["net"] += nums["net"]
    for c in out.values():
        c["net"] = round(c["net"], 2)
        c["avg"] = round(c["net"] / c["days"], 2)
    return out


def money(v):
    return f"{'+' if v >= 0 else '−'}₹{abs(v):,.0f}"


def summary_line(day, nums, reg, source):
    """The one sentence a summary opens with (and the Telegram message's first line)."""
    head = f"{day:%a %d %b}: "
    if not nums:
        return head + "no trades recorded."
    text = f"{head}{money(nums['net'])} on {nums['trades']} trade{'' if nums['trades'] == 1 else 's'}, {nums['wins']} won ({source})."
    if reg and reg.get("nifty_pct") is not None:
        mood = {"low": "calm", "normal": "normal", "high": "nervous"}.get(reg.get("vol"), "")
        trend = {"up": "trending up", "down": "trending down", "flat": "sideways"}.get(reg.get("trend"), "")
        vix = f", VIX {reg['vix']:.1f}" if reg.get("vix") is not None else ""
        extra = ", ".join(x for x in (mood, trend) if x)
        text += f" Market: NIFTY {reg['nifty_pct']:+.2f}%{vix}{f' ({extra})' if extra else ''}."
    return text


def due(now, at, done):
    """Whether a step set scheduled for `at` (HH:MM) should start: its time has passed today and it
    hasn't run today. A server asleep at 08:30 still picks when it wakes - catch-up, never a pile-up,
    because `done` is per day."""
    return not done and now.time() >= _hm(at)


# --- review -----------------------------------------------------------------------------------------


def review(days):
    """Everything the Review tab shows, from the day rows ({day, numbers, regime}) oldest first.
    Uses the paper/live numbers when a day has them, the backtest's otherwise - and says which."""
    rows = []
    for d in days:
        nums = d.get("paper") or d.get("backtest")
        if nums:
            rows.append({"day": d["day"], "n": nums, "regime": d.get("regime") or {}, "config_id": d.get("config_id")})
    def win_rate(part):
        trades = sum(r["n"]["trades"] for r in part)
        return round(sum(r["n"]["wins"] for r in part) / trades * 100, 1) if trades else None

    out = {"trades": sum(r["n"]["trades"] for r in rows), "wins": sum(r["n"]["wins"] for r in rows),
           "recent_win_rate": win_rate(rows[-10:]), "earlier_win_rate": win_rate(rows[:-10]),
           "days": len(rows), "net": round(sum(r["n"]["net"] for r in rows), 2),
           "green": sum(1 for r in rows if r["n"]["net"] > 0), "grid": {}, "weekday": {}, "rolling": [],
           "drawdown": 0.0, "peak": 0.0}
    for r in rows:
        reg = r["regime"]
        if reg.get("trend") and reg.get("vol"):
            g = out["grid"].setdefault(f"{reg['trend']}|{reg['vol']}", {"days": 0, "net": 0.0, "trades": 0, "wins": 0})
            g["days"] += 1
            g["net"] += r["n"]["net"]
            g["trades"] += r["n"]["trades"]
            g["wins"] += r["n"]["wins"]
        day = r["day"] if isinstance(r["day"], date) else date.fromisoformat(str(r["day"]))
        w = out["weekday"].setdefault(day.weekday(), {"days": 0, "net": 0.0})
        w["days"] += 1
        w["net"] += r["n"]["net"]
    for g in out["grid"].values():
        g["avg"] = round(g["net"] / g["days"], 2)
        g["win_rate"] = round(g["wins"] / g["trades"] * 100, 1) if g["trades"] else None
    for w in out["weekday"].values():
        w["avg"] = round(w["net"] / w["days"], 2)
    equity = peak = worst = 0.0
    for i, r in enumerate(rows):
        equity += r["n"]["net"]
        peak = max(peak, equity)
        worst = min(worst, equity - peak)
        out["rolling"].append({"day": str(r["day"]), "equity": round(equity, 2), "config_id": r["config_id"],
                               "win_rate": win_rate(rows[max(0, i - 19): i + 1])})
    out["drawdown"] = round(-worst, 2)
    out["current_drawdown"] = round(peak - equity, 2)
    graded = [(k, g) for k, g in out["grid"].items() if g["days"] >= 3]
    out["best"] = max(graded, key=lambda kv: kv[1]["avg"])[0] if graded else None
    out["worst"] = min(graded, key=lambda kv: kv[1]["avg"])[0] if graded else None
    return out


def should_pause(cfg, rev):
    """Auto-pause (back to backtest-only) once the running drawdown passes the configured limit."""
    limit = float(cfg["risk"].get("auto_pause_dd") or 0)
    return limit > 0 and cfg["mode"] in ("paper", "live") and rev.get("current_drawdown", 0) >= limit


def overlap(today, earlier):
    """How many of today's symbols were in an earlier list - a screen that turns over completely
    every day is a different thing from one that is stable."""
    return len(set(today) & set(earlier))


def trading_window_start(day):
    """The first bar of `day` as the engine's IST-shifted epoch seconds (bars are stamped IST wall
    time encoded as UTC) - the engine's --trade-from, so earlier bars only warm the indicators."""
    return int((datetime.combine(day, time(9, 15)) - datetime(1970, 1, 1)).total_seconds())


def warmup_start(day, sessions=8):
    """A start date far enough back for the indicators to warm up before `day` (calendar days, so
    weekends and holidays are covered with room to spare)."""
    return day - timedelta(days=sessions * 2)
