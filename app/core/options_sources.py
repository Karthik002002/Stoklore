"""Custom option datasets added by URL (/options?tab=datasets, "My sources"): any Hugging Face dataset
or file, Zenodo record, GitHub repo/folder/file or direct https link to .parquet / .csv / .csv.gz.

    resolve(url)  -> the file list (+ licence, gated, upstream version), nothing downloaded
    preview(url)  -> columns, 20 rows and a guessed column mapping for one file
    create(...)   -> saved definition; a background job downloads, converts and validates

Every source is converted to one normalised parquet per file - one row per contract per day
(underlying, date, expiry, strike, option_type, close, settle_price, volume, oi, spot) - which the
backtester reads exactly like the built-in dataset. Minute data is rolled up to daily (last close,
summed volume). Rows with no date/expiry/strike/type, a price <= 0, negative volume or an expiry before
the trade date are dropped and counted, never guessed.

Definitions live in local_data/options_data/custom/sources.json (no database table), data under
local_data/options_data/custom/<id>/. Safety, since the server fetches user URLs: https only, every
host (and every redirect hop) must resolve to public addresses, size caps per file and per source,
data is only parsed (parquet/csv via DuckDB), never executed. Zip archives aren't supported yet.
"""
import ipaddress
import json
import re
import shutil
import socket
import threading
import uuid
from datetime import datetime
from pathlib import Path
from urllib.parse import quote, urljoin, urlsplit

import duckdb
import requests

from app.core.config import IST

ROOT = Path("local_data/options_data/custom")
FILE_CAP = 2 * 1024**3  # bytes per file
SOURCE_CAP = 10 * 1024**3  # bytes per source
PREVIEW_CAP = 100 * 1024**2  # a whole parquet / gz file fetched for a preview
EXTS = (".parquet", ".csv", ".csv.gz")
FIELDS = ("date", "expiry", "strike", "option_type", "close", "settle", "volume", "oi", "underlying", "spot",
          "granularity")
REQUIRED = ("date", "expiry", "strike", "option_type", "close")
# header names seen in the open datasets and the exchange's own files, lower-cased, best first
GUESS = {
    "date": ("date", "trade_date", "tradedate", "traddt", "timestamp", "datetime", "ts", "time"),
    "expiry": ("expiry", "expiry_date", "expirydate", "xprydt", "exp", "expiry_dt"),
    "strike": ("strike", "strike_price", "strikeprice", "strkpric", "strike_pr"),
    "option_type": ("option_type", "optiontype", "optntp", "opt_type", "type", "right", "cp", "call_put"),
    "close": ("close", "clspric", "close_price", "ltp", "last", "last_price"),
    "settle": ("settle_price", "settle", "sttlmpric", "settlement_price", "settle_pr"),
    "volume": ("volume", "ttltradgvol", "vol", "contracts", "traded_qty"),
    "oi": ("oi", "open_interest", "opnintrst", "openinterest", "open_int"),
    "underlying": ("underlying", "symbol", "tckrsymb", "name", "index", "ticker"),
    "spot": ("spot", "underlying_price", "undrlygpric", "underlying_value", "spot_price"),
    "granularity": ("granularity",),
}
UNDERLYINGS = ("NIFTY", "BANKNIFTY", "FINNIFTY")

_lock = threading.Lock()
jobs = {}  # source id -> {"running", "done", "total", "current", "error"}


# --- fetching ------------------------------------------------------------------------------------

def _public(host):
    try:
        infos = socket.getaddrinfo(host, 443, proto=socket.IPPROTO_TCP)
    except socket.gaierror:
        raise ValueError(f"can't resolve {host}")
    for info in infos:
        if not ipaddress.ip_address(info[4][0].split("%")[0]).is_global:
            raise ValueError(f"{host} points at a private or local address")


