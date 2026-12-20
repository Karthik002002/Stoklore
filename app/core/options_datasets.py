"""Downloadable option history for the backtester - the open Hugging Face dataset
`rissin/nse-options-intraday`, its daily (end-of-day) part: one parquet per underlying per year,
NIFTY from 2001 and BANKNIFTY from 2005, built from the exchange's F&O bhavcopy (close, settle, volume,
OI per contract per day). About 150 MB for everything; the user picks underlyings and years.

Files land as-is in local_data/options_data/rissin/<UNDERLYING>/<YEAR>.parquet (gitignored) and are
read with DuckDB, already a dependency. Only huggingface.co is fetched; the file list comes from its
public tree API, so a new year shows up on its own and a re-published year shows as "update".
The dataset has no futures, spot or lot size - the backtester gets the index level from put-call
parity and takes the lot size as an input. Its 1-minute part is not used yet (no OI there).
"""
import threading
import time
from datetime import date, datetime
from pathlib import Path

import duckdb
import requests

from app.core import fo_bhavcopy as fb, options_sources as osrc
from app.core.config import IST

REPO = "rissin/nse-options-intraday"
PAGE = f"https://huggingface.co/datasets/{REPO}"
TREE = f"https://huggingface.co/api/datasets/{REPO}/tree/main/historical_daily/{{u}}"
FILE = f"https://huggingface.co/datasets/{REPO}/resolve/main/historical_daily/{{u}}/{{u}}_{{y}}.parquet"
UNDERLYINGS = ("NIFTY", "BANKNIFTY")  # no open Fin Nifty history exists
ROOT = Path("local_data/options_data/rissin")
LICENCE = "Personal use; redistribution per the exchange's terms (the dataset's card)"

job = {"running": False, "done": 0, "total": 0, "current": None, "error": None, "finished": None}
_lock = threading.Lock()
_tree = {"at": 0.0, "files": None}


def path(u, y):
    return ROOT / u / f"{y}.parquet"


def remote():
    """{(underlying, year): size} upstream, cached an hour. None if Hugging Face can't be reached."""
    if _tree["files"] is not None and time.time() - _tree["at"] < 3600:
        return _tree["files"]
    out = {}
    try:
        for u in UNDERLYINGS:
            r = requests.get(TREE.format(u=u), timeout=20)
            r.raise_for_status()
            for x in r.json():
                name = x.get("path", "").rsplit("/", 1)[-1]
                y = name.removeprefix(f"{u}_").removesuffix(".parquet")
                if x.get("type") == "file" and y.isdigit():
                    out[(u, int(y))] = x.get("size")
    except (requests.RequestException, ValueError):
        return _tree["files"]  # last good list, or None
    _tree.update(at=time.time(), files=out)
    return out


def status():
    rem = remote() or {}
    files = []
    for u in UNDERLYINGS:
        local = {int(p.stem): p.stat().st_size for p in (ROOT / u).glob("*.parquet")} if (ROOT / u).exists() else {}
        for y in sorted(set(local) | {y for (uu, y) in rem if uu == u}):
            size = rem.get((u, y))
            files.append({"underlying": u, "year": y, "size": size, "installed": y in local,
                          "installed_size": local.get(y),
                          "stale": y in local and size is not None and local[y] != size})
    days = fb.cached_days()
    return {"repo": REPO, "page": PAGE, "licence": LICENCE, "reachable": bool(rem), "files": files, "job": dict(job),
            "coverage": {u: coverage(u) for u in UNDERLYINGS},
            "bhavcopy": {"days": len(days), "first": days[0].isoformat() if days else None,
                         "last": days[-1].isoformat() if days else None}}


