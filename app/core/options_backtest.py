"""Options strategy backtester on end-of-day data - pure functions, no I/O. Run this file for its self-check.

One trade per expiry cycle: enter N calendar days before the expiry at that day's close, legs picked by
strikes from the ATM of that day, then each later close is checked for the stop, then the target, then
the days-held limit; whatever is still open is cash-settled at intrinsic value on expiry day.

Input `days` is [(date, {expiry: {"q": {(strike, "CE"|"PE"): (close, settle, volume)}, "spot": float|None}})],
ascending - only the expiries a trade could be in (the loader trims to entry_dte days before each).

No look-ahead: the ATM comes from the entry day's own chain (spot when the file has it, else the
put-call-parity forward of the traded strikes) and every exit is decided on that day's close.
Daily resolution: a stop hit intraday and recovered by the close is not seen.
"""
import bisect
from datetime import date

from app.core import options_math as om


def mark(q, on_expiry=False):
    """A contract's price for the day: its close if it traded, else the exchange's settle price. On expiry
    day the settle column holds the underlying's settlement (current files) or 0 (old ones), so only the
    close is used there."""
    close, settle, vol = q
    if vol and close:
        return close
    return (close or None) if on_expiry else (settle or close or None)


def underlying(chain, d, e):
    """The index level a chain implies: the file's spot, else (expiry day, current files) the one settle
    value every row shares, else put-call parity on the traded strikes."""
    if chain.get("spot"):
        return chain["spot"]
    q = chain["q"]
    if d == e:
        s = {v[1] for v in q.values() if v[1]}
        if len(s) == 1:
            return s.pop()
    pairs = {}
    for (k, t), v in q.items():
        if v[2] and v[0]:
            pairs.setdefault(k, {})[t] = v[0]
    return om.parity_forward([(k, x.get("CE"), x.get("PE")) for k, x in pairs.items()], 0, 0)


def cycles(expiries, kind):
    """Every listed expiry ("weekly"), or the last one in each month ("monthly")."""
    exps = sorted(expiries)
    if kind != "monthly":
        return exps
    last = {}
    for e in exps:
        last[(e.year, e.month)] = e
    return sorted(last.values())


def _intrinsic(t, k, s):
    return max(s - k, 0.0) if t == "CE" else max(k - s, 0.0)


