"""Autopilot's pure half (app/core/autopilot.py). Plain asserts:

    .venv/bin/python tests/autopilot.selfcheck.py

Pinned: the config refuses what would silently do the wrong thing (a pick after the open, a summary
before the close), a screen's rows become the right stocks in the right order with every drop
explained, the engine's override file only carries stocks it can trade, and the review's numbers
add up.
"""
import sys
from datetime import date, datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.core import autopilot as ap  # noqa: E402


def raises(fn, text):
    try:
        fn()
    except ValueError as e:
        assert text in str(e), f"expected '{text}' in '{e}'"
        return
    raise AssertionError(f"expected ValueError with '{text}'")


# --- config -------------------------------------------------------------------------------------
ok = ap.validate({"name": " Quality ", "screen_url": "https://www.screener.in/screens/1/x/"})
assert ok["name"] == "Quality" and ok["universe"]["max"] == 20 and ok["schedule"]["summary"] == "16:15"
assert ok["strategy"] == "pullback_long" and ok["mode"] == "backtest"
base = {"name": "a", "screen_url": "u"}
raises(lambda: ap.validate({"screen_url": "u"}), "name")
raises(lambda: ap.validate({**base, "schedule": {"pick": "09:20"}}), "before the open")
raises(lambda: ap.validate({**base, "schedule": {"summary": "15:00"}}), "after 15:35")
raises(lambda: ap.validate({**base, "schedule": {"pick": "8.30"}}), "HH:MM")
raises(lambda: ap.validate({**base, "universe": {"rank": "random"}}), "rank")
raises(lambda: ap.validate({**base, "universe": {"price_min": 500, "price_max": 100}}), "price band")
raises(lambda: ap.validate({**base, "interval": "1D"}), "intraday")
raises(lambda: ap.validate({**base, "params": {"fast": "x"}}), "numbers")
raises(lambda: ap.validate({**base, "slippage_bps": 500}), "slippage")
assert ap.slippage({"cost_bps": 3.0}) == 2 and ap.diff({**base, "cost_bps": 3}, {**base, "slippage_bps": 2.0}) == []
assert ap.validate({**base, "schedule": {"pick": "8:05"}})["schedule"]["pick"] == "08:05", "times normalise"
assert ap.validate({**base, "universe": {"max": 5}})["universe"]["min_turnover_cr"] == 5.0, "partial groups keep defaults"

wl = ap.validate({"name": "w", "source": "watchlist", "watchlist": "Swing"})
assert wl["screen_url"] == "" and wl["watchlists"] == ["Swing"], "an old one-list config still loads"
raises(lambda: ap.validate({"name": "w", "source": "watchlist"}), "watchlist")
many = ap.validate({"name": "w", "source": "watchlist", "watchlists": ["A", " A", "B"], "symbols": ["tcs", "TCS", "m&m"]})
assert many["watchlists"] == ["A", "B"] and many["symbols"] == ["TCS", "M&M"], many
assert ap.validate({"name": "w", "source": "watchlist", "symbols": ["INFY"]})["symbols"] == ["INFY"], "stocks alone are enough"
raises(lambda: ap.validate({"name": "w", "source": "watchlist", "symbols": ["NOT A STOCK"]}), "NSE symbol")
assert ap.merge_lists([("A", ["X", "Y"]), ("B", ["Y", "Z"])], ["Z", "W"]) == ["X", "Y", "Z", "W"]
assert ap.merge_lists([], ["W"]) == ["W"]
raises(lambda: ap.validate({"name": "w", "source": "rss"}), "source")

changes = ap.diff(ok, {**ok, "universe": {**ok["universe"], "max": 10}, "params": {"fast": 9}})
assert "max 20 → 10" in changes and "fast — → 9" in changes and len(changes) == 2

# --- pick + check -------------------------------------------------------------------------------
rows = [
    {"symbol": "AAA", "name": "A"},
    {"symbol": None, "bse_code": "500001", "name": "BSE only"},
    {"symbol": "THIN", "name": "Thin"},
    {"symbol": "DEAR", "name": "Dear"},
    {"symbol": "NOID", "name": "No id"},
    {"symbol": "BBB", "name": "B"},
    {"symbol": "NEW", "name": "Not in bhavcopy"},
    {"symbol": "CCC", "name": "C"},
]
stats = {"AAA": {"turnover_cr": 10, "close": 100}, "THIN": {"turnover_cr": 1, "close": 100},
         "DEAR": {"turnover_cr": 50, "close": 9000}, "NOID": {"turnover_cr": 20, "close": 200},
         "BBB": {"turnover_cr": 80, "close": 300}, "CCC": {"turnover_cr": 30, "close": 400}}