# ponytail: checks the resolved address before requests resolves it again (a DNS-rebinding race is
# possible); pin the IP with a custom adapter if this ever serves more than the owner.
def fetch(url, cap=FILE_CAP, dest=None, headers=None):
    """GET over https with every hop checked. Returns the body (bytes), or writes it to dest and
    returns the size. Raises on anything over `cap` bytes."""
    for _ in range(6):
        p = urlsplit(url)
        if p.scheme != "https" or not p.hostname:
            raise ValueError("only https:// links are supported")
        _public(p.hostname)
        r = requests.get(url, stream=True, allow_redirects=False, timeout=60,
                         headers={"User-Agent": "stoklore-options-datasets", **(headers or {})})
        if r.is_redirect or r.status_code in (301, 302, 303, 307, 308):
            url = urljoin(url, r.headers.get("location", ""))
            r.close()
            continue
        if r.status_code in (401, 403):
            raise ValueError("needs access (gated or private) - open the page and request it")
        if r.status_code >= 400 and r.status_code != 416:
            raise ValueError(f"HTTP {r.status_code} from {p.hostname}")
        if int(r.headers.get("content-length") or 0) > cap:
            raise ValueError(f"larger than the {cap // 1024**2} MB limit")
        out, n = (open(dest, "wb") if dest else None), 0
        chunks = []
        try:
            for chunk in r.iter_content(1 << 20):
                n += len(chunk)
                if n > cap:
                    raise ValueError(f"larger than the {cap // 1024**2} MB limit")
                out.write(chunk) if out else chunks.append(chunk)
        finally:
            if out:
                out.close()
            r.close()
        return n if dest else b"".join(chunks)
    raise ValueError("too many redirects")


def _json(url):
    return json.loads(fetch(url, cap=50 * 1024**2))


def _ok(path):
    return path.lower().endswith(EXTS)


# --- resolving a URL into files ------------------------------------------------------------------

def resolve(url):
    """{kind, name, licence, gated, version, files: [{path, url, size}], skipped} for a source URL."""
    url = url.strip()
    p = urlsplit(url)
    if p.scheme != "https":
        raise ValueError("only https:// links are supported")
    host, parts = (p.hostname or "").lower(), [x for x in p.path.split("/") if x]
    if host == "huggingface.co" and parts[:1] == ["datasets"] and len(parts) >= 3:
        repo = f"{parts[1]}/{parts[2]}"
        if len(parts) > 4 and parts[3] in ("resolve", "blob"):  # one file
            path = "/".join(parts[5:])
            info = _json(f"https://huggingface.co/api/datasets/{repo}")
            return _out("huggingface", repo, _hf_licence(info), bool(info.get("gated")), info.get("sha"),
                        [{"path": path, "url": f"https://huggingface.co/datasets/{repo}/resolve/{parts[4]}/{quote(path)}",
                          "size": None}])
        rev = parts[4] if len(parts) > 4 and parts[3] == "tree" else "main"
        sub = "/".join(parts[5:]) if len(parts) > 5 and parts[3] == "tree" else ""
        info = _json(f"https://huggingface.co/api/datasets/{repo}")
        # ponytail: one page of the tree API (1000 entries); follow its Link header if a dataset needs more
        tree = _json(f"https://huggingface.co/api/datasets/{repo}/tree/{rev}/{quote(sub)}?recursive=true")
        files = [x for x in tree if x.get("type") == "file"]
        return _out("huggingface", repo, _hf_licence(info), bool(info.get("gated")), info.get("sha"),
                    [{"path": x["path"], "url": f"https://huggingface.co/datasets/{repo}/resolve/{rev}/{quote(x['path'])}",
                      "size": x.get("size")} for x in files])
    if host in ("zenodo.org", "www.zenodo.org") and len(parts) >= 2 and parts[0] in ("records", "record"):
        rec = _json(f"https://zenodo.org/api/records/{parts[1]}")
        lic = ((rec.get("metadata") or {}).get("license") or {}).get("id")
        return _out("zenodo", (rec.get("metadata") or {}).get("title") or f"zenodo {parts[1]}", lic, False,
                    str(rec.get("revision") or rec.get("updated") or ""),
                    [{"path": f["key"], "url": (f.get("links") or {}).get("self"), "size": f.get("size")}
                     for f in rec.get("files") or []])
    if host == "github.com" and len(parts) >= 2:
        owner, name = parts[0], parts[1]
        repo = _json(f"https://api.github.com/repos/{owner}/{name}")
        ref = parts[3] if len(parts) > 3 and parts[2] in ("tree", "blob") else repo.get("default_branch", "main")
        sub = "/".join(parts[4:]) if len(parts) > 4 else ""
        lic = (repo.get("license") or {}).get("spdx_id")
        if len(parts) > 2 and parts[2] == "blob":
            files = [{"path": sub, "size": None}]
        else:
            tree = _json(f"https://api.github.com/repos/{owner}/{name}/git/trees/{quote(ref)}?recursive=1")
            files = [{"path": x["path"], "size": x.get("size")} for x in tree.get("tree", [])
                     if x.get("type") == "blob" and (not sub or x["path"].startswith(sub.rstrip("/") + "/"))]
        return _out("github", f"{owner}/{name}", lic, False, repo.get("pushed_at"),
                    [{**f, "url": f"https://raw.githubusercontent.com/{owner}/{name}/{quote(ref)}/{quote(f['path'])}"}
                     for f in files])
    if host == "raw.githubusercontent.com" or _ok(p.path):
        _public(host)
        return _out("direct", parts[-1] if parts else host, None, False, None,
                    [{"path": parts[-1] if parts else host, "url": url, "size": None}])
    raise ValueError("not a dataset link: use a Hugging Face, Zenodo or GitHub page, or a direct .parquet/.csv file")


