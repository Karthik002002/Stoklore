"""Runs a Dhan Cloud strategy, unchanged, over past days: a pretend clock and a pretend Dhan.

Started by app/core/playground.py inside a sandbox (no network, writes only to its own folder) on
Python 3.11, as Dhan Cloud is. It runs outside Stoklore's environment, so stdlib + requests only.

    python playground_runner.py job.json        (cwd = a folder holding the script's .py files)

job.json: {"days": [IST midnight, ...], "bars": {securityId: [[t, o, h, l, c, v], ...]}} with times
IST-shifted (t % 86400 = IST time of day). Each day `main.py` starts fresh at 09:10 IST and ends
when it returns or at 15:45. Prints one JSON line per day {"day": i, "of": n}, then {"result": ...}.

The pretend Dhan answers what a strategy needs - 5-minute bars, last prices, orders, positions - from
those bars, never past the clock. A market order fills in full at the open of the bar forming when it
arrives (the C++ backtester's fill), and at 15:20 Dhan squares off anything still open. Anything else
is refused and reported, so a result never silently rests on a call the playground can't answer.
"""
import bisect
import calendar
import contextlib
import datetime as _dt
import io
import json
import os
import re
import sys
import time
import traceback

import requests

IST = 19800
BAR = 300
START, SQUARE_OFF, CLOSE = 9 * 3600 + 10 * 60, 15 * 3600 + 20 * 60, 15 * 3600 + 45 * 60
LOG_LIMIT = 200_000  # characters of a day's output kept
DHAN = re.compile(r"https?://api\.dhan\.co(?:/v2)?(/[^?]*)")


class DayOver(BaseException):
    """Ends a day at 15:45. BaseException, so a strategy's `except Exception` can't swallow it."""


clock = [0.0]  # real epoch seconds


def now():
    clock[0] += 0.001  # a loop that never sleeps still reaches the end of the day
    if (clock[0] + IST) % 86400 >= CLOSE:
        raise DayOver
    return clock[0]


def sleep(s):
    clock[0] += max(0.0, float(s))
    dhan.square_off()
    if (clock[0] + IST) % 86400 >= CLOSE:
        raise DayOver


_gm, _lt, _sf = time.gmtime, time.localtime, time.strftime
time.time = time.monotonic = now
time.sleep = sleep
time.gmtime = lambda s=None: _gm(clock[0] if s is None else s)
time.localtime = lambda s=None: _lt(clock[0] if s is None else s)
time.strftime = lambda f, t=None: _sf(f, _lt(clock[0]) if t is None else t)


class _Datetime(_dt.datetime):
    @classmethod
    def now(cls, tz=None):
        return cls.fromtimestamp(clock[0], tz)

    @classmethod
    def utcnow(cls):
        return cls.utcfromtimestamp(clock[0])

    @classmethod
    def today(cls):
        return cls.fromtimestamp(clock[0])


class _Date(_dt.date):
    @classmethod
    def today(cls):
        return cls.fromtimestamp(clock[0])


_dt.datetime, _dt.date = _Datetime, _Date


