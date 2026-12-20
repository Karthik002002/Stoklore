"""The pretend Dhan: one market shared by every strategy, and a separate account for each.

It answers from bars already loaded, never past its clock, and has no code that can reach a real
broker. Times are IST-shifted seconds (t % 86400 = IST time of day), as everywhere in Stoklore.

A market order fills in full at once at the price of that moment. Slippage isn't in the fill: it is
charged with the costs (app/core/trade_costs.py), as for every other run.
"""
import bisect
import calendar
import random
import time

IST = 19800
BAR = 300
SQUARE_OFF = 15 * 3600 + 20 * 60
DONE = ("TRADED", "REJECTED", "CANCELLED")


def five_minute(rows):
    """1-minute rows -> 5-minute ones, on the 09:15 grid."""
    out = []
    for t, o, h, l, c, v in rows:
        if out and out[-1][0] == t - t % BAR:
            b = out[-1]
            b[2], b[3], b[4], b[5] = max(b[2], h), min(b[3], l), c, b[5] + v
        else:
            out.append([t - t % BAR, o, h, l, c, v])
    return out


class Market:
    """`history`: {id: 5m rows} of earlier days. `today`: {id: rows} of `step` seconds each."""

    def __init__(self, history, today, step=60):
        self.today, self.step, self.now = today, step, 0
        self.times = {i: [b[0] for b in rows] for i, rows in today.items()}
        self.fives = {i: history.get(i, []) + (five_minute(rows) if step != BAR else rows) for i, rows in today.items()}
        self.five_times = {i: [b[0] for b in rows] for i, rows in self.fives.items()}

    def price(self, i):
        """The price right now. Inside a 1-minute bar it walks open -> one extreme -> the other ->
        close; a 5-minute bar only offers its open, as the playground and the C++ backtester do."""
        k = bisect.bisect_right(self.times.get(i, []), self.now) - 1
        if k < 0:
            old = self.fives.get(i, [])
            n = bisect.bisect_right(self.five_times.get(i, []), self.now - BAR)
            return old[n - 1][4] if n else None
        t, o, h, l, c, _ = self.today[i][k]
        into = self.now - t
        if into >= self.step:
            return c
        if self.step == BAR:
            return o
        path = (o, l, h, c) if c >= o else (o, h, l, c)
        leg, f = divmod(into / self.step * 3, 1)
        a, b = path[int(leg)], path[int(leg) + 1]
        return round(round((a + (b - a) * f) / 0.05) * 0.05, 2)

    def chart(self, i):
        """Today's 5-minute bars so far, the last one still forming. Nothing later is in it."""
        rows = []
        for b in self.today.get(i, []):
            if b[0] + self.step > self.now:
                if b[0] <= self.now:
                    px = self.price(i)
                    rows.append([b[0], b[1], max(b[1], px), min(b[1], px), px, int(b[5] * (self.now - b[0]) / self.step)])
                break
            rows.append(b)
        return five_minute(rows)

    def bars(self, i, lo, hi):
        ts, rows = self.five_times.get(i, []), self.fives.get(i, [])
        return [b for b in rows[bisect.bisect_left(ts, lo):bisect.bisect_left(ts, hi)] if b[0] + BAR <= self.now]