def _hf_licence(info):
    card = info.get("cardData") or {}
    lic = card.get("license")
    return ", ".join(lic) if isinstance(lic, list) else lic


def _out(kind, name, licence, gated, version, files):
    ok = [f for f in files if f.get("url") and _ok(f["path"])]
    return {"kind": kind, "name": name, "licence": licence or None, "gated": gated, "version": version or None,
            "files": sorted(ok, key=lambda f: f["path"]), "skipped": len(files) - len(ok)}


# --- reading a file ------------------------------------------------------------------------------

def _con():
    c = duckdb.connect()
    c.execute("SET TimeZone = 'Asia/Kolkata'")
    c.execute("SET enable_progress_bar = false")
    return c


def _lit(s):
    return "'" + str(s).replace("'", "''") + "'"


def _reader(path):
    return f"read_parquet({_lit(path)})" if str(path).lower().endswith(".parquet") else f"read_csv({_lit(path)})"


def guess(columns):
    low = {c.lower(): c for c in columns}
    out = {}
    for k, names in GUESS.items():
        out[k] = next((low[n] for n in names if n in low), None)
    return out


def preview(file_url, path):
    """Columns, types, 20 rows and a guessed mapping for one file. Parquet and gzip are fetched whole
    (up to PREVIEW_CAP); a plain CSV only its first MB."""
    tmp = ROOT / "_preview"
    tmp.mkdir(parents=True, exist_ok=True)
    name = tmp / (uuid.uuid4().hex + next(e for e in (".parquet", ".csv.gz", ".csv") if path.lower().endswith(e)))
    try:
        if name.suffix == ".csv" and not name.name.endswith(".csv.gz"):
            body = fetch(file_url, cap=2 * 1024**2, headers={"Range": "bytes=0-1048575"})[:1048576]
            name.write_bytes(body[: body.rfind(b"\n") + 1] if b"\n" in body else body)
        else:
            fetch(file_url, cap=PREVIEW_CAP, dest=name)
        c = _con()
        rel = c.sql(f"select * from {_reader(name)} limit 20")
        cols, types = rel.columns, [str(t) for t in rel.types]
        rows = [[None if v is None else str(v) for v in r] for r in rel.fetchall()]
        return {"columns": cols, "types": types, "rows": rows, "mapping": guess(cols)}
    except ValueError:
        raise
    except Exception as e:  # noqa: BLE001 - a file DuckDB can't parse is a user-facing error
        raise ValueError(f"can't read {path}: {e}") from None
    finally:
        name.unlink(missing_ok=True)


def _col(m, k):
    return '"' + m[k].replace('"', '""') + '"' if m.get(k) else None