class Dhan:
    def __init__(self, bars):
        self.bars, self.times = bars, {i: [b[0] for b in rows] for i, rows in bars.items()}
        self.book, self.net, self.fills, self.refused, self.squared = [], {}, [], set(), False

    def ist(self):
        return int(clock[0]) + IST

    def price(self, i):
        """What a market order meets now: the open of the bar forming, else the last close."""
        t, k = self.ist(), bisect.bisect_right(self.times.get(i, []), self.ist()) - 1
        if k < 0:
            return None
        b = self.bars[i][k]
        return b[1] if t < b[0] + BAR else b[4]

    def fill(self, i, qty, tag):
        px = self.price(i)
        self.net[i] = self.net.get(i, 0) + qty
        self.fills.append([self.ist(), i, qty, px, tag])
        return px

    def square_off(self):
        if not self.squared and self.ist() % 86400 >= SQUARE_OFF:
            self.squared = True
            for i, q in self.net.items():
                if q:
                    self.fill(i, -q, "square-off")

    def refuse(self, what):
        self.refused.add(what)
        return 400, {"errorType": "Input_Exception", "errorCode": "DH-905", "errorMessage": f"Not available in the playground: {what}"}

    def reply(self, method, path, body):
        self.square_off()
        if (method, path) == ("POST", "/charts/intraday"):
            i = str(body.get("securityId"))
            if str(body.get("interval")) != "5":
                return self.refuse(f"{body.get('interval')}-minute bars (only 5)")
            day = lambda k: calendar.timegm(time.strptime(str(body[k])[:10], "%Y-%m-%d"))  # noqa: E731
            lo, hi, ts = day("fromDate"), day("toDate"), self.times.get(i, [])
            done = [b for b in self.bars.get(i, [])[bisect.bisect_left(ts, lo):bisect.bisect_left(ts, hi)] if b[0] + BAR <= self.ist()]
            if not done:
                return 400, {"errorType": "Data_Error", "errorCode": "DH-907", "errorMessage": "No data present"}
            cols = list(zip(*done))
            return 200, {"timestamp": [t - IST for t in cols[0]], "open": cols[1], "high": cols[2], "low": cols[3],
                         "close": cols[4], "volume": cols[5]}
        if (method, path) == ("POST", "/marketfeed/ltp"):
            got = {str(i): {"last_price": px} for i in body.get("NSE_EQ", []) if (px := self.price(str(i))) is not None}
            return 200, {"data": {"NSE_EQ": got}, "status": "success"}
        if (method, path) == ("GET", "/positions"):
            return 200, [{"securityId": i, "exchangeSegment": "NSE_EQ", "productType": "INTRADAY", "netQty": q,
                          "positionType": "LONG" if q > 0 else "SHORT" if q < 0 else "CLOSED"} for i, q in self.net.items()]
        if (method, path) == ("GET", "/orders"):
            return 200, self.book
        if method == "GET" and path.startswith("/orders/"):
            o = next((o for o in self.book if o["orderId"] == path[8:]), None)
            return (200, o) if o else (404, {"errorCode": "DH-905", "errorMessage": "no such order"})
        if method == "DELETE" and path.startswith("/orders/"):
            o = next((o for o in self.book if o["orderId"] == path[8:]), None)
            if o and o["orderStatus"] not in ("TRADED", "REJECTED", "CANCELLED"):
                o["orderStatus"] = "CANCELLED"
            return 202, {"orderId": path[8:], "orderStatus": o["orderStatus"] if o else "CANCELLED"}
        if (method, path) == ("POST", "/orders"):
            if body.get("orderType") != "MARKET" or body.get("afterMarketOrder"):
                return self.refuse(f"{body.get('orderType')} orders{' after market' if body.get('afterMarketOrder') else ''} (only MARKET)")
            i, qty = str(body.get("securityId")), int(body.get("quantity") or 0)
            side = {"BUY": 1, "SELL": -1}.get(body.get("transactionType"))
            if not side or qty <= 0 or self.price(i) is None or self.ist() % 86400 >= SQUARE_OFF:
                return 400, {"errorType": "Order_Error", "errorCode": "DH-906", "errorMessage": "Order rejected"}
            px = self.fill(i, side * qty, "order")
            o = {**body, "orderId": str(len(self.book) + 1), "orderStatus": "TRADED", "filledQty": qty, "averageTradedPrice": px,
                 "createTime": time.strftime("%Y-%m-%d %H:%M:%S", _gm(self.ist()))}
            self.book.append(o)
            return 200, {"orderId": o["orderId"], "orderStatus": "PENDING"}
        return self.refuse(f"{method} {path}")


def request(self, method, url, params=None, data=None, headers=None, json=None, **_):  # noqa: A002 - requests' own names
    m = DHAN.match(url)
    if not m:
        raise requests.ConnectionError(f"No internet in the playground: {url}")
    if json is None and data:
        try:
            json = globals()["json_lib"].loads(data)
        except ValueError:
            json = {}
    code, body = dhan.reply(method.upper(), m[1].rstrip("/") or "/", json or {})
    r = requests.Response()
    r.status_code, r.url, r.encoding = code, url, "utf-8"
    r.headers["Content-Type"] = "application/json"
    r._content = json_lib.dumps(body).encode()
    return r


json_lib = json
requests.Session.request = request


def where(e, folder):
    """The traceback, shown with the script's own file names, and its last frame in the script."""
    text = "".join(traceback.format_exception(e)).replace(folder + os.sep, "")
    ours = [f for f in traceback.extract_tb(e.__traceback__) if os.path.dirname(os.path.abspath(f.filename)) == folder
            or f.filename == "main.py"]
    last = ours[-1] if ours else None
    return {"message": f"{type(e).__name__}: {e}", "traceback": text,
            "file": last and os.path.basename(last.filename), "line": last and last.lineno}


def main():
    global dhan
    job, folder, out = json_lib.load(open(sys.argv[1])), os.getcwd(), sys.stdout
    sys.path.insert(0, folder)
    code = compile(open("main.py").read(), "main.py", "exec")
    ours = {f[:-3] for f in os.listdir(folder) if f.endswith(".py")}
    fills, logs, refused, error = [], {}, set(), None
    for k, day in enumerate(job["days"]):
        clock[0] = day + START - IST
        dhan = Dhan(job["bars"])
        for m in ours:
            sys.modules.pop(m, None)  # each day is a fresh container: strategy.py imported again
        buf = io.StringIO()
        try:
            with contextlib.redirect_stdout(buf), contextlib.redirect_stderr(buf):
                exec(code, {"__name__": "__main__", "__file__": "main.py"})
        except DayOver:
            pass
        except SystemExit as e:
            if e.code not in (None, 0):
                buf.write(f"\n[exit] {e.code}\n")
        except BaseException as e:  # noqa: BLE001 - the script's own error, shown to the user
            error = {**where(e, folder), "day": day}
        clock[0] = max(clock[0], day + SQUARE_OFF - IST)
        dhan.square_off()  # it stopped early holding something: Dhan closes it at 15:20
        text = buf.getvalue()
        logs[day] = text if len(text) <= LOG_LIMIT else text[:LOG_LIMIT // 2] + "\n…\n" + text[-LOG_LIMIT // 2:]
        fills += dhan.fills
        refused |= dhan.refused
        out.write(json_lib.dumps({"day": k + 1, "of": len(job["days"])}) + "\n")
        out.flush()
        if error:
            break
    out.write(json_lib.dumps({"result": {"fills": fills, "logs": logs, "refused": sorted(refused), "error": error}}) + "\n")


if __name__ == "__main__":
    main()