def run(days, s):
    """Backtest strategy `s` (see app/routers/options.py Backtest for the fields) over `days`."""
    dates = [d for d, _ in days]
    slip = s.get("slippage_pct", 0) / 100
    trades, skipped, warnings = [], {"no_entry": 0, "no_strike": 0, "illiquid": 0, "incomplete": 0}, 0
    for e in cycles({x for _, ch in days for x in ch}, s.get("expiry", "weekly")):
        want = date.fromordinal(e.toordinal() - s["entry_dte"])
        i = bisect.bisect_left(dates, want)
        if i == 0 and dates and dates[0] > want:  # the data starts after the entry day: don't enter late
            skipped["no_entry"] += 1
            continue
        while i < len(days) and dates[i] <= e and e not in days[i][1]:
            i += 1
        if i >= len(days) or dates[i] > e:
            skipped["no_entry"] += 1
            continue
        d0, ch = days[i][0], days[i][1][e]
        f = underlying(ch, d0, e)
        strikes = sorted({k for k, _ in ch["q"]})
        if not f or not strikes:
            skipped["no_entry"] += 1
            continue
        atm = strikes.index(om.atm_strike(f, strikes))
        legs, why = [], None
        for leg in s["legs"]:
            j = atm + leg["offset"]
            if not 0 <= j < len(strikes):
                why = "no_strike"
                break
            q = ch["q"].get((strikes[j], leg["type"]))
            px = mark(q, d0 == e) if q else None
            if not px or (q[2] or 0) < s.get("min_volume", 0):
                why = "illiquid"
                break
            sign = 1 if leg["side"] == "buy" else -1
            legs.append({"side": leg["side"], "type": leg["type"], "strike": strikes[j], "lots": leg["lots"],
                         "sign": sign, "entry": round(px * (1 + sign * slip), 2), "last": px})
        if why:
            skipped[why] += 1
            continue
        basis = abs(sum(l["sign"] * l["lots"] * l["entry"] for l in legs))
        pnl = lambda vals: sum(l["sign"] * l["lots"] * (v - l["entry"]) for l, v in zip(legs, vals))  # noqa: E731
        worst, exit_at, reason, held, vals = 0.0, None, None, 0, [l["entry"] for l in legs]
        for d, chains in days[i + (0 if d0 == e else 1):]:
            if d > e:
                break
            c = chains.get(e)
            held += d != d0
            if d == e:
                su = underlying(c, d, e) if c else None
                if su is None:
                    warnings += 1
                vals = [_intrinsic(l["type"], l["strike"], su) if su is not None else l["last"] for l in legs]
                exit_at, reason = d, "expiry"
                break
            vals = []
            for l in legs:
                q = c["q"].get((l["strike"], l["type"])) if c else None
                px = mark(q) if q else None
                if px is None:
                    warnings += 1  # no row: carry the last mark
                l["last"] = px or l["last"]
                vals.append(l["last"])
            p = pnl(vals)
            worst = min(worst, p)
            if s.get("stop_pct") and p <= -basis * s["stop_pct"] / 100:
                reason = "stop"
            elif s.get("target_pct") and p >= basis * s["target_pct"] / 100:
                reason = "target"
            elif s.get("max_days") and held >= s["max_days"]:
                reason = "days"
            if reason:
                vals = [v * (1 - l["sign"] * slip) for l, v in zip(legs, vals)]  # closing pays the spread too
                exit_at = d
                break
        if not exit_at:
            skipped["incomplete"] += 1  # data ends before this expiry
            continue
        pts = pnl(vals)
        worst = min(worst, pts)
        orders = len(legs) * (1 if reason == "expiry" else 2)
        cost = orders * s.get("cost_per_order", 0)
        lots = s.get("lot", 1)
        trades.append({
            "entry_date": d0.isoformat(), "exit_date": exit_at.isoformat(), "expiry": e.isoformat(),
            "reason": reason, "days": held, "underlying": round(f, 2),
            "legs": [{k: l[k] for k in ("side", "type", "strike", "lots", "entry")} | {"exit": round(v, 2)}
                     for l, v in zip(legs, vals)],
            "premium": round(sum(-l["sign"] * l["lots"] * l["entry"] for l in legs), 2),
            "points": round(pts, 2), "mae": round(worst * lots, 2), "costs": round(cost, 2),
            "pnl": round(pts * lots - cost, 2),
        })
    return {"trades": trades, "skipped": skipped, "warnings": warnings, "summary": summary(trades)}


def summary(trades):
    pnl = [t["pnl"] for t in trades]
    wins, losses = [p for p in pnl if p > 0], [p for p in pnl if p <= 0]
    eq, peak, dd, curve, by_year = 0.0, 0.0, 0.0, [], {}
    for t in sorted(trades, key=lambda t: t["exit_date"]):
        eq += t["pnl"]
        peak = max(peak, eq)
        dd = min(dd, eq - peak)
        curve.append({"date": t["exit_date"], "equity": round(eq, 2), "drawdown": round(eq - peak, 2)})
        y = t["exit_date"][:4]
        by_year[y] = round(by_year.get(y, 0) + t["pnl"], 2)
    n = len(pnl)
    return {
        "trades": n, "wins": len(wins), "win_rate": round(len(wins) / n * 100, 1) if n else None,
        "avg_win": round(sum(wins) / len(wins), 2) if wins else None,
        "avg_loss": round(sum(losses) / len(losses), 2) if losses else None,
        "expectancy": round(sum(pnl) / n, 2) if n else None, "total": round(sum(pnl), 2),
        "max_drawdown": round(dd, 2), "best": max(pnl) if pnl else None, "worst": min(pnl) if pnl else None,
        "costs": round(sum(t["costs"] for t in trades), 2), "by_year": by_year, "equity": curve,
    }