def _date(c):
    return (f"coalesce(CASE WHEN TRY_CAST({c} AS DOUBLE) > 1e11 THEN CAST(to_timestamp(TRY_CAST({c} AS DOUBLE) / 1000) AS DATE)"
            f" WHEN TRY_CAST({c} AS DOUBLE) > 1e8 THEN CAST(to_timestamp(TRY_CAST({c} AS DOUBLE)) AS DATE) END,"
            f" CAST(TRY_CAST({c} AS TIMESTAMPTZ) AS DATE),"
            f" CAST(try_strptime(CAST({c} AS VARCHAR), ['%d-%b-%Y', '%d-%m-%Y', '%d/%m/%Y', '%d%b%Y', '%Y%m%d', '%d-%b-%y']) AS DATE))")


def convert(src, out, m, underlying=None):
    """Normalise one downloaded file into `out` (parquet). Returns {rows, kept, dropped}."""
    missing = [k for k in REQUIRED if not m.get(k)]
    if missing or not (m.get("underlying") or underlying):
        raise ValueError(f"map the {', '.join(missing or ['underlying'])} column first")
    c = _con()
    num = lambda k: f"TRY_CAST({_col(m, k)} AS DOUBLE)" if m.get(k) else "NULL::DOUBLE"  # noqa: E731
    und = f"upper(trim(CAST({_col(m, 'underlying')} AS VARCHAR)))" if m.get("underlying") else _lit(underlying.upper())
    where = ""
    if m.get("granularity"):
        g = _col(m, "granularity")
        daily = c.sql(f"select count(*) from {_reader(src)} where lower(CAST({g} AS VARCHAR)) in ('1d','d','day','daily','eod')").fetchone()[0]
        where = f"WHERE lower(CAST({g} AS VARCHAR)) in ('1d','d','day','daily','eod')" if daily else ""
    ts = _col(m, "date")
    x = f"""x AS (
        SELECT {und} AS underlying, {_date(ts)} AS date, {_date(_col(m, 'expiry'))} AS expiry,
               {num('strike')} AS strike,
               CASE upper(trim(CAST({_col(m, 'option_type')} AS VARCHAR)))
                    WHEN 'CE' THEN 'CE' WHEN 'C' THEN 'CE' WHEN 'CALL' THEN 'CE'
                    WHEN 'PE' THEN 'PE' WHEN 'P' THEN 'PE' WHEN 'PUT' THEN 'PE' END AS option_type,
               {num('close')} AS close, {num('settle')} AS settle_price, {num('volume')} AS volume,
               {num('oi')} AS oi, {num('spot')} AS spot,
               coalesce(TRY_CAST({ts} AS TIMESTAMP), TRY_CAST({ts} AS DOUBLE)::BIGINT::TIMESTAMP) AS ts
        FROM {_reader(src)} {where}),
      v AS (SELECT *, date IS NOT NULL AND expiry IS NOT NULL AND strike > 0 AND option_type IS NOT NULL
                      AND close > 0 AND coalesce(volume, 0) >= 0 AND expiry >= date AS ok FROM x)"""
    rows, bad = c.sql(f"WITH {x} SELECT count(*), count(*) FILTER (WHERE NOT ok) FROM v").fetchone()
    c.execute(f"""COPY (WITH {x}
        SELECT underlying, date, expiry, strike, option_type, arg_max(close, ts) AS close,
               arg_max(settle_price, ts) AS settle_price, sum(volume) AS volume, arg_max(oi, ts) AS oi,
               arg_max(spot, ts) AS spot
        FROM v WHERE ok GROUP BY ALL) TO {_lit(out)} (FORMAT parquet)""")
    kept = c.sql(f"select count(*) from read_parquet({_lit(out)})").fetchone()[0]
    return {"rows": rows, "kept": kept, "dropped": bad}


# --- saved sources -------------------------------------------------------------------------------

def _store():
    p = ROOT / "sources.json"
    return json.loads(p.read_text()) if p.exists() else []


def _save(items):
    ROOT.mkdir(parents=True, exist_ok=True)
    tmp = ROOT / "sources.json.tmp"
    tmp.write_text(json.dumps(items, indent=1))
    tmp.replace(ROOT / "sources.json")


