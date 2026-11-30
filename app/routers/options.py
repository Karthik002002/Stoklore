"""/options - index option chains, OI analysis and volatility for NIFTY, BANKNIFTY and FINNIFTY from
NSE's end-of-day F&O bhavcopy (app/core/fo_bhavcopy.py), priced by app/core/options_math.py.

End of day only. Any request here starts a background sync of missing days
(~30 throttled requests on first use, then one each evening). IV and Greeks are computed here from
each contract's closing price; NSE's file carries neither. The forward each expiry is priced off comes
from put-call parity at the strike where the traded call and put are closest (as the VIX method
does), so dividends and carry are whatever the market is pricing.

A contract's price is its close when it traded that day, else NSE's settlement price - an untraded
contract's "close" is its last trade, possibly weeks old, while the settle price is NSE's own mark.
"""
import math
import threading
import time
from datetime import date, datetime
from typing import Literal

import requests
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from app.core import db, fo_bhavcopy as fb, options_backtest as ob, options_datasets as ods, options_sources as osrc, options_math as om

router = APIRouter(tags=["options"])

RATE_KEY = "options_risk_free_rate"
DEFAULT_RATE = 5.5  # % - the 91-day T-bill cut-off moves; Settings > Options is where it's set


def rate_pct():
    try:
        v = float(db.get_setting_value(RATE_KEY) or DEFAULT_RATE)
        return v if 0 <= v <= 20 else DEFAULT_RATE
    except (TypeError, ValueError):
        return DEFAULT_RATE


def _mark(r, expiry_day=False):
    """The contract's price for the day (see module docstring). On expiry day the file's settle column
    holds the underlying's settlement price, not the option's, so only the close is used."""
    if r["volume"] and r["close"]:
        return r["close"]
    return (r["close"] or None) if expiry_day else (r["settle"] or r["close"] or None)


def _day(d):
    days = fb.cached_days()
    if not days:
        fb.sync()
        raise HTTPException(status_code=503, detail="Downloading NSE's F&O files - try again in a minute")
    if d is None:
        return days[-1]
    try:
        want = date.fromisoformat(d)
    except ValueError:
        raise HTTPException(status_code=400, detail="date must be YYYY-MM-DD")
    if want not in days:
        raise HTTPException(status_code=404, detail=f"No F&O data cached for {want}")
    return want


def _underlying(u):
    u = (u or "").upper()
    if u not in fb.UNDERLYINGS:
        raise HTTPException(status_code=400, detail=f"underlying must be one of {', '.join(fb.UNDERLYINGS)}")
    return u


def _expiries(rows, asof):
    return sorted({r["expiry"] for r in rows if r["instrument"] == "OPT" and r["expiry"] and r["expiry"] >= asof})


