"""Run: .venv/bin/python tests/trade_costs.selfcheck.py - no database, network or engine."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app.core import trade_costs as tc  # noqa: E402

near = lambda a, b, tol=0.01: abs(a - b) <= tol  # noqa: E731

# Dhan's own worked example: 200 shares, 500 -> 505. They round STT (25.25) down to 25: 82.72 there.
example = ["X", 0, 1, 200, 500, 505, 1000]
assert near(tc.trade_cost(example, 0), 82.72 + 0.25, 0.02), tc.trade_cost(example, 0)
# a short sells first: STT on the entry, stamp duty on the exit
assert near(tc.trade_cost(["X", 0, 1, -200, 505, 500, 1000], 0), tc.trade_cost(example, 0), 1e-9)
assert near(tc.trade_cost(example, 2) - tc.trade_cost(example, 0), 40.2), "2 bps on a 2,01,000 turnover"
assert near(tc.flat_bps(0), 5.314, 0.001) and near(tc.flat_bps(2), 7.314, 0.001)
assert tc.flat_bps(0, "1D") > 10, "delivery pays STT on both sides"
assert near(tc.charges(2e5, 2e5, orders=2), 2 * tc.charges(1e5, 1e5), 1e-9), "each order has its own cap"
assert tc.charges(0, 0, orders=0) == 0


def fake(*args):
    """An engine with two trades that charges a flat cost_bps, like the real one."""
    bps = float([a for a in args if str(a).startswith("cost_bps=")][-1].split("=")[1])
    trades = [example, ["Y", 0, 1, -10, 100, 110, -100]]
    costs = sum(abs(t[3]) * (t[4] + t[5]) for t in trades) * bps / 1e4
    s = {"net": 900 - costs, "costs": costs, "trades": 2, "max_dd": 50}
    return {"runs": [{"summary": s, "params": {"fast": 5, "cost_bps": bps}}]} if "--sweep=grid" in args else {"summary": s, "trades": trades}


run = tc.dhan_engine(fake, 2)("s", "cost_bps=3", "--json")
assert near(run["summary"]["costs"], sum(t[7] for t in run["trades"]), 0.01), "per-trade costs add up to the run's"
assert near(run["summary"]["net"], 900 - run["summary"]["costs"], 1e-9)
swept = tc.dhan_engine(fake, 2)("s", "X.csv", "fast=5,9", "base.fast=5", "cost_bps=3", "--sweep=grid")["runs"][0]["summary"]
assert near(swept["net"] + swept["costs"], 900, 1e-9) and near(swept["costs"], run["summary"]["costs"]), "a sweep agrees with the full run"
assert tc.dhan_engine(fake, None) is fake, "no slippage given = the flat rate, untouched"
nothing = {"net": 0, "costs": 0, "trades": 0}
assert tc.recost_summary(nothing, 7, 2) == nothing

print("trade costs selfcheck passed")
