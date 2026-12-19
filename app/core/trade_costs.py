"""What a trade really costs on Dhan, instead of one flat rate on everything.

The C++ engine only knows a flat `cost_bps` per side. `dhan_engine` wraps the function that calls it,
so every caller (backtest, sweep, walk-forward, Autopilot, its tuning) charges the same way:

  full runs (--json)  run twice: once to see the trades, then at the one rate that adds up to exactly
                      their real charges, so equity, drawdown and daily P&L are the engine's own.
                      Each trade gets its own cost as an 8th value.
  sweeps (--sweep)    keep no trades, so each result is charged on its average order size, corrected
                      by what the best one really pays (a mix of big and small orders hits the ₹20
                      cap differently from its average).

Rates: https://dhan.co/pricing (NSE cash, checked 16 Dec 2026). Pure; tests/trade_costs.selfcheck.py.
"""

#: Per side, % of traded value. `cap` = the most one order pays in brokerage, ₹.
INTRADAY = {"brokerage": 0.03, "cap": 20.0, "stt_buy": 0.0, "stt_sell": 0.025, "stamp_buy": 0.003}
DELIVERY = {"brokerage": 0.0, "cap": 0.0, "stt_buy": 0.1, "stt_sell": 0.1, "stamp_buy": 0.015}
EXCHANGE = 0.0030699 + 0.0001 + 0.0000001  # NSE transaction + SEBI turnover + IPFT, both sides
GST = 0.18  # on brokerage + exchange charges, not on STT or stamp duty
#: Extra loss per side from filling a little worse than the bar's price. A guess until real fills say.
SLIPPAGE_BPS = 2.0


def rates(interval="5m"):
    """1D positions are held overnight, so they pay delivery charges."""
    return DELIVERY if interval == "1D" else INTRADAY


def charges(buy, sell, r=INTRADAY, orders=1):
    """₹ for `orders` equal round trips that bought and sold this much in total."""
    if orders <= 0:
        return 0.0
    broker = sum(min(v / orders * r["brokerage"] / 100, r["cap"]) * orders for v in (buy, sell))
    taxed = broker + (buy + sell) * EXCHANGE / 100
    return taxed * (1 + GST) + (buy * (r["stt_buy"] + r["stamp_buy"]) + sell * r["stt_sell"]) / 100


def flat_bps(slippage_bps, interval="5m"):
    """The rate per side for an order small enough to miss the ₹20 cap - the most it can be. What the
    live engine is given, as it books costs while it trades."""
    return charges(5e3, 5e3, rates(interval)) + slippage_bps  # ₹ on a ₹10,000 turnover = bps


def trade_cost(t, slippage_bps, r=INTRADAY):
    """One engine trade [symbol, t_in, t_out, signed qty, px_in, px_out, gross], both its orders."""
    first, last = abs(t[3]) * t[4], abs(t[3]) * t[5]
    buy, sell = (first, last) if t[3] > 0 else (last, first)
    # ponytail: a partial exit counts as its own entry order too; no strategy here scales out
    return charges(buy, sell, r) + (first + last) * slippage_bps / 1e4


def recost_summary(s, rate_bps, slippage_bps, r=INTRADAY, scale=1.0):
    """A sweep's summary, run at `rate_bps`, with its costs redone. Drawdown and Sharpe keep the
    sweep's own rate, which is never lower than the real one."""
    n = s.get("trades") or 0
    if not n or rate_bps <= 0:
        return s
    turnover = s["costs"] / rate_bps * 1e4
    costs = charges(turnover / 2, turnover / 2, r, n) * scale + turnover * slippage_bps / 1e4
    net = s["net"] + s["costs"] - costs
    return {**s, "costs": costs, "net": net, "expectancy": net / n,
            **({"ret_dd": net / s["max_dd"]} if s.get("max_dd") else {})}


def dhan_engine(engine, slippage_bps, interval="5m"):
    """`engine(*args) -> JSON` with Dhan's charges and `slippage_bps` a side in place of any cost_bps
    it was given. None leaves it alone: the flat cost_bps a request asked for."""
    if slippage_bps is None:
        return engine
    r, rate = rates(interval), flat_bps(slippage_bps, interval)

    def call(*args):
        args = [a for a in args if not str(a).startswith("cost_bps=")]
        out = engine(*args, f"cost_bps={rate:.10g}")
        if "runs" in out:  # a sweep
            scale = 1.0
            best = max((x for x in out["runs"] if x["summary"].get("trades")), key=lambda x: x["summary"]["net"], default=None)
            if best:
                own = {k for k in best["params"]}
                rest = [a for a in args if not str(a).startswith(("--sweep=", "base.")) and str(a).split("=")[0] not in own]
                trades = engine(*rest, *(f"{k}={v:.12g}" for k, v in best["params"].items()), "--json").get("trades") or []
                guess = recost_summary(best["summary"], rate, 0, r)["costs"]
                scale = sum(trade_cost(t, 0, r) for t in trades) / guess if trades and guess else 1.0
            for run in out["runs"]:
                run["summary"] = recost_summary(run["summary"], rate, slippage_bps, r, scale)
            return out
        turnover = sum(abs(t[3]) * (t[4] + t[5]) for t in out.get("trades") or [])
        if turnover:
            exact = sum(trade_cost(t, slippage_bps, r) for t in out["trades"]) / turnover * 1e4
            out = engine(*args, f"cost_bps={exact:.10g}")
            # with compounding the sizes shift a hair on this pass; the difference is paise
            out["trades"] = [[*t, round(trade_cost(t, slippage_bps, r), 4)] for t in out["trades"]]
        out["slippage_bps"] = slippage_bps
        return out

    return call
