"""Simulator (simulator/). Run: .venv/bin/python tests/simulator.selfcheck.py - no network, no database.

The market and the pretend Dhan are checked everywhere. Running strategies needs macOS's sandbox and
.venv-playground, and the match with the playground needs playground/pullback_long and its prices."""
import shutil
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.core import playground as pg  # noqa: E402
from simulator import runner  # noqa: E402
from simulator.exchange import Account, Market, five_minute  # noqa: E402
from simulator.feeds.simulated import MINUTES, Simulated, load, midnight, sessions  # noqa: E402

# --- simulated prices ---
def two(seed, **kw):
    s = Simulated(seed, **kw)
    return [s.day(d) for d in sessions("2026-12-18", 2)]


a = two(5)
assert a == two(5) and a != two(6) and a != two(5, sectors=False)
for bars, moods in a:
    assert len(bars) == 15
    for sym, rows in bars.items():
        assert len(rows) == MINUTES and all(l <= min(o, c) and h >= max(o, c) and l > 0 and v > 0 for _, o, h, l, c, v in rows), sym
        assert moods[sym][0][2] == "quiet" and moods[sym][0][0] == 0 and moods[sym][-1][1] == MINUTES
assert {m[2] for _, p in two(5, mood="momentum") for plan in p.values() for m in plan} == {"momentum"}
assert sessions("2026-12-21", 2) == ["2026-12-18", "2026-12-21"], "weekends skipped"
wide = lambda mood: sum(max(b[2] for b in r) / min(b[3] for b in r) - 1 for bars, _ in two(3, mood=mood) for r in bars.values())  # noqa: E731
assert wide("momentum") > 2 * wide("quiet")
assert two(5, tune={"move": 1, "up": 0.5}) == a, "untouched tuning changes nothing"
move = lambda **kw: [r[-1][4] / r[0][1] - 1 for bars, _ in two(3, **kw) for r in bars.values()]  # noqa: E731
assert max(move(mood="crash")) < 0 < min(move(mood="rally")), "whole-market days take every stock along"
for day in load("days.json"):
    for bars, plans in two(4, mood=day, tune={"move": 4, "trend": 4, "gap": 5, "together": 3}):
        assert all(len(r) == MINUTES and min(b[3] for b in r) > 0 for r in bars.values())
        assert all(p[0][0] == 0 and p[-1][1] == MINUTES and all(x[1] == y[0] for x, y in zip(p, p[1:])) for p in plans.values()), day
size = lambda **t: sum(max(b[2] for b in r) / min(b[3] for b in r) - 1 for bars, _ in two(3, tune=t) for r in bars.values())  # noqa: E731
assert size(move=2) > 1.5 * size() and size(trend=3) > size()
assert all(m[3] == 1 for _, p in two(5, tune={"up": 1}) for plan in p.values() for m in plan)
assert {m[2] for _, p in two(5, tune={"chances": {n: int(n == "thin") for n in load("moods.json")}}) for plan in p.values() for m in plan} == {"thin"}
(_, h1, t1, _), (_, h2, t2, _) = (next(runner.simulated(1, 5, tune=t)) for t in (None, {"move": 3}))
assert h1 == h2 and t1 != t2, "the history before the run stays normal"
print("ok - same seed same day, valid bars, moods, days, tuning")

# --- the pretend Dhan ---
d0, at = midnight("2026-12-18"), lambda h, m, s=0: midnight("2026-12-18") + h * 3600 + m * 60 + s
rows = [[at(9, 15) + 60 * k, 100 + k, 102 + k, 99 + k, 101 + k, 10] for k in range(375)]
assert five_minute(rows)[0] == [at(9, 15), 100, 106, 99, 105, 50] and len(five_minute(rows)) == 75
m = Market({"1": [[d0 - 86400 + 55500, 90, 91, 89, 90.5, 1]]}, {"1": rows, "2": rows})
m.now = at(9, 12)
assert m.price("1") == 90.5 and m.price("2") is None and m.bars("1", d0, d0 + 86400) == []
m.now = at(9, 15)
assert m.price("1") == 100
m.now = at(9, 15, 20)
assert m.price("1") == 99, "an up minute dips first"
m.now = at(9, 20)
assert [b[0] for b in m.bars("1", d0, d0 + 86400)] == [at(9, 15)], "only bars that have closed"
order = lambda side, q, i="1", **kw: ("POST", "/orders", {"orderType": "MARKET", "transactionType": side, "quantity": q, "securityId": i, **kw})  # noqa: E731
x, y = Account(m, capital=1000, leverage=5), Account(m, capital=None)
assert x.reply(*order("BUY", 48))[0] == 400 and x.reply(*order("BUY", 40))[0] == 200 and x.reply(*order("BUY", 10))[1]["errorMessage"] == "Insufficient funds"
assert y.net == {} and y.reply(*order("BUY", 10_000))[0] == 200 and x.net == {"1": 40}, "accounts are separate"
m.now = at(10, 0)
assert x.pnl() == 40 * (145 - 105) and x.reply(*order("SELL", 40))[0] == 200 and x.pnl() == 1600
assert x.reply("GET", "/orders", {})[1][0]["averageTradedPrice"] == 105
assert x.reply(*order("BUY", 1, orderType="LIMIT"))[0] == 400 and x.reply("GET", "/fundlimit", {})[0] == 400 and len(x.refused) == 2
bad = Account(m, reject_pct=100)
assert bad.reply(*order("BUY", 1))[0] == 200 and bad.book[0]["orderStatus"] == "REJECTED" and not bad.net
assert Account(m, error_pct=100).reply("GET", "/orders", {})[0] == 503
m.now = at(15, 20)
assert y.opened["1"] == [at(9, 20), 10_000, 10_000 * 105]
assert [b[0] for b in m.chart("1")] == [at(9, 15) + 300 * k for k in range(74)] and m.chart("1")[-1][4] == m.price("1")
y.square_off()
assert y.net == {"1": 0} and y.fills[-1][4] == "square-off" and y.reply(*order("BUY", 1))[1]["errorMessage"].startswith("Market is closed")
print("ok - prices, orders, money, rejections, square-off")

