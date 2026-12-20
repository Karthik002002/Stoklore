"""A run you can watch: what the Simulator page starts (app/services/simulator.py).

    python -m simulator.live      settings in <OUT>/live/settings.json

It is a process of its own, so it carries on when you leave the page or the API restarts. It writes all
the page shows to live/state.json a few times a second, and reads speed, pause and stop from
live/control.json. Only what has already happened is written: no later price or mood."""
import json
import re
import time
import traceback
from collections import Counter

from app.core import playground as pg
from simulator import runner
from simulator.feeds.simulated import load, midnight

LIVE = runner.OUT / "live"
EVERY = 0.25  # seconds between writes
LOG_LINES = 400
REFUSED = re.compile(r"refused .*?: (.+)")


def write(path, data):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data))
    tmp.replace(path)  # a reader never sees half a file


class Watched:
    def __init__(self, settings):
        self.s, self.pace = settings, runner.Pace(settings["speed"])
        self.stocks = load("stocks.json")
        self.symbols = {x["id"]: x["symbol"] for x in self.stocks}
        self.names = settings["strategies"]
        self.scripts = {n: pg.read(n) for n in self.names}
        self.log = {n: [] for n in self.names}
        self.refused = {n: Counter() for n in self.names}
        self.done = {n: [] for n in self.names}  # trades of finished days
        self.equity = {n: [] for n in self.names}
        self.state = {"status": "running", "settings": settings, "stocks": [], "strategies": [], "runs": {}, "error": None}
        self.market, self.live, self.gone, self.day, self.day_no, self.moods = None, [], {}, None, 0, None
        self.wrote, self.asked, self.marked = 0.0, 0.0, 0

    def on_log(self, name, text):
        for line in text.splitlines():
            if line:
                self.log[name] = [*self.log[name][-LOG_LINES:], line]
                if m := REFUSED.search(line):
                    self.refused[name][m[1]] += 1

    def on_day(self, day, market, live, moods):
        for s in self.live:  # bank the day before
            if s.error:
                self.gone[s.name] = self.strategy(s)  # it sits out the rest, but its card stays
            self.done[s.name] = self.done[s.name] + self.trades(s)
        self.market, self.day, self.moods, self.marked = market, day, moods, 0
        self.live, self.day_no = live, self.day_no + 1
        market.now = midnight(day) + 9 * 3600 + 10 * 60

    def trades(self, s):
        return [[*t, round(pg.trade_costs.trade_cost(t, runner.SLIPPAGE), 4)] for t in pg.trades_of(s.account.fills, self.symbols)]

    def strategy(self, s):
        a, now = s.account, self.market.now
        today, held = self.trades(s), []
        for i, q in a.net.items():
            if q:
                since, n, cost = a.opened[i]
                px = self.market.price(i)
                held.append({"symbol": self.symbols.get(i, i), "qty": q, "avg": cost / n, "price": px, "since": since, "gross": q * px - cost,
                             # bought, not yet sold: half of what the round trip would cost
                             "cost": pg.trade_costs.trade_cost([0, 0, 0, q, cost / n, px], runner.SLIPPAGE) / 2})
        costs = sum(t[7] for t in today) + sum(h["cost"] for h in held)
        day_net = a.pnl() - costs
        before = self.done[s.name]
        net = day_net + sum(t[6] - t[7] for t in before)
        if now // 300 != self.marked // 300 or not self.equity[s.name]:
            self.equity[s.name].append([now, round(net, 2)])
        try:
            max_loss = float(self.scripts[s.name]["vars"].get("MAX_LOSS", ""))
        except ValueError:
            max_loss = None
        return {"name": s.name, "net": net, "day_net": day_net, "costs": costs + sum(t[7] for t in before), "positions": held,
                "used": sum(abs(h["qty"]) * h["price"] for h in held), "buying_power": (a.capital or 0) * a.leverage, "max_loss": max_loss,
                "trades": before + today, "equity": self.equity[s.name], "log": self.log[s.name], "error": s.error,
                "refused": self.refused[s.name].most_common(3), "refused_count": self.refused[s.name].total()}

    def snapshot(self):
        m = self.market
        minute = (m.now - midnight(self.day) - 9 * 3600 - 15 * 60) / 60
        stocks = []
        for x in self.stocks:
            past = m.fives.get(x["id"], [])
            prev = next((b[4] for b in reversed(past) if b[0] < midnight(self.day)), None)
            moods = [[a, min(b, int(minute) + 1), name] for a, b, name, *_ in (self.moods or {}).get(x["symbol"], []) if a <= max(0, minute)]
            stocks.append({"symbol": x["symbol"], "size": x["size"], "sector": x["sector"], "prev": prev, "price": m.price(x["id"]),
                           "bars": m.chart(x["id"]), "moods": moods})
        self.state.update(now=m.now, day=self.day, day_no=self.day_no, speed=self.pace.speed, paused=self.pace.paused, stocks=stocks,
                          strategies=[*self.gone.values(), *(self.strategy(s) for s in self.live)])
        self.marked = m.now

    def tick(self):
        t = time.monotonic()
        if t - self.asked >= 0.1:
            self.asked = t
            try:
                c = json.loads((LIVE / "control.json").read_text())
                self.pace.speed, self.pace.paused, self.pace.stop = c["speed"], c["paused"], c["stop"]
            except (OSError, ValueError, KeyError):
                pass  # unchanged
        if t - self.wrote >= EVERY or self.market.now // 300 != self.marked // 300:
            self.snapshot()
            if t - self.wrote >= EVERY:
                self.wrote = t
                write(LIVE / "state.json", self.state)

    def run(self):
        s = self.s
        if s["source"] == "past":
            feed = runner.replayed(start=s["start"], end=s["end"])
        else:
            feed = runner.simulated(s["days"], s["seed"], mood=s["mood"], tune=s.get("tune"))
        out = runner.run(self.names, feed, account={"capital": s["capital"], "reject_pct": s["reject"], "error_pct": s["errors"]},
                         on_log=self.on_log, scripts=self.scripts, pace=self.pace, on_day=self.on_day, tick=self.tick)
        self.snapshot()
        if s["source"] == "past":
            s["days"] = self.day_no
        runner.save(out, {**s, "stopped": self.pace.stop})
        self.state.update(status="stopped" if self.pace.stop else "finished", runs={n: r["id"] for n, r in out.items()})
        write(LIVE / "state.json", self.state)


def main():
    w, settings = None, json.loads((LIVE / "settings.json").read_text())
    try:
        w = Watched(settings)
        w.run()
    except Exception as e:  # noqa: BLE001 - whatever it was, the page has to hear about it
        traceback.print_exc()
        state = w.state if w else {"stocks": [], "strategies": [], "runs": {}, "settings": settings}
        write(LIVE / "state.json", {**state, "status": "failed", "error": str(e) or type(e).__name__})


if __name__ == "__main__":
    main()