def _update(sid, **patch):
    with _lock:
        items = _store()
        for s in items:
            if s["id"] == sid:
                s.update(patch)
        _save(items)


def get(sid):
    s = next((x for x in _store() if x["id"] == sid), None)
    if not s:
        raise KeyError(sid)
    return s


def _dir(sid):
    if not re.fullmatch(r"[0-9a-f]{12}", sid):
        raise KeyError(sid)
    return ROOT / sid


def listing():
    out = []
    for s in _store():
        d = _dir(s["id"])
        size = sum(p.stat().st_size for p in d.rglob("*") if p.is_file()) if d.exists() else 0
        out.append({**s, "disk": size, "job": jobs.get(s["id"])})
    return out


def coverage(sid, u=None):
    files = sorted(str(p) for p in (_dir(sid) / "norm").glob("*.parquet"))
    if not files:
        return {}
    rows = _con().sql(f"""select underlying, min(date), max(date), count(distinct date) from read_parquet({files!r})
                          {'where underlying = ' + _lit(u) if u else ''} group by 1 order by 1""").fetchall()
    return {r[0]: {"first": r[1].isoformat(), "last": r[2].isoformat(), "days": r[3]} for r in rows}


def create(defn):
    """Save a source {name, url, files, mapping, underlying} and start downloading it."""
    files = defn.get("files") or []
    if not files:
        raise ValueError("pick at least one file")
    if sum(f.get("size") or 0 for f in files) > SOURCE_CAP:
        raise ValueError(f"over the {SOURCE_CAP // 1024**3} GB limit per source")
    s = {"id": uuid.uuid4().hex[:12], "name": (defn.get("name") or "Custom dataset")[:80], "url": defn["url"],
         "kind": defn.get("kind"), "licence": defn.get("licence"), "version": defn.get("version"),
         "files": [{"path": f["path"], "url": f["url"], "size": f.get("size")} for f in files],
         "mapping": {k: defn.get("mapping", {}).get(k) for k in FIELDS}, "underlying": defn.get("underlying"),
         "enabled": True, "created": datetime.now(IST).isoformat(), "synced": None, "report": None,
         "update": None}
    with _lock:
        _save(_store() + [s])
    sync(s["id"])
    return s


def patch(sid, **changes):
    s = get(sid)
    allowed = {k: v for k, v in changes.items() if k in ("name", "enabled", "mapping", "underlying") and v is not None}
    _update(sid, **allowed)
    if "mapping" in allowed or "underlying" in allowed:
        sync(sid, download=False)  # re-convert only
    return get(sid) | {"job": jobs.get(sid)}


def delete(sid):
    d = _dir(sid)
    with _lock:
        _save([x for x in _store() if x["id"] != sid])
    if d.exists():
        shutil.rmtree(d)


def check(sid):
    """Compare upstream with what was downloaded: changed or new sizes / version."""
    s = get(sid)
    now = resolve(s["url"])
    have = {f["path"]: f.get("size") for f in s["files"]}
    up = {f["path"]: f.get("size") for f in now["files"]}
    changed = [p for p in have if p in up and up[p] is not None and have[p] is not None and up[p] != have[p]]
    gone = [p for p in have if p not in up]
    info = {"checked": datetime.now(IST).isoformat(), "version": now["version"], "changed": changed, "gone": gone,
            "new_version": bool(now["version"] and s.get("version") and now["version"] != s["version"])}
    _update(sid, update=info)
    return info


