"""Run: .venv/bin/python tests/autopilot_tune.selfcheck.py - no database, network or engine."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app.core import autopilot_tune as t  # noqa: E402

now = {"fast": 20, "slow": 50, "atr_stop": 2, "last_entry": 1430}


def fails(msg, *a):
    try:
        t.validate(*a)
    except ValueError as e:
        assert msg in str(e), f"wanted '{msg}', got '{e}'"
    else:
        raise AssertionError(f"accepted: {a}")


v = t.validate({"fast": [25, 10, 10, 60], "atr_stop": [1.5, 2]}, now, "every", 60, 10)
assert v == {"fast": [10, 25, 60], "slow": [50], "atr_stop": [1.5, 2], "last_entry": [1430]}, v
assert t.count(v, now, "every") == 6 == len(list(t.combos(v, now, "every")))
assert sum(t.trades(c) for c in t.combos(v, now, "every")) == 4, "fast 60 is above slow 50"

# one at a time varies around the Autopilot's own values, even when a list leaves its value out
one = list(t.combos(v, now, "one_at_a_time"))
assert len(one) == t.count(v, now, "one_at_a_time") == 5
assert one[0] == {"fast": 20, "slow": 50, "atr_stop": 2, "last_entry": 1430}
assert all(sum(c[k] != one[0][k] for k in c) == 1 for c in one[1:])
args = t.sweep_args(v, now, "one_at_a_time")
assert "fast=10,25,60" in args and "base.fast=20" in args and args[-1] == "--sweep=oat"
assert t.sweep_args({"risk_rs": [1234567.0, 2]}, {}, "every")[0] == "risk_rs=1234567,2", "no rounding to 6 digits"

fails("second value", {"fast": [10]}, now, "every", 60, 10)
fails("whole numbers", {"fast": [10.5, 20]}, now, "every", 60, 10)
fails("time from", {"last_entry": [1360, 1430]}, now, "every", 60, 10)
fails("2 or more", {"fast": [0, 20]}, now, "every", 60, 10)
fails("numbers only", {"atr_stop": [float("nan"), 2]}, now, "every", 60, 10)
fails("can't be tuned", {"max_open": [5, 10]}, now, "every", 60, 10)
fails("limit", {"atr_stop": [i / 10 for i in range(1, 202)], "fast": list(range(2, 103))}, now, "every", 60, 10)
fails("below slow", {"fast": [50, 60]}, now, "every", 60, 10)
fails("keep back", {"fast": [10, 20]}, now, "every", 10, 8)

days = [f"2026-01-{d:02d}" for d in range(1, 31)]
a, b = t.split_days(days, 20, 5)
assert len(a) == 15 and b == days[-5:] and a[0] == days[10] and a[-1] < b[0], "no day in both"
assert t.split_days(days, 60, 0) == (days, [])
try:
    t.split_days(days[:8], 60, 5)
    raise AssertionError("tuned on 3 days")
except ValueError:
    pass


def s(net, trades=10):
    return {"net": net, "trades": trades, "win_rate": 50, "max_dd": 5}


p = lambda fast: {**now, "fast": fast, "cost_bps": 3}  # noqa: E731 - the engine adds keys of its own
rows = t.rank([(p(10), s(-50)), (p(15), s(0, 0)), (p(60), s(999)), (p(20), s(-80)), (p(12), s(40))],
              [(p(12), s(-7)), (p(20), s(3))], now, ["fast"])
assert [r["params"]["fast"] for r in rows] == [12, 10, 20, 15], "never-traded last, fast above slow left out"
assert rows[0]["check"]["net"] == -7 and [r["now"] for r in rows] == [False, False, True, False]
assert set(rows[0]["params"]) == {"fast"}

sh = lambda x, n=10: {**s(1, n), "sharpe": x}  # noqa: E731
assert t.trial_spread([(p(10), sh(1)), (p(12), sh(1)), (p(15), sh(9, 0)), (p(60), sh(9))]) == (2, 0.0)
assert t.trial_spread([]) == (1, 0.0)

print("autopilot tune selfcheck passed")
