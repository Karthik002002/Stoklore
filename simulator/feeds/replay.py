"""Real 1-minute bars of past days, from Stoklore's price cache. Reads only: nothing is fetched, and the
cache's "last used" note in the database is left alone."""
from app.core import db, minute_data

minute_data.TOPUP_EVERY = float("inf")
for _name in ("touch_minute_cache", "set_minute_daily"):  # this process only
    setattr(db, _name, lambda *a, **k: None)


def history(symbol, start, end):
    """{day: [[t, o, h, l, c, volume], ...]}"""
    if not minute_data.is_cached(symbol):
        raise ValueError(f"{symbol} has no downloaded prices: open its 5m chart in Stoklore once")
    out = {}
    for b in minute_data.get_minute_bars(symbol, "1m", limit=None, start=start, end=end)["bars"]:
        out.setdefault(b["date"], []).append([b["time"], b["open"], b["high"], b["low"], b["close"], b["volume"]])
    return out
