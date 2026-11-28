"""NSE's daily F&O bhavcopy - every futures and options contract's day: OHLC, settle price, open
interest and its change, volume, lot size and the underlying's close - cached for the index options
the /options page reads (NIFTY, BANKNIFTY, FINNIFTY).

Same shape as app/core/bhavcopy.py (the equity file): one throttled request per trading day, a
gzipped CSV per day in local_data/fo_bhavcopy/ (fetched data, gitignored), an empty marker for a day
NSE has no file for. Only the recent HISTORY_DAYS are fetched here - enough for OI and IV over the
last weeks. Longer history will come from downloadable datasets, not from walking NSE's
archive day by day. Nothing here touches the database.

The file is the UDiFF "common bhavcopy" NSE has published since July 2024 (FinInstrmTp IDO = index
option, IDF = index future). Days before that use an older layout this parser doesn't read; they
are not fetched (HISTORY_DAYS stays well inside the new format).
"""
import csv
import gzip
import io
import threading
import time
import zipfile
from datetime import date, datetime, timedelta
from functools import lru_cache
from pathlib import Path

from app.core import netfetch, scraper
from app.core.config import IST

CACHE_DIR = Path("local_data/fo_bhavcopy")
URL = "https://nsearchives.nseindia.com/content/fo/BhavCopy_NSE_FO_0_0_0_{d:%Y%m%d}_F_0000.csv.zip"
UNDERLYINGS = ("NIFTY", "BANKNIFTY", "FINNIFTY")
# ~6 weeks of trading days: OI build-up, PCR and ATM IV over the last month and a bit
HISTORY_DAYS = 45
PAUSE = 2.5  # seconds between requests, as for the equity file
PUBLISHED_AFTER = (19, 0)  # the F&O file lands after the equity one

# One row per contract per day, in this column order on disk
COLUMNS = ("underlying", "instrument", "expiry", "strike", "type", "open", "high", "low", "close",
           "prev_close", "settle", "oi", "oi_change", "volume", "value", "lot", "spot")

state = {"running": False, "done": 0, "total": 0, "errors": 0, "last_error": None, "started": None, "finished": None}
_lock = threading.Lock()


def _path(d):
    return CACHE_DIR / f"{d:%Y-%m-%d}.csv.gz"


def _num(v, cast=float):
    try:
        return cast(float(v)) if v not in (None, "") else None
    except ValueError:
        return None


def parse(raw_csv, underlyings=UNDERLYINGS):
    """The index option and future rows for `underlyings` from one UDiFF F&O bhavcopy, as tuples in
    COLUMNS order. instrument is OPT or FUT; strike and type are empty for a future."""
    out = []
    for r in csv.DictReader(io.StringIO(raw_csv)):
        kind = r.get("FinInstrmTp")
        if kind not in ("IDO", "IDF") or r.get("TckrSymb") not in underlyings:
            continue
        opt = kind == "IDO"
        if opt and r.get("OptnTp") not in ("CE", "PE"):
            continue
        out.append((
            r["TckrSymb"], "OPT" if opt else "FUT", r.get("XpryDt") or "",
            _num(r.get("StrkPric")) if opt else None, r.get("OptnTp") if opt else "",
            _num(r.get("OpnPric")), _num(r.get("HghPric")), _num(r.get("LwPric")), _num(r.get("ClsPric")),
            _num(r.get("PrvsClsgPric")), _num(r.get("SttlmPric")), _num(r.get("OpnIntrst"), int),
            _num(r.get("ChngInOpnIntrst"), int), _num(r.get("TtlTradgVol"), int), _num(r.get("TtlTrfVal")),
            _num(r.get("NewBrdLotQty"), int), _num(r.get("UndrlygPric")),
        ))
    return out


def _fetch(d):
    """Download one day into the cache. True if it had data, False for a day NSE has none."""
    if _path(d).exists():
        return _path(d).stat().st_size > 0
    res = netfetch.request(URL.format(d=d), pool="nse", prime=scraper.NSE_BASE)
    if res.status == 404:
        _path(d).write_bytes(b"")  # holiday / no file: remembered, never asked again
        return False
    if res.status != 200:
        raise RuntimeError(f"{d}: HTTP {res.status}")
    body = res.body if isinstance(res.body, bytes) else res.body.encode("latin-1")
    with zipfile.ZipFile(io.BytesIO(body)) as z:
        rows = parse(z.read(z.namelist()[0]).decode())
    buf = io.StringIO()
    csv.writer(buf).writerows(rows)
    _path(d).write_bytes(gzip.compress(buf.getvalue().encode()))
    return True


def last_published_day(now=None):
    now = now or datetime.now(IST)
    d = now.date()
    if (now.hour, now.minute) < PUBLISHED_AFTER:
        d -= timedelta(days=1)
    while d.weekday() >= 5:
        d -= timedelta(days=1)
    return d


def missing_days(today=None):
    end = today or last_published_day()
    d, out = end - timedelta(days=HISTORY_DAYS), []
    while d <= end:
        if d.weekday() < 5 and not _path(d).exists():
            out.append(d)
        d += timedelta(days=1)
    return out


def cached_days():
    """Days that have data, ascending."""
    if not CACHE_DIR.exists():
        return []
    return sorted(date.fromisoformat(p.name[:10]) for p in CACHE_DIR.glob("*.csv.gz") if p.stat().st_size > 0)


def _run(days):
    try:
        for d in days:
            try:
                _fetch(d)
            except Exception as e:  # one bad day must not stop the rest
                state["errors"] += 1
                state["last_error"] = str(e)
            state["done"] += 1
            time.sleep(PAUSE)
    finally:
        state["running"] = False
        state["finished"] = datetime.now(IST).isoformat()


def sync():
    """Fetch what's missing in the background, newest first. A second call while one runs is a no-op."""
    with _lock:
        if state["running"]:
            return state
        days = missing_days()[::-1]
        if not days:
            return state
        CACHE_DIR.mkdir(parents=True, exist_ok=True)
        state.update(running=True, done=0, total=len(days), errors=0, last_error=None,
                     started=datetime.now(IST).isoformat(), finished=None)
        threading.Thread(target=_run, args=(days,), daemon=True).start()
        return state


def _row(t):
    u, inst, exp, k, typ, *nums = t
    f = [float(x) if x != "" else None for x in nums]
    ints = {6, 7, 8, 10}  # oi, oi_change, volume, lot (offsets into nums)
    f = [int(v) if i in ints and v is not None else v for i, v in enumerate(f)]
    return dict(zip(COLUMNS, [u, inst, date.fromisoformat(exp) if exp else None, float(k) if k else None, typ, *f]))


@lru_cache(maxsize=64)
def _load(path, mtime):  # mtime in the key: a re-fetched day is re-read
    text = gzip.decompress(Path(path).read_bytes()).decode()
    return tuple(_row(t) for t in csv.reader(io.StringIO(text)))


def day_rows(d, underlying=None):
    """All cached rows for one day (dicts in COLUMNS order), optionally one underlying."""
    p = _path(d)
    if not p.exists() or p.stat().st_size == 0:
        return []
    rows = _load(str(p), p.stat().st_mtime)
    return [r for r in rows if r["underlying"] == underlying] if underlying else list(rows)
