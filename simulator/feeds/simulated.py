"""Made-up 1-minute bars that behave like the real stocks (profile.json) but never happened.

Each minute's move = the stock's usual size for that time of day x (market + sector + its own part)
x its mood (moods.json), plus the mood's trend. Same seed and settings = the same bars, always.

Moods, all in units of the stock's usual 1-minute move: `move` size of the noise, `trend` drift a
minute (up or down at random), `pull` how hard it goes back to where the mood began, `reverse` the
trend turns halfway and runs this much harder the other way, `jump` one sudden move of this many.

Days (days.json) script a whole session instead: `steps` of [minutes, mood, direction, strength], where
strength multiplies the mood's trend and jump. `way` is the day's direction (0 = a coin toss), the steps'
directions are relative to it, `together` means every stock shares it, and `gap` adds to the opening gap,
in usual gaps. Each stock's steps start up to 5 minutes early or late.

`tune` (TUNE) bends any of it: multipliers for the size of moves, trends, volume, opening gaps, how much
stocks move together and how long a mood lasts; `up`, the chance a direction is up; and `chances`, the
mix of moods. Left alone, it changes nothing.
"""
import json
import math
from datetime import date, timedelta
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parents[1]
MINUTES = 375
OPEN = 9 * 3600 + 15 * 60
TICK = 0.05
TUNE = {"move": 1, "trend": 1, "volume": 1, "gap": 1, "together": 1, "length": 1, "up": 0.5, "chances": None}


def load(name):
    return json.loads((HERE / name).read_text())


def sessions(end, n):
    """The `n` weekdays up to and including `end` (ISO), oldest first. Holidays don't exist here."""
    d, out = date.fromisoformat(end), []
    while len(out) < n:
        if d.weekday() < 5:
            out.append(d.isoformat())
        d -= timedelta(days=1)
    return out[::-1]


def midnight(day):
    return (date.fromisoformat(day) - date(1970, 1, 1)).days * 86400


