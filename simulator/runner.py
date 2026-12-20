"""Runs Dhan Cloud strategies (playground/<name>/) together against one pretend market.

    .venv/bin/python -m simulator.runner pullback_long --days 5 --seed 7
    .venv/bin/python -m simulator.runner pullback_long other --speed 60 --mood momentum
    .venv/bin/python -m simulator.runner pullback_long --replay 2026-12-18

--speed 1 is real time, 60 a day in about 6 minutes, 0 (default) as fast as it goes. The clock jumps from
one strategy's wake-up to the next, in order, so speed never changes the result. Orders are pretend:
nothing here can reach a broker. Results go to local_data/simulator/ in the run-file format."""
import argparse
import json
import os
import queue
import shutil
import subprocess
import tempfile
import threading
import time
from datetime import date
from pathlib import Path

from app.core import playground as pg
from simulator.exchange import SQUARE_OFF, Account, Market, five_minute
from simulator.feeds.simulated import HERE, Simulated, load, midnight, sessions

OUT = Path(os.environ.get("SIMULATOR_DIR", pg.REPO / "local_data" / "simulator"))
WARMUP = 60  # sessions of bars before the first day: main.py asks for 85 calendar days
FIRST = "2026-12-21"  # the first made-up session's date; a fixed one, so a seed always gives the same run
SLIPPAGE = 2.0  # bps a side
STUCK = 120  # seconds a strategy may think without calling Dhan or sleeping


class Strategy:
    """One strategy's process for one day, and its account."""

    def __init__(self, name, script, symbols, day, account, on_log):
        self.name, self.account, self.on_log, self.error, self.log = name, account, on_log, None, []
        self.work = str(Path(tempfile.mkdtemp(prefix="simulator-")).resolve())
        # PAPER 0: its orders must reach the pretend Dhan for there to be fills
        values = {**script["vars"], "PAPER": "0", "SYMBOLS": ",".join(f"{s}:{i}" for s, i in symbols.items()), **pg.STAND_IN}
        for f, text in script["files"].items():
            Path(self.work, f).write_text(pg.fill(text, values))
        ours = Path(self.work, "_host")  # apart from the strategy's files, so an error names its line, not ours
        ours.mkdir()
        shutil.copy(pg.RUNNER, ours / "playground_runner.py")
        shutil.copy(HERE / "host.py", ours / "host.py")
        self.proc = subprocess.Popen(
            ["sandbox-exec", "-p", pg.sandbox(self.work), str(pg.PYTHON), "-I", "-B", "_host/host.py", str(day)],
            cwd=self.work, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
            env={"PATH": "/usr/bin:/bin", "HOME": self.work, "TZ": "UTC", "LANG": "en_US.UTF-8"})
        self.lines = queue.Queue()
        threading.Thread(target=self._read, daemon=True).start()
        self.msg = None
        self.next()

    def _read(self):
        for line in self.proc.stdout:
            self.lines.put(line)
        self.lines.put(None)

    def next(self):
        """Waits for what it wants next: self.msg has "at", or is None once its day is over."""
        while True:
            try:
                line = self.lines.get(timeout=STUCK)
            except queue.Empty:
                return self._over({"message": f"No Dhan call or sleep for {STUCK} seconds: stopped", "traceback": ""})
            if line is None:
                return self._over({"message": "The strategy's process died", "traceback": self.proc.stderr.read()[-2000:]})
            msg = json.loads(line)
            if "log" in msg:
                self.log.append(msg["log"])
                self.on_log(self.name, msg["log"])
            elif "end" in msg:
                return self._over(msg["end"])
            else:
                self.msg = msg
                return None

    def _over(self, error):
        self.msg, self.error = None, error
        self.close()

    def answer(self, msg):
        try:
            self.proc.stdin.write(json.dumps(msg) + "\n")
            self.proc.stdin.flush()
        except BrokenPipeError:
            pass  # next() finds out why
        self.next()

    def close(self):
        if self.proc.poll() is None:
            self.proc.kill()
        self.proc.wait()
        shutil.rmtree(self.work, ignore_errors=True)