def _chain(rows, asof, expiry, r):
    """The strike ladder for one expiry with marks, IV, Greeks and buildup, plus the summary."""
    opts = [x for x in rows if x["instrument"] == "OPT" and x["expiry"] == expiry]
    if not opts:
        return None
    spot = next((x["spot"] for x in opts if x["spot"]), None)
    fut = next((x for x in rows if x["instrument"] == "FUT" and x["expiry"] == expiry), None)
    t = om.year_frac(asof, expiry)
    # forward: what the traded options imply (put-call parity), else the same-expiry future, else
    # spot grown at the rate - spot alone ignores dividends, which skews call vs put IV
    traded = {}
    for x in opts:
        if x["volume"]:
            traded.setdefault(x["strike"], {})[x["type"]] = _mark(x)
    fwd = om.parity_forward([(k, v.get("CE"), v.get("PE")) for k, v in traded.items()], r, t, spot) if t > 0 else None
    fwd_src = "parity" if fwd else None
    if not fwd and spot:
        fwd, fwd_src = om.forward(spot, r, t, _mark(fut) if fut else None), "future" if fut else "carry"
    by = {}
    for x in opts:
        price = _mark(x, asof == expiry)
        prev = x["prev_close"]
        iv = om.implied_vol(x["type"], price, fwd, x["strike"], t, r) if fwd and price else None
        g = om.greeks(x["type"], fwd, x["strike"], t, r, iv, spot) if iv else None
        side = {
            "price": price, "change": round(price - prev, 2) if price is not None and prev and x["volume"] else None,
            "oi": x["oi"], "oi_change": x["oi_change"], "volume": x["volume"], "traded": bool(x["volume"]),
            "iv": round(iv * 100, 2) if iv else None,
            "buildup": om.buildup((price - prev) if price is not None and prev and x["volume"] else 0, x["oi_change"]),
            **({k: round(v, 4 if k == "gamma" else 3) for k, v in g.items()} if g else {}),
        }
        by.setdefault(x["strike"], {})[x["type"].lower()] = side
    strikes = sorted(by)
    atm = om.atm_strike(fwd or spot, strikes) if (fwd or spot) else None
    ladder = [{"strike": k, "ce": by[k].get("ce"), "pe": by[k].get("pe")} for k in strikes]
    ce_oi = sum((v.get("ce") or {}).get("oi") or 0 for v in by.values())
    pe_oi = sum((v.get("pe") or {}).get("oi") or 0 for v in by.values())
    ce_vol = sum((v.get("ce") or {}).get("volume") or 0 for v in by.values())
    pe_vol = sum((v.get("pe") or {}).get("volume") or 0 for v in by.values())
    a = by.get(atm, {})
    atm_ivs = [s["iv"] for s in (a.get("ce"), a.get("pe")) if s and s.get("iv")]
    straddle = sum(s["price"] for s in (a.get("ce"), a.get("pe")) if s and s.get("price")) if a else None
    return {
        "expiry": expiry.isoformat(), "dte": (expiry - asof).days, "lot": next((x["lot"] for x in opts if x["lot"]), None),
        "spot": spot, "future": _mark(fut) if fut else None, "forward": round(fwd, 2) if fwd else None, "forward_source": fwd_src,
        "atm": atm, "atm_iv": round(sum(atm_ivs) / len(atm_ivs), 2) if atm_ivs else None,
        "straddle": round(straddle, 2) if straddle else None,
        "pcr_oi": om.pcr(pe_oi, ce_oi), "pcr_volume": om.pcr(pe_vol, ce_vol),
        "max_pain": om.max_pain([(k, (by[k].get("ce") or {}).get("oi") or 0, (by[k].get("pe") or {}).get("oi") or 0) for k in strikes]),
        "ce_oi": ce_oi, "pe_oi": pe_oi, "ce_volume": ce_vol, "pe_volume": pe_vol,
        "rows": ladder,
    }


@router.get("/api/options/status")
def status():
    days = fb.cached_days()
    if fb.missing_days():
        fb.sync()
    return {"days": [d.isoformat() for d in days], "latest": days[-1].isoformat() if days else None,
            "sync": dict(fb.state), "underlyings": list(fb.UNDERLYINGS), "rate": rate_pct()}


@router.get("/api/options/underlyings")
def underlyings(date: str | None = None):
    asof = _day(date)
    out = []
    for u in fb.UNDERLYINGS:
        rows = fb.day_rows(asof, u)
        exps = _expiries(rows, asof)
        spot = next((r["spot"] for r in rows if r["spot"]), None)
        out.append({
            "underlying": u, "spot": spot,
            "expiries": [{"expiry": e.isoformat(), "dte": (e - asof).days,
                          "lot": next((r["lot"] for r in rows if r["expiry"] == e and r["lot"]), None)} for e in exps],
        })
    return {"date": asof.isoformat(), "underlyings": out}


@router.get("/api/options/chain")
def chain(u: str, expiry: str | None = None, date: str | None = None):
    u, asof = _underlying(u), _day(date)
    rows = fb.day_rows(asof, u)
    exps = _expiries(rows, asof)
    if not exps:
        raise HTTPException(status_code=404, detail=f"No {u} options on {asof}")
    exp = exps[0]
    if expiry:
        try:
            exp = datetime.strptime(expiry, "%Y-%m-%d").date()
        except ValueError:
            raise HTTPException(status_code=400, detail="expiry must be YYYY-MM-DD")
    out = _chain(rows, asof, exp, rate_pct() / 100)
    if not out:
        raise HTTPException(status_code=404, detail=f"No {u} {exp} options on {asof}")
    return {"underlying": u, "date": asof.isoformat(), "rate": rate_pct(), **out}


def _front(exps, asof):
    """The nearest expiry at least 2 days out - expiry-day and next-day IV is mostly noise."""
    return next((e for e in exps if (e - asof).days >= 2), exps[0] if exps else None)