def _run(sid, download):
    job = jobs[sid]
    try:
        s = get(sid)
        d = _dir(sid)
        (d / "raw").mkdir(parents=True, exist_ok=True)
        (d / "norm").mkdir(parents=True, exist_ok=True)
        refresh = set((s.get("update") or {}).get("changed") or [])
        report, used = [], 0
        for i, f in enumerate(s["files"]):
            job["current"] = f["path"]
            ext = next(e for e in (".parquet", ".csv.gz", ".csv") if f["path"].lower().endswith(e))
            raw, norm = d / "raw" / f"{i}{ext}", d / "norm" / f"{i}.parquet"
            if download and (not raw.exists() or f["path"] in refresh):
                part = raw.with_name(raw.name + ".part")
                n = fetch(f["url"], cap=min(FILE_CAP, SOURCE_CAP - used), dest=part)
                part.replace(raw)
                f["size"] = n
            if not raw.exists():
                continue
            used += raw.stat().st_size
            try:
                report.append({"path": f["path"], **convert(raw, norm, s["mapping"], s.get("underlying"))})
            except Exception as e:  # noqa: BLE001 - one bad file is reported, the rest still convert
                norm.unlink(missing_ok=True)
                report.append({"path": f["path"], "error": str(e)[:300]})
            job["done"] += 1
        _update(sid, files=s["files"], report=report, coverage=coverage(sid), synced=datetime.now(IST).isoformat(),
                update=None if download else s.get("update"))
    except Exception as e:  # noqa: BLE001 - shown on the source row
        job["error"] = str(e)[:300]
    finally:
        job.update(running=False, current=None)


def sync(sid, download=True):
    s = get(sid)
    with _lock:
        if (jobs.get(sid) or {}).get("running"):
            return jobs[sid]
        jobs[sid] = {"running": True, "done": 0, "total": len(s["files"]), "current": None, "error": None}
    threading.Thread(target=_run, args=(sid, download), daemon=True).start()
    return jobs[sid]


def days_files(sid):
    s = get(sid)
    if not s.get("enabled", True):
        return []
    return sorted(str(p) for p in (_dir(sid) / "norm").glob("*.parquet"))


if __name__ == "__main__":
    import tempfile

    assert guess(["TckrSymb", "XpryDt", "StrkPric", "OptnTp", "ClsPric", "SttlmPric", "TradDt"]) | {} == {
        "date": "TradDt", "expiry": "XpryDt", "strike": "StrkPric", "option_type": "OptnTp", "close": "ClsPric",
        "settle": "SttlmPric", "volume": None, "oi": None, "underlying": "TckrSymb", "spot": None, "granularity": None}
    for bad in ("http://example.com/a.csv", "https://127.0.0.1/a.csv", "https://localhost/a.parquet"):
        try:
            resolve(bad)
            raise AssertionError(bad)
        except ValueError:
            pass
    with tempfile.TemporaryDirectory() as t:
        src, out = Path(t) / "m.csv", Path(t) / "n.parquet"
        # minute bars (IST, tz-aware) for one call -> one daily row: last close 12, volume 30;
        # a PUT with a dd-Mon-YYYY expiry; then rows to drop: no type, price 0, expiry before the date
        src.write_text(
            "ts,exp,k,right,px,qty\n"
            "2025-01-02T09:15:00+05:30,2025-01-09,23800,CALL,10,10\n"
            "2025-01-02T15:29:00+05:30,2025-01-09,23800,CALL,12,20\n"
            "2025-01-02T15:29:00+05:30,09-Jan-2025,23800,P,7.5,5\n"
            "2025-01-02T15:29:00+05:30,2025-01-09,23800,X,7.5,5\n"
            "2025-01-02T15:29:00+05:30,2025-01-09,23900,CE,0,5\n"
            "2025-01-10T15:29:00+05:30,2025-01-09,23900,CE,3,5\n")
        m = {"date": "ts", "expiry": "exp", "strike": "k", "option_type": "right", "close": "px", "volume": "qty"}
        r = convert(src, out, m, "nifty")
        assert r == {"rows": 6, "kept": 2, "dropped": 3}, r
        got = _con().sql(f"select underlying, date::varchar, expiry::varchar, strike, option_type, close, volume "
                         f"from read_parquet({_lit(out)}) order by option_type").fetchall()
        assert got == [("NIFTY", "2025-01-02", "2025-01-09", 23800.0, "CE", 12.0, 30.0),
                       ("NIFTY", "2025-01-02", "2025-01-09", 23800.0, "PE", 7.5, 5.0)], got
        try:
            convert(src, out, {**m, "close": None}, "NIFTY")
            raise AssertionError("unmapped close")
        except ValueError:
            pass
    print("options_sources: all checks passed")