class Pace:
    """How fast the market's clock runs. `speed`, `paused` and `stop` may change at any moment."""

    def __init__(self, speed=0):
        self.speed, self.paused, self.stop = speed, False, False
        self.anchor = None  # (real time, market time, speed, market) the waiting is measured from

    def until(self, market, at, tick):
        """Waits as long as it should take to reach `at`, moving market.now along. False = stopped."""
        while not self.stop and (self.paused or self.speed):
            tick()  # may change the speed or pause, so they are read after it
            real, a = time.monotonic(), self.anchor
            if self.paused:
                self.anchor = None
                time.sleep(0.05)
                continue
            if not self.speed:
                break
            if not a or a[2] != self.speed or a[3] is not market:
                a = self.anchor = (real, market.now or at, self.speed, market)
            t = a[1] + (real - a[0]) * self.speed
            if t >= at:
                break
            market.now = max(market.now, int(t))
            time.sleep(min(0.05, (at - t) / self.speed))
        return not self.stop


def run_day(market, strategies, pace=None, tick=lambda: None):
    """Plays one session: always the strategy that wakes first goes next. `tick` is called as time moves."""
    pace = pace or Pace()
    while awake := [s for s in strategies if s.msg]:
        s = min(awake, key=lambda x: x.msg["at"])
        at = s.msg["at"]
        if not pace.until(market, at, tick):
            break
        market.now = max(market.now, int(at))
        for x in strategies:
            x.account.square_off()
        tick()
        call = s.msg.get("call")
        s.answer({"reply": s.account.reply(*call)} if call else {})
    for s in strategies:
        s.close()
    if pace.stop:
        for s in strategies:
            s.account.close("stopped")
        return
    market.now = max(market.now, market.now - market.now % 86400 + SQUARE_OFF)
    for s in strategies:
        s.account.square_off()  # it ended early holding something: Dhan closes it at 15:20


def simulated(days, seed, tune=None, **kw):
    """`tune` bends only the days played: the history before them stays normal.
    A longer run starts with the same days as a shorter one. Yields (day, {id: earlier 5m rows}, {id: today's 1m rows}, moods) for each session."""
    ids = {x["symbol"]: x["id"] for x in load("stocks.json")}
    sim, past = Simulated(seed, **kw), {i: [] for i in ids.values()}
    ahead = date.fromordinal(date.fromisoformat(FIRST).toordinal() + 2 * days + 2).isoformat()
    later = [d for d in sessions(ahead, 2 * days + 2) if d > FIRST][:days - 1]
    for n, day in enumerate(sessions(FIRST, WARMUP + 1) + later):
        if n == WARMUP:
            sim.retune(tune)
        bars, moods = sim.day(day)
        today = {ids[s]: rows for s, rows in bars.items()}
        if n >= WARMUP:
            yield day, {i: list(rows) for i, rows in past.items()}, today, moods
        for i, rows in today.items():
            past[i] += five_minute(rows)


def replayed(days=None, start=None, end=None):
    """Real days: the ones named, or every one there is from `start` to `end`."""
    from simulator.feeds import replay

    ids = {x["symbol"]: x["id"] for x in load("stocks.json")}
    start, end = start or days[0], end or days[-1]
    before = date.fromordinal(date.fromisoformat(start).toordinal() - 90).isoformat()
    real = {ids[s]: replay.history(s, before, end) for s in ids}
    days = days or sorted({d for h in real.values() for d in h if d >= start})
    if not days:
        raise ValueError(f"No prices from {start} to {end}: holidays, or not downloaded yet")
    for day in days:
        today = {i: h[day] for i, h in real.items() if day in h}
        if not today:
            raise ValueError(f"No prices for {day}: a holiday, or not downloaded yet")
        yield day, {i: [b for d, rows in h.items() if d < day for b in five_minute(rows)] for i, h in real.items()}, today, None


