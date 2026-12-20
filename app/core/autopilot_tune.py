"""Autopilot's Tune tab: which parameter values would have worked better on past days.

Pure functions only (asserted by tests/autopilot_tune.selfcheck.py); app/services/autopilot_tune.py
loads the bars and calls the engine. A tuning run never changes the Autopilot: it trades every
combination of the values given, on the same stocks together, and ranks them next to the config the
Autopilot has now.
"""
import itertools
import math
import statistics

#: The engine's own cap on one sweep (hft src/backtest.cpp MAX_SWEEP).
LIMIT = 20000
COMBINE = ("every", "one_at_a_time")
MIN_TUNE_DAYS = 5
#: Values the engine would truncate, misread or choke on. A param not listed takes any number.
INT = {"fast", "slow", "rsi_len", "lookback", "per_day", "qty", "max_open", "reentry", "flip"}
TIME = {"last_entry"}  # HHMM
MIN = {"fast": 2, "slow": 2, "rsi_len": 2, "lookback": 2, "per_day": 1, "qty": 1, "atr_stop": 0.1, "target_r": 0.1,
       "rsi_lo": 0, "rsi_hi": 0, "touch_pct": 0, "risk_rs": 0, "risk": 0, "stop_pct": 0, "trail_atr": 0, "max_hl": 0}


def rules(names):
    """What the form needs to refuse a bad value as it is typed: {name: {int, time, min}}."""
    return {k: {"int": k in INT, "time": k in TIME, "min": MIN.get(k)} for k in names}


def check_value(name, v):
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v):
        raise ValueError(f"{name}: use numbers only")
    if name in TIME and not (v == int(v) and v % 100 < 60 and 915 <= v <= 1500):
        raise ValueError(f"{name}: use a time from 0915 to 1500")
    if name in INT and v != int(v):
        raise ValueError(f"{name}: use whole numbers")
    if name in MIN and v < MIN[name]:
        raise ValueError(f"{name}: use {MIN[name]:g} or more")
    return float(v)


def trades(params):
    """False for a set that can't work: the quick average must be the shorter one."""
    return not ("fast" in params and "slow" in params and params["fast"] >= params["slow"])


def validate(values, current, combine, days, hold):
    """The checked request: every param of the strategy with its sorted list of values (a param not
    given keeps the Autopilot's). `current` is what the Autopilot runs now, without the params Risk
    owns. Raises ValueError naming the first problem."""
    if combine not in COMBINE:
        raise ValueError(f"combine must be one of {COMBINE}")
    if not 10 <= days <= 500:
        raise ValueError("test on 10 to 500 trading days")
    if hold < 0 or days - hold < MIN_TUNE_DAYS:
        raise ValueError(f"keep back fewer days - at least {MIN_TUNE_DAYS} must be left to tune on")
    unknown = sorted(set(values) - set(current))
    if unknown:
        raise ValueError(f"{unknown[0]} can't be tuned")
    out = {}
    for k, now in current.items():
        vals = values.get(k) or [now]
        out[k] = sorted({check_value(k, v) for v in vals})
    if not any(len(v) > 1 for v in out.values()):
        raise ValueError("add a second value to at least one parameter")
    n = count(out, current, combine)
    if n > LIMIT:
        raise ValueError(f"{n:,} combinations - the limit is {LIMIT:,}")
    if not any(trades(s) for s in combos(out, current, combine)):
        raise ValueError("fast must be below slow in at least one combination")
    return out


def start(values, current):
    """One at a time varies around this: the Autopilot's value, or the only value given."""
    return {k: v[0] if len(v) == 1 else float(current[k]) for k, v in values.items()}


def count(values, current, combine):
    if combine == "every":
        return math.prod(len(v) for v in values.values())
    return 1 + sum(sum(x != float(current[k]) for x in v) for k, v in values.items() if len(v) > 1)


def combos(values, current, combine):
    if combine == "every":
        return (dict(zip(values, c)) for c in itertools.product(*values.values()))
    base = start(values, current)
    return itertools.chain([base], ({**base, k: x} for k, v in values.items() if len(v) > 1 for x in v if x != base[k]))


def sweep_args(values, current, combine):
    """The engine's arguments for one sweep over `values`."""
    num = lambda v: f"{v:.12g}"  # noqa: E731
    args = [f"{k}={','.join(num(x) for x in v)}" for k, v in values.items()]
    if combine == "every":
        return [*args, "--sweep=grid"]
    return [*args, *(f"base.{k}={num(v)}" for k, v in start(values, current).items()), "--sweep=oat"]


def split_days(sessions, days, hold):
    """The newest `days` sessions -> (days to tune on, days kept back to check the winner). A shorter
    history gives the tuning fewer days; the check keeps its own."""
    used = sorted(sessions)[-days:]
    if len(used) - hold < MIN_TUNE_DAYS:
        raise ValueError(f"only {len(used)} trading days of bars - {hold} kept back leaves too few to tune on")
    return (used[:-hold], used[-hold:]) if hold else (used, [])


def numbers(summary):
    """The few numbers of an engine summary a row keeps - thousands of rows reach the browser. Not its
    profit factor: that one ignores costs, so it can read above 1 on a set that lost money."""
    return {"net": round(summary["net"], 2), "costs": round(summary.get("costs") or 0, 2), "trades": int(summary["trades"]), "win_rate": round(summary["win_rate"], 1),
            "max_dd": round(summary["max_dd"], 2)}


def trial_spread(tuned):
    """(how many sets really traded, how widely their per-day Sharpes vary) - what the best of that
    many tries would show by luck alone (autotune.deflated_sharpe)."""
    sr = [s["sharpe"] / math.sqrt(252) for p, s in tuned if s["trades"] and trades(p)]
    return max(len(sr), 1), statistics.pvariance(sr) if len(sr) > 1 else 0.0


def rank(tuned, checked, current, keys):
    """Rows best first by net profit on the tuning days. `tuned` / `checked` are [(params, summary)].
    A set that never traded has a net of 0, which would outrank every loser, so those go last. Only
    `keys` (params that differ from the Autopilot's somewhere) are kept per row."""
    ident = lambda p: tuple(round(float(p[k]), 9) for k in current)  # noqa: E731
    later = {ident(p): numbers(s) for p, s in checked}
    now = ident(current)
    rows, seen = [], set()
    for p, s in tuned:
        key = ident(p)
        if key in seen or (not trades(p) and key != now):
            continue
        seen.add(key)
        rows.append({"params": {k: p[k] for k in keys}, "now": key == now, **numbers(s), "check": later.get(key)})
    rows.sort(key=lambda r: (r["trades"] == 0, -r["net"]))
    return rows
