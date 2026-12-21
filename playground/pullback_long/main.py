"""Runs strategy.py on completed 5-minute bars from Dhan. The Dhan Cloud counterpart of src/live.cpp.

Paper unless the variable PAPER is exactly 0. Paper mode places no orders: it fills at the next bar's
open like the backtester, so today's paper trades can be checked against build/backtest.

Dhan Cloud has no environment variables and no files: it replaces the double-brace names below with
the values from its Env Variables / Global Variables tabs. So nothing is saved here, and a restart
rebuilds its state from today's bars plus (live) the orders Dhan holds with our correlation IDs.
"""
import base64
import json
import signal
import time
from dataclasses import dataclass

import requests

from strategy import Bar, PullbackLong, hm

VARS = {
    "ACCESS_TOKEN": "{{ACCESS_TOKEN}}",
    "CLIENT_ID": "{{CLIENT_ID}}",
    "PAPER": "{{PAPER}}",
    "SYMBOLS": "{{SYMBOLS}}",
    "PARAMS": "{{PARAMS}}",
    "MAX_LOSS": "{{MAX_LOSS}}",
    "MAX_QTY": "{{MAX_QTY}}",
    "MAX_ORDERS": "{{MAX_ORDERS}}",
    "SQUARE_OFF": "{{SQUARE_OFF}}",
}
DEFAULTS = {
    "PAPER": "1",
    # security IDs from Dhan's scrip master; scripts/secid.sh prints this line for other stocks
    "SYMBOLS": "FSL:14304,RAIN:15337,QPOWER:29711,GLENMARK:7406",
    "PARAMS": "qty=1",  # strategy params, plus cost_bps
    "MAX_LOSS": "2000",
    "MAX_QTY": "100",
    "MAX_ORDERS": "40",
    "SQUARE_OFF": "1515",
}

BASE_URL = "https://api.dhan.co/v2"
IST = 19800
BAR = 300
WARMUP_DAYS = 85   # calendar days of earlier bars, so the EMAs forget their seed; Dhan allows 90 per request
SETTLE = 3         # seconds after a bar ends before asking for it
BAR_WAIT = 20      # stop waiting for a stock's bar after this long: it may simply not have traded
MAX_LAG = 60       # never enter on a bar that closed longer ago than this
ORDER_WAIT = 30    # cancel an order still unfilled after this, and the gap between exit attempts
LTP_EVERY = 5      # price check for MAX_LOSS while holding
DONE = {"TRADED", "REJECTED", "CANCELLED", "EXPIRED", "NOT_FOUND"}
# errors where Dhan certainly did not take the order; anything else is "unknown", never resent
REFUSED = {"DH-901", "DH-902", "DH-903", "DH-904", "DH-905", "DH-906", "DH-907"}


class ApiError(Exception):
    pass


def setting(name):
    raw = VARS[name].strip()
    return DEFAULTS.get(name, "") if not raw or raw.startswith("{" * 2) else raw  # unset: not replaced


def log(msg):
    text, token = str(msg), setting("ACCESS_TOKEN")
    print(time.strftime("[%H:%M:%S] ", time.gmtime(time.time() + IST)) + (text.replace(token, "***") if token else text), flush=True)


class Dhan:
    def __init__(self, client, token, http=None):
        self.client, self.http = client, http or requests.Session()
        self.headers = {"access-token": token, "client-id": client, "Content-Type": "application/json", "Accept": "application/json"}

    def call(self, method, path, body=None):
        try:
            r = self.http.request(method, BASE_URL + path, headers=self.headers, json=body, timeout=10)
        except requests.RequestException as e:
            raise ApiError(f"{method} {path}: {type(e).__name__}") from None
        try:
            return r.status_code, r.json()
        except ValueError:
            return r.status_code, {}

    def rows(self, path):
        code, data = self.call("GET", path)
        if code != 200 or not isinstance(data, list):
            raise ApiError(f"GET {path}: {code} {data}")
        return data

    def bars(self, secid, since, now):
        """Completed bars only: one that is still forming is dropped here."""
        day = lambda t: time.strftime("%Y-%m-%d", time.gmtime(t))
        code, d = self.call("POST", "/charts/intraday", {
            "securityId": secid, "exchangeSegment": "NSE_EQ", "instrument": "EQUITY", "interval": "5",
            "fromDate": day(since), "toDate": day(now + 86400)})
        if isinstance(d, dict) and d.get("errorCode") == "DH-907":
            return []  # "no data present": a holiday, or before the first bar
        if code != 200 or not isinstance(d, dict) or "timestamp" not in d:
            raise ApiError(f"bars {secid}: {code} {d}")
        rows = zip(d["timestamp"], d["open"], d["high"], d["low"], d["close"])
        bars = [Bar(int(r[0]) + IST, *map(float, r[1:])) for r in rows if None not in r]
        return sorted(b for b in bars if b.t + BAR <= now and b.t % 86400 >= hm(9, 15))

    def ltp(self, secids):
        code, d = self.call("POST", "/marketfeed/ltp", {"NSE_EQ": [int(i) for i in secids]})
        if code != 200 or "data" not in d:
            raise ApiError(f"ltp: {code} {d}")
        return {i: float(q["last_price"]) for i, q in d["data"].get("NSE_EQ", {}).items() if q.get("last_price")}

    def intraday_net(self, secid):
        return sum(int(p["netQty"]) for p in self.rows("/positions")
                   if str(p["securityId"]) == secid and p["productType"] == "INTRADAY" and p["exchangeSegment"] == "NSE_EQ")