if not shutil.which("sandbox-exec") or not pg.PYTHON.exists():
    print("skipped: running strategies needs macOS and .venv-playground")
    sys.exit(0)

# --- strategies, through the sandbox ---
TOY = """
import time, requests
H, U = {"access-token": "{{ACCESS_TOKEN}}"}, "https://api.dhan.co/v2"
ids = [x.split(":")[1] for x in "{{SYMBOLS}}".split(",")][:%d]
def order(side, i): requests.post(U + "/orders", headers=H, json={"orderType": "MARKET", "transactionType": side, "quantity": 5, "securityId": i})
for k in range(6):
    time.sleep(%d)
    for i in ids: order("BUY" if k %% 2 == 0 else "SELL", i)
print("bought and sold")
"""
toy = lambda n, every: {"name": "toy", "files": {"main.py": TOY % (n, every)}, "requirements": "", "vars": {}}  # noqa: E731
play = lambda names, scripts, days=2, **kw: runner.run(names, runner.simulated(days, 4), scripts=scripts, **kw)  # noqa: E731
A, B = toy(3, 1500), toy(2, 1700)
both = play(["a", "b"], {"a": A, "b": B})
assert both["a"]["summary"]["trades"] == 18 and both["b"]["summary"]["trades"] == 12 and not both["a"]["error"]
assert both["a"]["trades"] == play(["a"], {"a": A})["a"]["trades"] and both["b"]["trades"] == play(["b"], {"b": B})["b"]["trades"]
print("ok - two strategies together trade as each does alone")
t = time.monotonic()
paced = play(["a"], {"a": A}, days=1, pace=runner.Pace(6000))
assert paced["a"]["trades"] == both["a"]["trades"][:9] and time.monotonic() - t > 1.4
print("ok - the clock's speed changes nothing but the wait")
out = play(["bad", "a"], {"bad": {**A, "files": {"main.py": "import requests\nrequests.get('https://example.com')"}}, "a": A}, days=1)
assert "No internet" in out["bad"]["error"]["message"] and out["bad"]["error"]["line"] == 2 and out["a"]["summary"]["trades"] == 9
print("ok - no internet, and one strategy's crash leaves the other running")

# --- a real past day gives the playground's own trades ---
SYMBOLS = ["PERSISTENT", "LUPIN", "INFY", "RELIANCE"]
try:
    script = pg.read("pullback_long")
    from simulator.feeds import replay
    real = {s: replay.history(s, "2026-08-01", "2026-12-18") for s in SYMBOLS}
except (FileNotFoundError, ValueError) as e:
    print(f"skipped: the match with the playground ({e})")
    sys.exit(0)
script["vars"] = {**script["vars"], "PARAMS": "risk_rs=500", "MAX_LOSS": "1e12", "MAX_QTY": "1000000000", "MAX_ORDERS": "1000000000"}
ids = {x["symbol"]: x["id"] for x in load("stocks.json")}
days = sorted(set.intersection(*(set(h) for h in real.values())))[-10:]
fives = {s: {d: five_minute(r) for d, r in h.items()} for s, h in real.items()}
feed = ((d, {ids[s]: [b for e, r in h.items() if e < d for b in r] for s, h in fives.items()}, {ids[s]: h[d] for s, h in fives.items()}, None) for d in days)
mine = runner.run(["pullback_long"], feed, step=300, account={"capital": None}, scripts={"pullback_long": script})["pullback_long"]
bars = {s: [dict(zip(("time", "open", "high", "low", "close", "volume"), b), date=d) for d, r in h.items() for b in r] for s, h in fives.items()}
want = pg.run(script, bars, {s: ids[s] for s in SYMBOLS}, days, 2.0)
key = lambda t: (t[0], t[1] // 300, t[2] // 300, t[3], t[4], t[5])  # noqa: E731
assert not mine["error"] and want["trades"] and sorted(map(key, mine["trades"])) == sorted(map(key, want["trades"])), (len(mine["trades"]), len(want["trades"]))
print(f"ok - same {len(want['trades'])} trades as the playground over {len(days)} real days")