if __name__ == "__main__":
    D = date.fromisoformat
    E1, E2 = D("2026-01-08"), D("2026-01-15")

    def chain(spot, prices, d=None, e=None):
        """prices: {(strike, type): close}; all traded. On expiry day current files put the underlying in settle."""
        settle = spot if d is not None and d == e else None
        return {"q": {k: (v, settle if settle else v, 100) for k, v in prices.items()}, "spot": None}

    # parity: C - P at 100 = 3 -> forward 103 -> ATM 105 (strikes 5 apart)
    q = {(100, "CE"): 5.0, (100, "PE"): 2.0, (105, "CE"): 2.0, (105, "PE"): 6.0, (110, "CE"): 1.0, (110, "PE"): 7.5}
    assert underlying({"q": {k: (v, v, 1) for k, v in q.items()}, "spot": None}, D("2026-01-01"), E1) == 103.0
    assert cycles([D("2026-01-08"), D("2026-01-15"), D("2026-01-29"), D("2026-02-05")], "monthly") == [D("2026-01-29"), D("2026-02-05")]
    assert mark((0.0, 12.0, 0)) == 12.0 and mark((3.0, 24865.0, 0), on_expiry=True) == 3.0

    # a short ATM straddle on E1, entered 2 days before at 5 + 5, expiring at 102 (ATM 100):
    # call worth 2, put 0 -> +8 points, x lot 50 = 400, less 2 orders x 20 = 360
    days = [
        (D("2026-01-06"), {E1: chain(100, {(95, "CE"): 7.0, (95, "PE"): 2.0, (100, "CE"): 5.0, (100, "PE"): 5.0,
                                           (105, "CE"): 2.0, (105, "PE"): 7.0})}),
        (D("2026-01-07"), {E1: chain(101, {(95, "CE"): 7.0, (95, "PE"): 1.0, (100, "CE"): 4.0, (100, "PE"): 3.0,
                                           (105, "CE"): 1.0, (105, "PE"): 6.0})}),
        (D("2026-01-08"), {E1: chain(102, {(95, "CE"): 7.0, (95, "PE"): 0.05, (100, "CE"): 2.0, (100, "PE"): 0.05,
                                           (105, "CE"): 0.05, (105, "PE"): 3.0}, D("2026-01-08"), E1)}),
    ]
    s = {"legs": [{"side": "sell", "type": "CE", "offset": 0, "lots": 1}, {"side": "sell", "type": "PE", "offset": 0, "lots": 1}],
         "entry_dte": 2, "lot": 50, "cost_per_order": 20}
    r = run(days, s)
    t = r["trades"][0]
    assert (t["entry_date"], t["reason"], t["points"], t["pnl"], t["premium"]) == ("2026-01-06", "expiry", 8.0, 360.0, 10.0), t
    assert [l["exit"] for l in t["legs"]] == [2.0, 0.0]

    # target 25% of the 10 credit = 2.5: on 01-07 the straddle is worth 7 (+3) -> exits there, 4 orders
    r = run(days, s | {"target_pct": 25})
    t = r["trades"][0]
    assert (t["exit_date"], t["reason"], t["points"], t["pnl"]) == ("2026-01-07", "target", 3.0, 70.0), t

    # stop 10%: a long straddle (debit 10) at 7 on 01-07 is -3 -> stop; slippage 10% on both sides
    r = run(days, {**s, "legs": [{**l, "side": "buy"} for l in s["legs"]], "stop_pct": 10, "slippage_pct": 10, "cost_per_order": 0})
    t = r["trades"][0]
    assert t["reason"] == "stop" and [l["entry"] for l in t["legs"]] == [5.5, 5.5], t
    assert abs(t["points"] - ((4 * 0.9 - 5.5) + (3 * 0.9 - 5.5))) < 1e-9, t

    # offsets: sell the 105 call; illiquid leg skips the cycle; an expiry past the data is incomplete
    r = run(days, {**s, "legs": [{"side": "sell", "type": "CE", "offset": 1, "lots": 2}]})
    assert r["trades"][0]["legs"][0]["strike"] == 105 and r["trades"][0]["points"] == 4.0
    assert run(days, {**s, "min_volume": 1000})["skipped"]["illiquid"] == 1
    assert run(days, {**s, "legs": [{"side": "sell", "type": "CE", "offset": 5, "lots": 1}]})["skipped"]["no_strike"] == 1
    days2 = days + [(D("2026-01-13"), {E2: chain(100, {(100, "CE"): 3.0, (100, "PE"): 3.0})})]
    r = run(days2, s)
    assert len(r["trades"]) == 1 and r["skipped"]["incomplete"] == 1

    # summary: drawdown and expectancy
    sm = summary([{"pnl": 100, "exit_date": "2025-01-01", "costs": 0}, {"pnl": -300, "exit_date": "2025-02-01", "costs": 0},
                  {"pnl": 50, "exit_date": "2026-01-01", "costs": 0}])
    assert sm["max_drawdown"] == -300 and sm["expectancy"] == round(-150 / 3, 2) and sm["by_year"] == {"2025": -200, "2026": 50}
    print("options_backtest: all checks passed")