class Account:
    """One strategy's orders, positions and money. `capital` None = no money check."""

    def __init__(self, market, capital=100_000.0, leverage=5.0, reject_pct=0.0, error_pct=0.0, seed=0):
        self.market, self.capital, self.leverage = market, capital, leverage
        self.reject_pct, self.error_pct, self.rng = reject_pct, error_pct, random.Random(seed)
        self.book, self.net, self.fills, self.refused, self.squared, self.cash = [], {}, [], set(), False, 0.0
        self.opened = {}  # {id: [when, shares, what they cost]} of what is held

    def fill(self, i, qty, tag):
        px = self.market.price(i)
        held = self.net.get(i, 0)
        self.net[i] = held + qty
        if not held or held * self.net[i] < 0:  # opened, or flipped to the other side
            self.opened[i] = [self.market.now, self.net[i], self.net[i] * px]
        elif held * qty > 0:
            self.opened[i][1:] = [self.net[i], self.opened[i][2] + qty * px]
        else:  # closed some: the rest keeps its average price
            t, n, cost = self.opened[i]
            self.opened[i] = [t, self.net[i], cost / n * self.net[i]]
        self.cash -= qty * px
        self.fills.append([self.market.now, i, qty, px, tag])
        return px

    def pnl(self):
        """Before costs, open positions at the current price."""
        return self.cash + sum(q * self.market.price(i) for i, q in self.net.items() if q)

    def square_off(self):
        if not self.squared and self.market.now % 86400 >= SQUARE_OFF:
            self.squared = True
            self.close("square-off")

    def close(self, tag):
        """Sells (or buys back) everything held, at the price right now."""
        for i, q in list(self.net.items()):
            if q:
                self.fill(i, -q, tag)

    def blocked(self, i, qty):
        """Why an order can't be taken, or None. Reducing a position is never short of money."""
        held, px = self.net.get(i, 0), self.market.price(i)
        if px is None:
            return "Unknown security"
        if not 9 * 3600 + 15 * 60 <= self.market.now % 86400 < SQUARE_OFF:
            return "Market is closed for intraday orders"
        if self.capital is not None and abs(held + qty) > abs(held):
            used = sum(abs(q + (qty if j == i else 0)) * self.market.price(j) for j, q in {i: 0, **self.net}.items())
            if used > (self.capital + self.pnl()) * self.leverage:
                return "Insufficient funds"
        return None

    def refuse(self, what):
        self.refused.add(what)
        return 400, {"errorType": "Input_Exception", "errorCode": "DH-905", "errorMessage": f"Not available in the simulator: {what}"}

    def reply(self, method, path, body):
        """(HTTP status, JSON) as Dhan would answer."""
        if self.rng.random() * 100 < self.error_pct:
            return 503, {"errorType": "Server_Error", "errorMessage": "Service unavailable"}
        m = self.market
        if (method, path) == ("POST", "/charts/intraday"):
            if str(body.get("interval")) != "5":
                return self.refuse(f"{body.get('interval')}-minute bars (only 5)")
            day = lambda k: calendar.timegm(time.strptime(str(body[k])[:10], "%Y-%m-%d"))  # noqa: E731
            done = m.bars(str(body.get("securityId")), day("fromDate"), day("toDate"))
            if not done:
                return 400, {"errorType": "Data_Error", "errorCode": "DH-907", "errorMessage": "No data present"}
            c = list(zip(*done))
            return 200, {"timestamp": [t - IST for t in c[0]], "open": c[1], "high": c[2], "low": c[3], "close": c[4], "volume": c[5]}
        if (method, path) == ("POST", "/marketfeed/ltp"):
            got = {str(i): {"last_price": px} for i in body.get("NSE_EQ", []) if (px := m.price(str(i))) is not None}
            return 200, {"data": {"NSE_EQ": got}, "status": "success"}
        if (method, path) == ("GET", "/positions"):
            return 200, [{"securityId": i, "exchangeSegment": "NSE_EQ", "productType": "INTRADAY", "netQty": q,
                          "positionType": "LONG" if q > 0 else "SHORT" if q < 0 else "CLOSED"} for i, q in self.net.items()]
        if (method, path) == ("GET", "/orders"):
            return 200, self.book
        if path.startswith("/orders/") and method in ("GET", "DELETE"):
            o = next((o for o in self.book if o["orderId"] == path[8:]), None)
            if not o:
                return 404, {"errorCode": "DH-905", "errorMessage": "no such order"}
            if method == "GET":
                return 200, o
            if o["orderStatus"] not in DONE:
                o["orderStatus"] = "CANCELLED"
            return 202, {"orderId": o["orderId"], "orderStatus": o["orderStatus"]}
        if (method, path) == ("POST", "/orders"):
            return self.order(body)
        return self.refuse(f"{method} {path}")

    def order(self, body):
        if body.get("orderType") != "MARKET" or body.get("afterMarketOrder"):
            return self.refuse(f"{body.get('orderType')} orders{' after market' if body.get('afterMarketOrder') else ''} (only MARKET)")
        i, qty = str(body.get("securityId")), int(body.get("quantity") or 0)
        side = {"BUY": 1, "SELL": -1}.get(body.get("transactionType"))
        why = "Bad order" if not side or qty <= 0 else self.blocked(i, side * qty)
        if why:
            return 400, {"errorType": "Order_Error", "errorCode": "DH-906", "errorMessage": why}
        o = {**body, "orderId": str(len(self.book) + 1), "createTime": time.strftime("%Y-%m-%d %H:%M:%S", time.gmtime(self.market.now))}
        if self.rng.random() * 100 < self.reject_pct:  # taken, then turned down by the exchange
            o.update(orderStatus="REJECTED", filledQty=0, averageTradedPrice=0, omsErrorDescription="Rejected by the simulator")
        else:
            o.update(orderStatus="TRADED", filledQty=qty, averageTradedPrice=self.fill(i, side * qty, "order"))
        self.book.append(o)
        return 200, {"orderId": o["orderId"], "orderStatus": "PENDING"}