ids = {"AAA": "1", "THIN": "2", "DEAR": "3", "BBB": "5", "NEW": "6", "CCC": "7"}
uni = {**ap.defaults()["universe"], "max": 3}

kept, dropped = ap.choose(rows, uni, stats, ids, needs_ids=True)
assert [k["symbol"] for k in kept] == ["AAA", "BBB", "NEW"], "screen order, capped after the filters"
assert [k["rank"] for k in kept] == [1, 2, 3]
assert kept[2]["note"] == "no turnover data yet", "missing stats keep the stock, with a note"
why = {d["symbol"]: d["reason"] for d in dropped}
assert why["500001"].startswith("BSE only") and why["THIN"].startswith("turnover")
assert why["DEAR"].startswith("price") and why["NOID"] == "no Dhan security id" and why["CCC"].startswith("over the cap")
assert len(kept) + len(dropped) == len(rows), "every row is accounted for"

kept, _ = ap.choose(rows, {**uni, "rank": "turnover"}, stats, ids, needs_ids=True)
assert [k["symbol"] for k in kept] == ["BBB", "CCC", "AAA"], "turnover ranking picks the most liquid"
kept, _ = ap.choose(rows, {**uni, "max": 10}, stats, ids, needs_ids=False)
assert "NOID" in [k["symbol"] for k in kept], "backtest-only doesn't need a Dhan id"

days = [[("X", 1, 1, 1, 10, 5, 2e7)], [("X", 1, 1, 1, 12, 5, 4e7), ("Y", 1, 1, 1, 5, 1, 1e7)]]
st = ap.turnover_stats(days)
assert st["X"] == {"turnover_cr": 3.0, "close": 12} and st["Y"]["turnover_cr"] == 1.0

env = ap.engine_env({**ok, "mode": "paper", "params": {"fast": 20}},
                    [{"symbol": "AAA", "security_id": "1"}, {"symbol": "NEW", "security_id": None}])
assert "SYMBOLS=AAA:1\n" in env, "no id, no SYMBOLS entry"
assert "PAPER=1" in env and "BAR_SECONDS=300" in env and "max_open=15" in env and "fast=20" in env
assert "cost_bps=7.31" in env, "the VM books Dhan's charges plus slippage at one rate"
assert "PAPER=0" in ap.engine_env({**ok, "mode": "live"}, [])

# --- the day ------------------------------------------------------------------------------------
flat = [(date(2026, 1, i + 1), 100.0) for i in range(20)]
r = ap.regime(flat, 12.0)
assert r["trend"] == "flat" and r["vol"] == "low" and r["nifty_pct"] == 0
up = flat[:-1] + [(date(2026, 1, 20), 110.0)]
assert ap.regime(up, 20.0)["trend"] == "up" and ap.regime(up, 20.0)["vol"] == "high"
assert ap.regime(up[:5], None) == {"trend": None, "vol": None, "nifty_pct": 0.0, "vix": None}, "too short = no trend"

rep = {"summary": {"net": 1200.5, "trades": 3, "costs": 40}, "trades": [["A", 1, 2, 5, 10, 11, 900], ["B", 1, 2, 5, 10, 11, 500], ["C", 1, 2, -5, 10, 11, -199.5]]}
n = ap.day_numbers(rep)
assert n["net"] == 1200.5 and n["trades"] == 3 and n["wins"] == 2 and n["worst"] == -199.5
assert ap.day_numbers(None) is None
real = ap.day_numbers(rep, 2)
assert real["costs"] != 40 and abs(real["net"] + real["costs"] - 1240.5) < 0.011, "costs redone, gross unchanged"
line = ap.summary_line(date(2026, 12, 14), n, r, "backtest")
assert line.startswith("Mon 14 Dec: +₹1,200 on 3 trades, 2 won (backtest).") and "VIX 12.0" in line, line
assert ap.summary_line(date(2026, 12, 14), None, None, "paper").endswith("no trades recorded.")

