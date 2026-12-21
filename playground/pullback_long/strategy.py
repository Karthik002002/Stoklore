"""pullback_long: a line-by-line port of src/strategies/pullback_long.hpp. Change both or neither,
then run parity.py: the C++ one is what gets backtested.

Long-only pullback in an uptrend: buy when price dips to the fast EMA and closes back above it while
the fast EMA is above the slow one and RSI >= rsi_lo. Stop atr_stop x ATR(14) below entry, target
target_r x that risk above it, both checked on the bar close. At most per_day entries per stock per
day and max_open positions at once. No entries after last_entry (HHMM); flat from 15:00.

Pure: no network, no clock. Times are IST-shifted epoch seconds, so t % 86400 is IST time of day.
"""
from typing import NamedTuple

DEFAULTS = {"fast": 20, "slow": 50, "rsi_len": 14, "rsi_lo": 40, "touch_pct": 0.1, "atr_stop": 2,
            "target_r": 1, "per_day": 1, "max_open": 15, "last_entry": 1430, "qty": 1, "risk_rs": 0}


class Bar(NamedTuple):
    t: int  # bar OPEN time; pass it to on_bar only once the bar has closed
    o: float
    h: float
    l: float
    c: float


def hm(h, m):
    return h * 3600 + m * 60


class _Stock:
    def __init__(self):
        self.f = self.s = self.prev = self.gain = self.loss = self.atr = 0.0
        self.n, self.day, self.entries = 0, -1, 0
        self.holding = False
        self.stop = self.target = 0.0


class PullbackLong:
    def __init__(self, params=None):
        params = params or {}
        if unknown := set(params) - set(DEFAULTS):
            raise ValueError(f"unknown strategy params: {sorted(unknown)}")
        p = {**DEFAULTS, **params}
        if p["risk_rs"] > 0 and p["atr_stop"] <= 0:
            raise ValueError("risk_rs needs atr_stop > 0")
        self.af, self.as_ = 2 / (p["fast"] + 1), 2 / (p["slow"] + 1)
        self.rsi_lo, self.rsi_a = p["rsi_lo"], 1 / max(1.0, p["rsi_len"])
        self.atr_stop, self.target_r, self.touch = p["atr_stop"], p["target_r"], p["touch_pct"] / 100
        self.risk_rs, self.qty = p["risk_rs"], int(p["qty"])
        self.per_day, self.max_open = int(p["per_day"]), int(p["max_open"])
        cutoff = int(p["last_entry"])
        self.cutoff = hm(cutoff // 100, cutoff % 100)
        self.warmup = max(int(p["slow"]), int(1 / self.rsi_a) + 1)
        self.stocks = {}
        self.open_count = 0

    def holding(self, sym):
        """Does the strategy still want this position? False means it should be flat."""
        return sym in self.stocks and self.stocks[sym].holding

    def _exit(self, s):
        if s.holding:
            s.holding = False
            self.open_count -= 1
        return 0

    def on_bar(self, sym, b, position):
        """One completed bar + shares held now (orders still working included).
        Returns the position wanted (0 = be flat), or None for no change."""
        s = self.stocks.setdefault(sym, _Stock())
        if s.n == 0:
            s.f = s.s = s.prev = b.c
            s.atr = b.h - b.l
        s.n += 1
        fast_before = s.f
        s.f += self.af * (b.c - s.f)
        s.s += self.as_ * (b.c - s.s)
        d = b.c - s.prev
        tr = max(b.h - b.l, abs(b.h - s.prev), abs(b.l - s.prev))
        s.gain += self.rsi_a * (max(d, 0.0) - s.gain)  # Wilder smoothing
        s.loss += self.rsi_a * (max(-d, 0.0) - s.loss)
        s.atr += (tr - s.atr) / 14
        s.prev = b.c

        day = b.t // 86400
        if day != s.day:
            s.day, s.entries = day, 0
        if s.holding and not position:  # refused, rejected or squared off: no longer ours
            self._exit(s)
        if s.n < self.warmup:
            return None

        tod = b.t % 86400
        if tod >= hm(15, 0):
            return self._exit(s)
        if s.holding:
            return self._exit(s) if b.c <= s.stop or b.c >= s.target else None

        rsi = 100 - 100 / (1 + s.gain / s.loss) if s.loss > 0 else 100.0
        uptrend = s.f > s.s and b.c > s.s
        dipped = b.l <= fast_before * (1 + self.touch)  # the fast EMA from before this bar
        reclaimed = b.c > s.f and b.c > b.o
        if not uptrend or not dipped or not reclaimed or rsi < self.rsi_lo or tod > self.cutoff:
            return None
        if s.entries >= self.per_day or self.open_count >= self.max_open or s.atr <= 0:
            return None

        risk = self.atr_stop * s.atr
        shares = int(self.risk_rs / risk) if self.risk_rs > 0 else self.qty
        if shares <= 0:
            return None
        s.stop, s.target = b.c - risk, b.c + self.target_r * risk  # off the signal close, not the fill
        s.holding = True
        self.open_count += 1
        s.entries += 1
        return shares