class Simulated:
    """Call day() once per session, in order: prices carry on from the day before."""

    def __init__(self, seed, stocks=None, profile=None, moods=None, sectors=True, start_quiet=True, mood=None, tune=None):
        self.rng = np.random.default_rng(seed)
        self.stocks = stocks or load("stocks.json")
        self.profile = profile or load("profile.json")
        self.moods = moods or load("moods.json")
        days = load("days.json")
        if mood and mood not in self.moods and mood not in days:
            raise ValueError(f"mood must be one of {', '.join([*self.moods, *days])}")
        self.only, self.script = (None, days[mood]) if mood in days else (mood, None)
        self.sectors, self.start_quiet = sectors, start_quiet
        self.retune(tune)
        self.last = {s["symbol"]: self.profile[s["symbol"]]["price"] for s in self.stocks}

    def _fat(self, n):
        """Random moves with the odd big one, sized like a normal's (Student t, 4 degrees)."""
        return self.rng.standard_t(4, n) / math.sqrt(2)

    def retune(self, tune):
        """From the next day() on."""
        self.tune = {**TUNE, **(tune or {})}
        chances = self.tune["chances"] or {}
        self.chances = np.array([chances.get(n, m["chance"]) for n, m in self.moods.items()], float)
        if self.chances.sum() <= 0 or self.chances.min() < 0:
            raise ValueError("Give at least one mood a chance")

    def _way(self):
        return 1 if self.rng.random() < self.tune["up"] else -1

    def _scripted(self, way):
        """One stock's day from days.json."""
        out, at, due = [], 0, 0
        for minutes, name, turn, strength in self.script["steps"]:
            due += minutes
            end = MINUTES if due >= MINUTES else due + int(self.rng.integers(-5, 6))
            jump = float(self.rng.uniform(*self.moods[name]["jump"])) if "jump" in self.moods[name] else 0.0
            out.append((at, end, name, way * turn, jump, strength))
            at = end
        return out

    def _plan(self):
        """One stock's moods for a day: [(first minute, last minute, name, direction, jump, strength)]."""
        rng, names, p, tune = self.rng, list(self.moods), self.chances, self.tune
        quiet = self.start_quiet and (not tune["chances"] or p[names.index("quiet")] > 0)
        out, at = [], 0
        while at < MINUTES:
            name = self.only or ("quiet" if not at and quiet else names[rng.choice(len(names), p=p / p.sum())])
            m = self.moods[name]
            end = min(MINUTES, at + max(1, round(int(rng.integers(m["minutes"][0], m["minutes"][1] + 1)) * tune["length"])))
            jump = float(rng.uniform(*m["jump"])) if "jump" in m else 0.0
            out.append((at, end, name, self._way(), jump, 1))
            at = end
        return out

    def day(self, day):
        """{symbol: [[t, o, h, l, c, volume], ...]} for one session, and {symbol: its moods}."""
        t0 = midnight(day) + OPEN
        market, gap_market = self._fat(MINUTES), self._fat(1)[0]
        sector = {s: (self._fat(MINUTES), self._fat(1)[0]) for s in sorted({x["sector"] for x in self.stocks})}
        bars, plans, tune, script = {}, {}, self.tune, self.script
        shared = script and script["together"] and (script["way"] or self._way())
        for x in self.stocks:
            sym, p = x["symbol"], self.profile[x["symbol"]]
            wm, ws = p["market"], p["sector"] if self.sectors else 0.0
            if tune["together"] != 1:
                wm, ws = wm * tune["together"], ws * tune["together"]
                most = math.hypot(wm, ws) / 0.97
                wm, ws = (wm / most, ws / most) if most > 1 else (wm, ws)
            own = math.sqrt(max(0.0, 1 - wm * wm - ws * ws))
            sec, gap_sec = sector[x["sector"]]
            noise = wm * market + ws * sec + own * self._fat(MINUTES)
            wick = np.abs(self.rng.normal(0, 0.45, (MINUTES, 2)))
            crowd = self.rng.lognormal(-0.18, 0.6, MINUTES)
            sigma = p["move"] * np.repeat(p["move_by_time"], 15)
            volume = p["volume"] * np.repeat(p["volume_by_time"], 15) / 15
            gap = p["gap"] * (wm * gap_market + ws * gap_sec + own * self._fat(1)[0])
            rows, plans[sym] = [], self._plan() if not script else self._scripted(shared or script["way"] or self._way())
            if script:
                gap += script["gap"] * p["gap"] * plans[sym][0][3] * script["steps"][0][2]
            px = self.last[sym] * math.exp(gap * tune["gap"])
            for a, b, name, way, jump, strength in plans[sym]:
                m, anchor, half = self.moods[name], math.log(px), (a + b) // 2
                for k in range(a, b):
                    s = sigma[k]
                    r = m["move"] * tune["move"] * noise[k] * s + way * m["trend"] * strength * tune["trend"] * s * (-m["reverse"] if "reverse" in m and k >= half else 1)
                    r += way * jump * strength * tune["move"] * s if k == a else 0
                    r -= m.get("pull", 0) * (math.log(px) - anchor)
                    r = min(max(r, -0.1), 0.1)
                    o, px = px, max(1.0, px * math.exp(r))  # weeks of crashes must not reach zero
                    wide = s * m["move"] * tune["move"]
                    hi, lo = max(o, px) * math.exp(wick[k, 0] * wide), min(o, px) * math.exp(-wick[k, 1] * wide)
                    o2, h2, l2, c2 = (round(round(v / TICK) * TICK, 2) for v in (o, hi, lo, px))
                    rows.append([t0 + 60 * k, o2, h2, l2, c2, max(1, int(volume[k] * m["volume"] * tune["volume"] * crowd[k]))])
            self.last[sym], bars[sym] = px, rows
        return bars, plans