# what went wrong: a stale cache, an unsent summary and a late hand-over all hide behind ok/skipped
run = {"coverage": {"A": {"to": "2026-12-14"}, "B": {"to": "2026-12-15"}}, "skipped": [{"symbol": "C"}]}
assert ap.no_bars(date(2026, 12, 15), ["A", "B", "C"], run) == ["A", "C"]
assert ap.no_bars(date(2026, 12, 14), ["A", "B"], run) == [] and ap.no_bars(date(2026, 12, 15), ["A"], None) == []
al = ap.day_alerts({"backtest": {"status": "ok"}, "handover": {"status": "skipped", "note": "backtest only - nothing sent"},
                    "summary": {"status": "ok", "note": "Telegram: no token"}}, ["A", "B", "C"], ["A", "C"])
assert ap.day_alerts({"summary": {"status": "ok", "note": "Telegram: Telegram isn't set up - add"}}, [], []) == []
assert [a["kind"] for a in al] == ["bars", "telegram"] and "1 of 3" in al[0]["detail"] and al[1]["detail"] == "no token"
al = ap.day_alerts({"handover": {"status": "skipped", "note": "too late - the engine starts at 09:05"},
                    "collect": {"status": "failed", "note": "x"}}, [], [])
assert [a["step"] for a in al] == ["handover", "collect"]
assert ap.day_alerts({"summary": {"status": "ok", "note": "sent to Telegram"}}, ["A"], []) == [] == ap.day_alerts(None, [], [])

now = datetime(2026, 12, 14, 8, 31)
assert ap.due(now, "08:30", False) and not ap.due(now, "08:30", True) and not ap.due(now, "16:15", False)

# --- review -------------------------------------------------------------------------------------
reg_up = {"trend": "up", "vol": "low"}
reg_dn = {"trend": "down", "vol": "high"}
days = [{"day": date(2026, 12, d), "backtest": {"net": net, "trades": 2, "wins": w}, "regime": reg}
        for d, net, w, reg in [(7, 500, 2, reg_up), (8, -900, 0, reg_dn), (9, 300, 1, reg_up),
                               (10, -100, 1, reg_dn), (11, 200, 1, reg_up), (14, -400, 0, reg_dn)]]
days.append({"day": date(2026, 12, 15), "backtest": None, "paper": None})  # nothing recorded
days[2]["paper"] = {"net": 250, "trades": 2, "wins": 1}  # paper beats backtest when both exist
rv = ap.review(days)
assert rv["days"] == 6 and rv["net"] == 500 - 900 + 250 - 100 + 200 - 400 and rv["green"] == 3
assert rv["grid"]["up|low"]["days"] == 3 and rv["grid"]["up|low"]["avg"] == round(950 / 3, 2)
assert rv["best"] == "up|low" and rv["worst"] == "down|high"
assert rv["weekday"][0]["days"] == 2, "two Mondays"
assert rv["drawdown"] == 950 and rv["current_drawdown"] == 950, "peak 500, then down to -450"
assert rv["rolling"][-1]["equity"] == rv["net"]
assert rv["trades"] == 12 and rv["wins"] == 5 and rv["recent_win_rate"] == 41.7 and rv["earlier_win_rate"] is None
made = ap.by_config([{**d, "config_id": 1 if i < 4 else 2} for i, d in enumerate(days)] + [{"backtest": {"net": 9}}])
assert made == {1: {"days": 4, "net": -250.0, "avg": -62.5}, 2: {"days": 2, "net": -200.0, "avg": -100.0}}, made
assert ap.should_pause({**ok, "mode": "paper", "risk": {**ok["risk"], "auto_pause_dd": 400}}, rv)
assert not ap.should_pause({**ok, "mode": "backtest", "risk": {**ok["risk"], "auto_pause_dd": 400}}, rv)
assert not ap.should_pause({**ok, "mode": "paper", "risk": {**ok["risk"], "auto_pause_dd": 0}}, rv), "0 = off"

assert ap.overlap(["A", "B", "C"], ["B", "C", "D"]) == 2
assert ap.trading_window_start(date(1970, 1, 1)) == 9 * 3600 + 15 * 60

print("autopilot selfcheck passed")