@dataclass
class Order:
    corr: str
    sym: str
    secid: str
    side: int  # +1 buy, -1 sell
    qty: int
    t: int     # when it was decided; paper fills replace it with the fill bar's time
    status: str = "UNKNOWN"
    id: str = ""
    filled: int = 0
    avg: float = 0.0
    misses: int = 0
    cancel_t: int = 0

    @property
    def done(self):
        return self.status in DONE


class Trader:
    def __init__(self, api, symbols, params, paper=True, max_loss=2000.0, max_qty=100, max_orders=40,
                 square_off=hm(15, 15), sleep=time.sleep):
        params = dict(params)
        self.cost_bps = params.pop("cost_bps", 3)
        self.strat = PullbackLong(params)
        self.api, self.symbols, self.paper, self.sleep = api, dict(symbols), paper, sleep
        self.max_loss, self.max_qty, self.max_orders, self.square_off = max_loss, max_qty, max_orders, square_off
        self.orders = {}      # correlation id -> Order; ours only, today only
        self.last = {}        # symbol -> last price
        self.seen = {}        # symbol -> last bar processed
        self.halted = False   # no new entries; exits keep working
        self.flat_all = False  # close everything we opened
        self.next_ltp = self.pulled = self.day = 0
        self.tried, self.quiet = {}, False

    # --- positions and P&L, all derived from our own orders ---

    def position(self, sym, before):
        """What the strategy sees at time `before`: fills plus orders still working."""
        return sum(o.side * (o.filled if o.done else o.qty) for o in self.orders.values() if o.sym == sym and o.t < before)

    def held(self, sym):
        return sum(o.side * o.filled for o in self.orders.values() if o.sym == sym)

    def working(self, sym=None):
        return [o for o in self.orders.values() if not o.done and sym in (None, o.sym)]

    def holdings(self):
        return {s: q for s in {o.sym for o in self.orders.values()} if (q := self.held(s)) > 0}

    def equity(self):
        e = sum(-o.side * o.filled * o.avg - o.filled * o.avg * self.cost_bps / 1e4 for o in self.orders.values())
        return e + sum(q * self.last.get(s, 0) for s, q in self.holdings().items())

    def trades(self):
        """Closed trades: (symbol, time in, time out, qty, price in, price out)."""
        out, entry = [], {}
        for o in sorted((o for o in self.orders.values() if o.filled), key=lambda o: (o.t, -o.side)):
            if o.side > 0:
                entry[o.sym] = o
            elif o.sym in entry:
                out.append((o.sym, entry[o.sym].t, o.t, o.filled, entry[o.sym].avg, o.avg))
        return out

    # --- limits ---

    def halt(self, why, flatten=False):
        if not self.halted or (flatten and not self.flat_all):
            log(f"HALT: {why}" + (" - closing our positions" if flatten else " - no new entries today, exits still run"))
        self.halted = True
        self.flat_all = self.flat_all or flatten

    def check_loss(self):
        if not self.flat_all and (pnl := self.equity()) < -self.max_loss:
            self.halt(f"max loss hit, pnl {pnl:.2f}", flatten=True)

    def enter(self, sym, qty, now):
        why = ("halted" if self.halted else
               f"MAX_ORDERS {self.max_orders}" if len(self.orders) >= self.max_orders else
               f"MAX_QTY {self.max_qty}" if qty > self.max_qty else
               "square-off time" if now % 86400 >= self.square_off else
               "" if self.paper else self.broker_blocks(sym))
        if why:
            log(f"RISK refused BUY {qty} {sym}: {why}")
        else:
            self.send(sym, self.symbols[sym], 1, qty, now)

    def broker_blocks(self, sym):
        """Live entries only: Dhan must agree that nothing is open in this stock, whoever opened it."""
        try:
            self.refresh()
            if self.halted:
                return "halted"
            if self.held(sym) or self.working(sym):
                return "we already have a position or order"
            net = self.api.intraday_net(self.symbols[sym])
            return f"Dhan shows an intraday position of {net} that is not ours" if net else ""
        except ApiError as e:
            return f"cannot check Dhan first ({e})"

    def exits(self, now):
        """Sell whatever we hold that the strategy no longer wants. Not subject to the order limits."""
        for sym, qty in self.holdings().items():
            if self.working(sym) or (self.strat.holding(sym) and not self.flat_all):
                continue
            secid = next(o.secid for o in self.orders.values() if o.sym == sym)
            if not self.paper:
                if now - self.tried.get(sym, 0) < ORDER_WAIT:
                    continue
                self.tried[sym] = now
                try:
                    net = self.api.intraday_net(secid)  # you or Dhan's own square-off may have closed it
                except ApiError as e:
                    log(f"EXIT {sym} waiting, cannot read positions: {e}")
                    continue
                if net < qty:
                    log(f"EXIT {sym}: we bought {qty} but Dhan shows {net}; selling only what is there")
                    qty = max(net, 0)
                if not qty:
                    continue
            self.send(sym, secid, -1, qty, now)

    # --- orders ---

    def send(self, sym, secid, side, qty, now):
        # H marks a sell caused by a halt, so a restart knows to stay halted
        tag = "B" if side > 0 else "H" if self.halted and self.flat_all else "S"
        corr = time.strftime(f"pl%Y%m%d-{secid}-{tag}-%H%M%S", time.gmtime(now))
        if corr in self.orders:
            return
        o = self.orders[corr] = Order(corr, sym, secid, side, qty, now)
        log(f"{'PAPER' if self.paper else 'ORDER'} {'BUY' if side > 0 else 'SELL'} {qty} {sym} @~{self.last.get(sym, 0):.2f}  {corr}  pnl {self.equity():.2f}")
        if self.paper:
            return
        try:
            code, d = self.api.call("POST", "/orders", {
                "dhanClientId": self.api.client, "correlationId": corr, "transactionType": "BUY" if side > 0 else "SELL",
                "exchangeSegment": "NSE_EQ", "productType": "INTRADAY", "orderType": "MARKET", "validity": "DAY",
                "securityId": secid, "quantity": qty, "price": 0, "disclosedQuantity": 0, "afterMarketOrder": False})
        except ApiError as e:
            code, d = 0, {"errorMessage": str(e)}
        d = d if isinstance(d, dict) else {}
        if code == 200 and d.get("orderId"):
            o.id, o.status = str(d["orderId"]), d.get("orderStatus") or "TRANSIT"
            if o.status == "TRADED":
                o.status = "PENDING"  # fill quantity and price come from the order book
            log(f"  accepted {corr} id {o.id} {o.status}")
        elif 400 <= code < 500 and d.get("errorCode") in REFUSED:
            o.status = "REJECTED"
        if o.status == "REJECTED":
            self.halt(f"{corr} rejected ({code}) {d}")
        elif o.status == "UNKNOWN":
            self.halt(f"{corr} result unknown ({code}) {d}; looking it up, not resending")

    def refresh(self):
        """Read our orders back from Dhan. Also picks up orders from before a restart."""
        now = self.now
        prefix, found = time.strftime("pl%Y%m%d-", time.gmtime(now)), set()
        for r in self.api.rows("/orders"):
            corr = r.get("correlationId") or ""
            if not corr.startswith(prefix):
                continue
            found.add(corr)
            o = self.orders.get(corr)
            if not o:
                secid, (tag, hms) = str(r["securityId"]), corr.split("-")[2:4]
                sym = next((s for s, i in self.symbols.items() if i == secid), r.get("tradingSymbol") or secid)
                at = now - now % 86400 + int(hms[:2]) * 3600 + int(hms[2:4]) * 60 + int(hms[4:6])
                o = self.orders[corr] = Order(corr, sym, secid, 1 if r["transactionType"] == "BUY" else -1, int(r["quantity"]), at)
                log(f"found our order {corr}: {r['transactionType']} {o.qty} {sym} {r['orderStatus']}")
                if tag == "H":
                    self.halt("it was halted earlier today", flatten=True)
            before = (o.status, o.filled)
            o.id, o.status = str(r.get("orderId") or o.id), r["orderStatus"]
            o.filled = int(r.get("filledQty") or (o.qty if o.status == "TRADED" else 0))
            o.avg = float(r.get("averageTradedPrice") or o.avg or self.last.get(o.sym, 0))
            if (o.status, o.filled) != before:
                log(f"  {corr} {o.status} filled {o.filled}/{o.qty} @ {o.avg:.2f}")
                if o.status == "REJECTED":
                    self.halt(f"{corr} rejected: {r.get('omsErrorDescription')}")
        for o in self.working():
            if o.status == "UNKNOWN" and o.corr not in found:
                o.misses += 1
                if o.misses >= 3 and now - o.t >= ORDER_WAIT:
                    o.status = "NOT_FOUND"
                    log(f"  {o.corr} never reached Dhan")

    def chase(self, now):
        """Follow working orders; cancel one that does not fill (API market orders go out as limits)."""
        if self.paper or not self.working():
            return
        self.refresh()
        for o in self.working():
            if o.id and now - max(o.t, o.cancel_t) >= ORDER_WAIT:
                o.cancel_t = now
                log(f"  cancelling unfilled {o.corr}: {self.api.call('DELETE', '/orders/' + o.id)[0]}")

    def paper_fill(self, sym, b):
        """As the backtester: at this bar's open, or everything flat at the open from 15:15."""
        closing = b.t % 86400 >= hm(15, 15)
        for o in self.working(sym):
            if closing:
                o.status = "CANCELLED"
            elif b.t >= o.t:
                o.status, o.filled, o.avg, o.t = "TRADED", o.qty, b.o, b.t
        if closing and (qty := self.held(sym)):
            corr = f"paper-close-{sym}-{b.t}"
            self.orders[corr] = Order(corr, sym, self.symbols[sym], -1, qty, b.t, "TRADED", filled=qty, avg=b.o)

    # --- bars ---

    def feed(self, sym, b, now):
        """One completed bar. Earlier days only warm up the indicators."""
        closed, today = b.t + BAR, b.t >= self.day
        if self.paper:
            self.paper_fill(sym, b)
        self.last[sym], self.seen[sym] = b.c, b
        if b.t % 86400 < hm(15, 15):  # the backtester hides later bars from the strategy; so must we
            want = self.strat.on_bar(sym, b, self.position(sym, closed))
            if want and today:
                if self.paper:
                    self.enter(sym, want, closed)
                elif now - closed <= MAX_LAG:
                    self.enter(sym, want, now)
                elif not self.position(sym, now + 1):
                    log(f"skipped BUY {want} {sym}: its bar closed {now - closed}s ago")
        if self.paper and today:  # live does both once per tick, on current prices
            self.check_loss()
            self.exits(closed)

    def feed_all(self, bars, now):
        order = list(self.symbols)  # same stock order as the files given to the backtester
        for sym, b in sorted(bars, key=lambda x: (x[1].t, order.index(x[0]))):
            self.feed(sym, b, now)

    def pull(self, now):
        """Once per 5-minute boundary: fetch the bar that just closed for every stock, then act."""
        edge = now - now % BAR
        if self.pulled >= edge or now - edge < SETTLE or not hm(9, 20) <= edge % 86400 <= hm(15, 30):
            return
        new, failed = [], False
        for sym, secid in self.symbols.items():
            done = self.seen[sym]
            got = self.fresh.get(sym)
            if not got or got[-1].t < edge - BAR:
                try:
                    got = self.fresh[sym] = [b for b in self.api.bars(secid, now, now) if b.t >= done.t]
                except ApiError as e:
                    failed = True
                    log(e)
                self.sleep(0.25)  # data API limit: 5 requests a second
            if got and got[0].t == done.t and got[0] != done:
                log(f"note: Dhan revised {sym}'s bar after we used it: {done} -> {got[0]}")
            new += [(sym, b) for b in got or [] if b.t > done.t]
        complete = all((self.fresh.get(s) or [self.seen[s]])[-1].t >= edge - BAR for s in self.symbols)
        if not complete and now - edge < BAR_WAIT:
            return  # ask again next tick
        self.pulled, self.fresh = edge, {}
        self.quiet = not failed and all(b.t < self.day for b in self.seen.values()) and not new
        self.feed_all(new, now)

    # --- session ---

    def start(self, now):
        self.now, self.day, self.fresh = now, now - now % 86400, {}
        if not self.paper:
            self.retry(self.refresh, "cannot read today's orders, so cannot know what we hold")
        bars = []
        for sym, secid in list(self.symbols.items()):
            got = self.retry(lambda: self.api.bars(secid, now - WARMUP_DAYS * 86400, now), f"no history for {sym}", fatal=False)
            if got and len(got) >= self.strat.warmup:
                bars += [(sym, b) for b in got]
            else:
                log(f"{sym} dropped for today: {len(got or [])} bars of history")
                del self.symbols[sym]
            self.sleep(0.25)
        if not self.symbols and not self.holdings():
            raise SystemExit("no stock has usable history")
        self.feed_all(bars, now)
        log(f"{'PAPER' if self.paper else 'LIVE'} {' '.join(self.symbols)}: {len(bars)} bars loaded, holding {self.holdings()}, orders {len(self.orders)}")

    def retry(self, fn, why, fatal=True):
        for wait in (1, 2, 4, 8, 0):
            try:
                return fn()
            except ApiError as e:
                log(e)
                self.sleep(wait)
        if fatal:
            raise SystemExit(why)

    def tick(self, now):
        """Called about once a second. False once there is nothing left to do today."""
        self.now = now
        steps = [self.chase, self.prices, self.pull, self.exits]
        if now % 86400 >= self.square_off:
            self.flat_all = True
        for step in steps:  # one failing call must not stop the others, above all the exits
            try:
                step(now)
            except Exception as e:  # including a reply shaped differently from Dhan's docs
                log(f"{step.__name__} failed: {type(e).__name__} {e}")
        if self.quiet and now % 86400 >= hm(9, 45) and not self.orders:
            log("no bars today: market holiday?")
            return False
        return now % 86400 < hm(15, 30) + BAR_WAIT

    def prices(self, now):
        if now >= self.next_ltp and (held := self.holdings()):
            self.next_ltp = now + LTP_EVERY
            ids = {o.secid: o.sym for o in self.orders.values() if o.sym in held}
            for secid, px in self.api.ltp(ids).items():
                self.last[ids[secid]] = px
            self.check_loss()

    def finish(self):
        for t in self.trades():
            log("TRADE " + ",".join(map(str, t)))
        log(f"done. pnl {self.equity():.2f} after estimated costs, orders {len(self.orders)}, still held {self.holdings()}")