@router.get("/api/options/history")
def history(u: str, expiry: str | None = None):
    """Per cached day: spot, PCR, max pain, ATM IV, straddle and total OI - for `expiry` while it was
    live, or (no expiry) the rolling front expiry, which is what an ATM IV history should track."""
    u = _underlying(u)
    want = None
    if expiry:
        try:
            want = datetime.strptime(expiry, "%Y-%m-%d").date()
        except ValueError:
            raise HTTPException(status_code=400, detail="expiry must be YYYY-MM-DD")
    r = rate_pct() / 100
    out = []
    for d in fb.cached_days():
        rows = fb.day_rows(d, u)
        exps = _expiries(rows, d)
        exp = want if want else _front(exps, d)
        if not exp or exp not in exps:
            continue
        c = _chain(rows, d, exp, r)
        if c:
            out.append({k: c[k] for k in ("spot", "future", "atm", "atm_iv", "straddle", "pcr_oi", "pcr_volume",
                                          "max_pain", "ce_oi", "pe_oi", "dte", "expiry")} | {"date": d.isoformat()})
    return {"underlying": u, "expiry": want.isoformat() if want else None, "points": out}


@router.get("/api/options/term")
def term(u: str, date: str | None = None):
    """ATM IV for every expiry on one day - the volatility term structure."""
    u, asof = _underlying(u), _day(date)
    rows, r = fb.day_rows(asof, u), rate_pct() / 100
    pts = []
    for e in _expiries(rows, asof):
        if (e - asof).days < 1:
            continue
        c = _chain(rows, asof, e, r)
        if c and c["atm_iv"]:
            pts.append({"expiry": e.isoformat(), "dte": c["dte"], "atm_iv": c["atm_iv"], "ce_oi": c["ce_oi"], "pe_oi": c["pe_oi"]})
    return {"underlying": u, "date": asof.isoformat(), "points": pts}


@router.get("/api/options/datasets")
def datasets():
    return ods.status()


class DatasetPick(BaseModel):
    underlying: str
    years: list[int] = Field(min_length=1, max_length=40)


@router.post("/api/options/datasets/download")
def datasets_download(body: DatasetPick):
    if body.underlying not in ods.UNDERLYINGS:
        raise HTTPException(status_code=400, detail=f"underlying must be one of {', '.join(ods.UNDERLYINGS)}")
    return ods.download([(body.underlying, y) for y in body.years])


@router.delete("/api/options/datasets/{u}/{year}")
def datasets_delete(u: str, year: int):
    if u not in ods.UNDERLYINGS:
        raise HTTPException(status_code=400, detail="unknown underlying")
    ods.delete(u, year)
    return ods.status()


class BacktestLeg(BaseModel):
    side: Literal["buy", "sell"]
    type: Literal["CE", "PE"]
    offset: int = Field(ge=-40, le=40)  # strikes from the ATM, + is higher
    lots: int = Field(ge=1, le=50)


class Backtest(BaseModel):
    underlying: str
    source: str = Field(default="rissin", pattern=r"^(rissin|bhavcopy|custom:[0-9a-f]{12})$")
    start: date | None = None
    end: date | None = None
    expiry: Literal["weekly", "monthly"] = "weekly"
    entry_dte: int = Field(ge=0, le=60)  # calendar days before expiry
    legs: list[BacktestLeg] = Field(min_length=1, max_length=8)
    target_pct: float | None = Field(default=None, gt=0, le=1000)  # of the net premium
    stop_pct: float | None = Field(default=None, gt=0, le=1000)
    max_days: int | None = Field(default=None, ge=1, le=60)
    slippage_pct: float = Field(default=0.5, ge=0, le=10)
    cost_per_order: float = Field(default=20, ge=0, le=1000)
    min_volume: int = Field(default=1, ge=0)
    lot: int = Field(default=75, ge=1, le=10000)