def run(names, feed, speed=0, slippage_bps=SLIPPAGE, account=None, step=60, on_log=lambda n, t: None, scripts=None, pace=None,
        on_day=lambda day, market, strategies, moods: None, tick=lambda: None):
    """Runs every strategy over the feed's days -> {name: a run file's dict}."""
    pace = pace or Pace(speed)
    ids = {x["symbol"]: x["id"] for x in load("stocks.json")}
    symbols = {i: s for s, i in ids.items()}
    scripts = scripts or {n: pg.read(n) for n in names}
    got = {n: {"fills": [], "logs": {}, "refused": set(), "error": None} for n in names}
    days, moods, t0 = [], {}, time.monotonic()
    for day, history, today, mood in feed:
        if pace.stop:
            break
        days.append(day)
        moods[day] = mood and {s: [[a, b, m, way] for a, b, m, way, *_ in plan] for s, plan in mood.items()}
        market, live = Market(history, today, step), []
        here = {symbols.get(i, i): i for i in today}
        try:
            for k, n in enumerate(names):
                if not got[n]["error"]:
                    live.append(Strategy(n, scripts[n], here, midnight(day), Account(market, seed=f"{day}{k}", **(account or {})), on_log))
            on_day(day, market, live, mood)
            run_day(market, live, pace, tick)
        finally:
            for s in live:
                s.close()
        for s in live:
            g = got[s.name]
            g["fills"] += s.account.fills
            g["logs"][midnight(day)] = "".join(s.log)
            g["refused"] |= s.account.refused
            g["error"] = s.error and {**s.error, "day": midnight(day)}
    out = {}
    for n in names if days else []:
        g = got[n]
        trades = [[*t, round(pg.trade_costs.trade_cost(t, slippage_bps), 4)] for t in pg.trades_of(g["fills"], symbols)]
        res = {"trades": trades, "logs": g["logs"], "refused": sorted(g["refused"]), "squared_off": sum(f[4] == "square-off" for f in g["fills"])}
        rep = pg.report(scripts[n], res, days, list(ids), {}, slippage_bps, {"mode": "dates", "years": None, "start": days[0], "end": days[-1]},
                        round((time.monotonic() - t0) * 1000))
        rep.update(id=rep["id"].replace("pg-", "sim-", 1), label=f"Simulator · {n}", error=g["error"], moods=moods)
        out[n] = rep
    return out


def save(done, settings):
    """Writes each strategy's run file, with the settings that made it."""
    OUT.mkdir(parents=True, exist_ok=True)
    for rep in done.values():
        rep["simulator"] = settings
        (OUT / f"{rep['id']}.json").write_text(json.dumps(rep))


def main():
    p = argparse.ArgumentParser(prog="simulator.runner", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("strategies", nargs="+", help="folders in playground/")
    p.add_argument("--days", type=int, default=1)
    p.add_argument("--seed", type=int, default=1, help="same seed, same market")
    p.add_argument("--speed", type=float, default=0)
    p.add_argument("--mood", help=f"one mood all day: {', '.join(load('moods.json'))}; or a scripted day: {', '.join(load('days.json'))}")
    p.add_argument("--tune", type=json.loads, help='e.g. \'{"move": 2, "up": 0.8, "chances": {"choppy": 40}}\' (feeds/simulated.py)')
    p.add_argument("--no-sectors", action="store_true", help="stocks of a sector no longer move together")
    p.add_argument("--replay", nargs="+", metavar="DAY", help="real past days instead")
    p.add_argument("--capital", type=float, default=100_000)
    p.add_argument("--reject", type=float, default=0, metavar="PCT", help="orders the exchange turns down")
    p.add_argument("--errors", type=float, default=0, metavar="PCT", help="calls Dhan fails to answer")
    p.add_argument("--quiet", action="store_true", help="results only, not the strategies' logs")
    a = p.parse_args()
    if len(set(a.strategies)) < len(a.strategies) or a.days < 1 or a.speed < 0:
        p.error("name each strategy once, with --days 1 or more and --speed 0 or more")
    try:
        feed = replayed(sorted(a.replay)) if a.replay else simulated(a.days, a.seed, sectors=not a.no_sectors, mood=a.mood, tune=a.tune)
        log = (lambda n, t: None) if a.quiet else (lambda n, t: print("".join(f"{n} | {x}\n" for x in t.splitlines() if x), end="", flush=True))
        done = run(a.strategies, feed, a.speed, account={"capital": a.capital, "reject_pct": a.reject, "error_pct": a.errors},
                   on_log=log, on_day=lambda d, *_: print(f"--- {d}", flush=True))
    except (ValueError, FileNotFoundError) as e:
        raise SystemExit(str(e)) from None
    past = sorted(a.replay or [])
    save(done, {"source": "past" if past else "sim", "days": len(past) or a.days, "start": past[0] if past else None,
                "end": past[-1] if past else None, "seed": a.seed, "mood": a.mood, "tune": a.tune, "capital": a.capital, "reject": a.reject, "errors": a.errors})
    for n, rep in done.items():
        s = rep["summary"]
        print(f"{n}: {s['trades']} trades, before costs {s['gross']:,.0f}, costs {s['costs']:,.0f}, net {s['net']:,.0f}  -> {OUT / rep['id']}.json")
        if rep["error"]:
            print(f"  stopped: {rep['error']['message']}\n{rep['error']['traceback']}")
    if not a.replay:
        print("Made-up prices: this shows how a strategy behaves, not whether it makes money.")


if __name__ == "__main__":
    main()