def token_expiry(token):
    """The exp claim of Dhan's JWT as IST-shifted seconds, or None."""
    try:
        part = token.split(".")[1]
        return int(json.loads(base64.urlsafe_b64decode(part + "=" * (-len(part) % 4)))["exp"]) + IST
    except (IndexError, KeyError, ValueError, TypeError):
        return None


def run(trader, clock, sleep):
    def stop(*_):
        raise KeyboardInterrupt

    signal.signal(signal.SIGTERM, stop)
    try:
        trader.start(clock())
        while trader.tick(clock()):
            sleep(1)
    except KeyboardInterrupt:  # as live.cpp: a stop closes our positions, if we are given the time
        if not trader.paper:
            trader.halt("stop signal", flatten=True)
            for _ in range(20):
                if not trader.holdings() and not trader.working():
                    break
                trader.tick(clock())
                sleep(1)
    trader.finish()


def build(http=None, sleep=time.sleep):
    token, client = setting("ACCESS_TOKEN"), setting("CLIENT_ID")
    if not token or not client:
        raise SystemExit("ACCESS_TOKEN and CLIENT_ID are not set")
    symbols = dict(x.strip().split(":") for x in setting("SYMBOLS").split(","))
    if not all(i.isdigit() for i in symbols.values()):
        raise SystemExit("SYMBOLS entries must be SYMBOL:securityId")
    params = {k: float(v) for k, v in (x.split("=") for x in setting("PARAMS").split())}
    off = int(setting("SQUARE_OFF"))
    return Trader(Dhan(client, token, http), symbols, params, paper=setting("PAPER") != "0", max_loss=float(setting("MAX_LOSS")),
                  max_qty=int(setting("MAX_QTY")), max_orders=int(setting("MAX_ORDERS")), square_off=hm(off // 100, off % 100), sleep=sleep)


def main():
    clock = lambda: int(time.time()) + IST
    trader, now = build(), clock()
    expiry = token_expiry(setting("ACCESS_TOKEN"))
    if expiry and expiry <= now:
        raise SystemExit("the access token has expired: sign in to Dhan Cloud, then run again")
    if not expiry:
        log("warning: cannot tell when the access token expires")
    elif expiry < now - now % 86400 + hm(15, 30):
        trader.halt("the access token expires before 15:30")  # what we hold is still managed
    run(trader, clock, time.sleep)


if __name__ == "__main__":
    main()