@router.post("/api/options/backtest")
def backtest(body: Backtest):
    u = _underlying(body.underlying)
    try:
        span = ods.first_last(body.source, u)
    except KeyError:
        raise HTTPException(status_code=404, detail="That custom source no longer exists")
    if not span:
        raise HTTPException(status_code=404, detail=f"No {u} history installed - download some in Settings › Options")
    start, end = max(body.start or span[0], span[0]), min(body.end or span[1], span[1])
    if start > end:
        raise HTTPException(status_code=400, detail=f"The installed {u} data covers {span[0]} to {span[1]}")
    t0 = time.time()
    days = ods.days(body.source, u, start, end, body.entry_dte)
    out = ob.run(days, body.model_dump())
    return {"underlying": u, "source": body.source, "start": start.isoformat(), "end": end.isoformat(),
            "days": len(days), "seconds": round(time.time() - t0, 2), **out}


# --- custom dataset URLs (app/core/options_sources.py) ---

class SourceUrl(BaseModel):
    url: str = Field(max_length=2000)


class SourceFile(BaseModel):
    path: str = Field(max_length=1000)
    url: str = Field(max_length=2000)
    size: int | None = None


class SourcePreview(BaseModel):
    file: SourceFile


class SourceMapping(BaseModel):
    date: str | None = None
    expiry: str | None = None
    strike: str | None = None
    option_type: str | None = None
    close: str | None = None
    settle: str | None = None
    volume: str | None = None
    oi: str | None = None
    underlying: str | None = None
    spot: str | None = None
    granularity: str | None = None


class SourceCreate(BaseModel):
    name: str = Field(default="Custom dataset", max_length=80)
    url: str = Field(max_length=2000)
    kind: str | None = None
    licence: str | None = Field(default=None, max_length=200)
    version: str | None = Field(default=None, max_length=200)
    files: list[SourceFile] = Field(min_length=1, max_length=2000)
    mapping: SourceMapping
    underlying: Literal["NIFTY", "BANKNIFTY", "FINNIFTY"] | None = None  # when no underlying column


class SourcePatch(BaseModel):
    name: str | None = Field(default=None, max_length=80)
    enabled: bool | None = None
    mapping: SourceMapping | None = None
    underlying: Literal["NIFTY", "BANKNIFTY", "FINNIFTY"] | None = None


def _src(fn, *a, **kw):
    try:
        return fn(*a, **kw)
    except KeyError:
        raise HTTPException(status_code=404, detail="No such source")
    except (ValueError, OSError, requests.RequestException) as e:
        raise HTTPException(status_code=400, detail=str(e)[:300])


@router.post("/api/options/sources/resolve")
def sources_resolve(body: SourceUrl):
    return _src(osrc.resolve, body.url)


@router.post("/api/options/sources/preview")
def sources_preview(body: SourcePreview):
    return _src(osrc.preview, body.file.url, body.file.path)


@router.get("/api/options/sources")
def sources_list():
    return osrc.listing()


@router.post("/api/options/sources")
def sources_create(body: SourceCreate):
    d = body.model_dump()
    d["files"] = [f for f in d["files"] if osrc.urlsplit(f["url"]).scheme == "https"]
    return _src(osrc.create, d)


@router.patch("/api/options/sources/{sid}")
def sources_patch(sid: str, body: SourcePatch):
    ch = body.model_dump(exclude_none=True)
    return _src(osrc.patch, sid, **ch)


@router.post("/api/options/sources/{sid}/check")
def sources_check(sid: str):
    return _src(osrc.check, sid)


@router.post("/api/options/sources/{sid}/sync")
def sources_sync(sid: str):
    return _src(osrc.sync, sid)


@router.delete("/api/options/sources/{sid}")
def sources_delete(sid: str):
    _src(osrc.delete, sid)
    return osrc.listing()


class OptionsSettings(BaseModel):
    risk_free_rate: float = Field(ge=0, le=20)


@router.get("/api/settings/options")
def get_settings():
    return {"risk_free_rate": rate_pct(), "default": DEFAULT_RATE}


@router.put("/api/settings/options")
def put_settings(body: OptionsSettings):
    if not math.isfinite(body.risk_free_rate):
        raise HTTPException(status_code=400, detail="rate must be a number")
    db.set_setting_value(RATE_KEY, str(round(body.risk_free_rate, 3)))
    return get_settings()


def _loop():
    """Once the evening's file is due, fetch it - and any day missed while the app was down."""
    while True:
        try:
            if fb.missing_days():
                fb.sync()
        except Exception:  # noqa: BLE001 - a network blip just waits for the next tick
            pass
        time.sleep(30 * 60)


def start():
    threading.Thread(target=_loop, daemon=True, name="fo-bhavcopy").start()