def _download(items):
    try:
        for u, y in items:
            job["current"] = f"{u} {y}"
            dest = path(u, y)
            dest.parent.mkdir(parents=True, exist_ok=True)
            part = dest.with_suffix(".part")
            with requests.get(FILE.format(u=u, y=y), stream=True, timeout=60) as r:
                r.raise_for_status()
                with open(part, "wb") as f:
                    for chunk in r.iter_content(1 << 20):
                        f.write(chunk)
            want, got = (remote() or {}).get((u, y)), part.stat().st_size
            if want is not None and got != want:
                part.unlink()
                raise RuntimeError(f"{u} {y}: got {got} bytes, expected {want}")
            part.replace(dest)
            job["done"] += 1
    except Exception as e:  # noqa: BLE001 - shown in Settings > Options
        job["error"] = str(e)
    finally:
        job.update(running=False, current=None, finished=datetime.now(IST).isoformat())


def download(items):
    """Fetch [(underlying, year)] in the background. A second call while one runs is a no-op."""
    rem = remote() or {}
    items = [(u, y) for u, y in items if (u, y) in rem]
    with _lock:
        if job["running"] or not items:
            return dict(job)
        job.update(running=True, done=0, total=len(items), current=None, error=None, finished=None)
        threading.Thread(target=_download, args=(items,), daemon=True).start()
        return dict(job)


def delete(u, y):
    p = path(u, y)
    if p.exists():
        p.unlink()


def coverage(u):
    """First and last day in the installed files for one underlying, or None."""
    files = sorted((ROOT / u).glob("*.parquet")) if (ROOT / u).exists() else []
    if not files:
        return None
    lo, hi = duckdb.cursor().execute(f"select min(date)::date, max(date)::date from read_parquet({[str(p) for p in files]!r})").fetchone()
    return {"first": lo.isoformat(), "last": hi.isoformat()}


def days(source, u, start, end, max_dte):
    """The backtester's input (see options_backtest.run): every day in [start, end] with the option rows
    at most `max_dte` days before their expiry - all a trade entered max_dte days out can touch."""
    out = {}
    if source == "bhavcopy":
        for d in fb.cached_days():
            if not start <= d <= end:
                continue
            day = {}
            for r in fb.day_rows(d, u):
                e = r["expiry"]
                if r["instrument"] != "OPT" or not e or not 0 <= (e - d).days <= max_dte:
                    continue
                c = day.setdefault(e, {"q": {}, "spot": r["spot"]})
                c["q"][(r["strike"], r["type"])] = (r["close"], r["settle"], r["volume"])
            out[d] = day
        return sorted(out.items())
    if source.startswith("custom:"):
        # normalised by options_sources.convert: one row per contract-day, any underlying
        files = osrc.days_files(source[7:])
        where, spot = "underlying = ? and", "spot"
        args = [u, start, end, max_dte]
    else:
        files = [str(path(u, y)) for y in range(start.year, end.year + 1) if path(u, y).exists()]
        where, spot = "granularity = '1d' and option_type in ('CE', 'PE') and", "NULL"
        args = [start, end, max_dte]
    if not files:
        return []
    rows = duckdb.cursor().execute(  # own cursor: the default one is shared by every request thread
        f"""select date::date d, expiry::date e, strike, option_type, close, settle_price, volume, {spot}
            from read_parquet({files!r})
            where {where} date::date between ? and ?
              and date_diff('day', date::date, expiry::date) between 0 and ?""",
        args,
    ).fetchall()
    for d, e, k, t, close, settle, vol, sp in rows:
        c = out.setdefault(d, {}).setdefault(e, {"q": {}, "spot": None})
        c["q"][(k, t)] = (close, settle, vol)
        c["spot"] = c["spot"] or sp
    return sorted(out.items())


def first_last(source, u):
    if source == "bhavcopy":
        ds = fb.cached_days()
        return (ds[0], ds[-1]) if ds else None
    if source.startswith("custom:"):
        c = osrc.coverage(source[7:], u).get(u) if osrc.days_files(source[7:]) else None  # disabled: nothing
        return (date.fromisoformat(c["first"]), date.fromisoformat(c["last"])) if c else None
    c = coverage(u)
    return (date.fromisoformat(c["first"]), date.fromisoformat(c["last"])) if c else None
