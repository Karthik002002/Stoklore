"""Learns how each stock normally behaves from its last year of real 1-minute bars -> profile.json.

    .venv/bin/python -m simulator.calibrate          learn, save and show the comparison
    .venv/bin/python -m simulator.calibrate --check  only compare the saved profile with real data

`move`, `volume` and `gap` are then tuned until simulated days match real ones in the middle (median)
of daily range, volume and opening gap. Checked on a different seed from the one tuned on."""
import json
import sys
from datetime import date, timedelta
from statistics import median

import numpy as np

from simulator.feeds.simulated import HERE, MINUTES, OPEN, Simulated, load, sessions

TUNE, CHECK = 11, 99  # seeds
DAYS = 250


def facts(days):
    """What a list of sessions (each a list of 1m bars) looks like."""
    rng = [max(b[2] for b in d) / min(b[3] for b in d) - 1 for d in days]
    gaps = [abs(b[0][1] / a[-1][4] - 1) for a, b in zip(days, days[1:])]
    return {"range": median(rng), "volume": median(sum(b[5] for b in d) for d in days), "gap": median(gaps)}


def simulate(seed, n=DAYS, **kw):
    s, out = Simulated(seed, **kw), {}
    for day in sessions("2026-12-18", n):
        for sym, rows in s.day(day)[0].items():
            out.setdefault(sym, []).append(rows)
    return out


def learn():
    from simulator.feeds import replay

    end = date.today()
    start = (end - timedelta(days=380)).isoformat()
    real = {}
    for x in load("stocks.json"):
        days = replay.history(x["symbol"], start, end.isoformat())
        real[x["symbol"]] = {d: b for d, b in days.items() if len(b) >= 300}
        real[x["symbol"]] = dict(sorted(real[x["symbol"]].items())[-DAYS:])
    return real


def shape(real):
    """Each stock's price, time-of-day shape, and how much of its move is the market's and sector's."""
    stocks = load("stocks.json")
    moves, out = {}, {}
    for x in stocks:
        sym, per_min, vol = x["symbol"], [[] for _ in range(25)], [[] for _ in range(25)]
        for rows in real[sym].values():
            by_t = {(b[0] % 86400 - OPEN) // 60: b for b in rows}
            for k, b in by_t.items():
                if 0 < k < MINUTES:  # the first minute holds the gap's aftershock
                    per_min[k // 15].append(abs(b[4] / b[1] - 1))
                    vol[k // 15].append(b[5])
            for a in range(0, 375, 15):  # 15-minute moves: long enough for stocks to move together
                if a in by_t and a + 14 in by_t:
                    moves.setdefault(sym, {})[(b[0] // 86400, a)] = by_t[a + 14][4] / by_t[a][1] - 1
        m, v = np.array([np.mean(q) for q in per_min]), np.array([np.mean(q) for q in vol])
        out[sym] = {"price": round(list(real[sym].values())[-1][-1][4], 2), "move": float(m.mean() * 1.25),
                    "move_by_time": (m / m.mean()).round(3).tolist(), "volume": 1.0, "volume_by_time": (v / v.sum()).round(5).tolist(), "gap": 0.004}
    keys = sorted(set.intersection(*(set(m) for m in moves.values())))
    syms = [x["symbol"] for x in stocks]
    z = np.array([[moves[s][k] for k in keys] for s in syms])
    z = (z - z.mean(1, keepdims=True)) / z.std(1, keepdims=True)
    for i, s in enumerate(syms):  # against the other 14, so a stock isn't compared with itself
        others = np.delete(z, i, 0).mean(0)
        out[s]["market"] = round(float(np.clip(np.corrcoef(z[i], others)[0, 1], 0, 0.9)), 3)
    c = np.corrcoef(z)
    same = [c[i, j] - out[a]["market"] * out[b]["market"] for i, a in enumerate(syms) for j, b in enumerate(syms)
            if i < j and stocks[i]["sector"] == stocks[j]["sector"]]
    share = float(np.sqrt(max(0.0, np.mean(same))))  # one figure for all: too few pairs a sector for more
    for s in syms:
        out[s]["sector"] = round(min(share, (0.95 - out[s]["market"] ** 2) ** 0.5), 3)
    return out


def table(real, sim):
    worst = 0
    print(f"{'stock':<12}{'range real':>11}{'sim':>7}{'gap real':>10}{'sim':>7}{'volume real':>13}{'sim':>12}")
    for s in real:
        a, b = facts(list(real[s].values())), facts(sim[s])
        print(f"{s:<12}{a['range']:>11.2%}{b['range']:>7.2%}{a['gap']:>10.2%}{b['gap']:>7.2%}{a['volume']:>13,.0f}{b['volume']:>12,.0f}")
        worst = max(worst, *(abs(b[k] / a[k] - 1) for k in a))
    print(f"furthest off: {worst:.0%}")
    return worst


def main():
    real = learn()
    if "--check" not in sys.argv:
        profile = shape(real)
        want = {s: facts(list(d.values())) for s, d in real.items()}
        for _ in range(6):
            got = simulate(TUNE, profile=profile)
            for s, p in profile.items():
                g = facts(got[s])
                p["move"] *= want[s]["range"] / g["range"]
                p["volume"] *= want[s]["volume"] / g["volume"]
                p["gap"] *= want[s]["gap"] / g["gap"]
        for p in profile.values():
            p["move"], p["gap"], p["volume"] = round(p["move"], 7), round(p["gap"], 6), round(p["volume"])
        (HERE / "profile.json").write_text("{\n" + ",\n".join(f"  {json.dumps(s)}: {json.dumps(p)}" for s, p in profile.items()) + "\n}\n")
    table(real, simulate(CHECK))


if __name__ == "__main__":
    main()
