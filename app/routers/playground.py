"""Python playground: Dhan Cloud scripts edited in Stoklore and run on past days (app/core/playground.py).

A run is saved as an ordinary engine run file (id `pg-…`), so it opens on the run page too."""
import json
import queue
import re
import threading
import time
from datetime import date, timedelta

from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse

from app.core import dhan_orders, playground as pg
from app.services import playground_bundle as bundle
from app.routers import engine
from app.schemas import PlaygroundBundleSetup, PlaygroundCopyRequest, PlaygroundRunRequest, PlaygroundScript

router = APIRouter(tags=["playground"])
WARMUP = 130  # calendar days of bars before the first day: main.py asks for 85


def _read(name):
    try:
        return pg.read(name)
    except ValueError as e:
        raise HTTPException(422, str(e)) from e
    except FileNotFoundError as e:
        raise HTTPException(404, str(e)) from e


@router.get("/api/playground/scripts")
def playground_scripts():
    return pg.scripts()


@router.get("/api/playground/scripts/{name}")
def playground_script(name: str):
    return _read(name)


@router.put("/api/playground/scripts/{name}")
def playground_save(name: str, req: PlaygroundScript):
    try:
        return pg.save(name, req.files, req.requirements, req.vars)
    except ValueError as e:
        raise HTTPException(422, str(e)) from e


@router.post("/api/playground/scripts/{name}/copy")
def playground_copy(name: str, req: PlaygroundCopyRequest):
    _read(name)
    try:
        return pg.copy(name, req.name)
    except ValueError as e:
        raise HTTPException(422, str(e)) from e


@router.get("/api/playground/scripts/{name}/bundle-setup")
def playground_bundle_setup(name: str):
    _read(name)
    return bundle.setup(name)


@router.put("/api/playground/scripts/{name}/bundle-setup")
def playground_bundle_save(name: str, req: PlaygroundBundleSetup | None = None):
    """The morning bundle's setup; no body switches it off."""
    _read(name)
    try:
        return bundle.save_setup(name, req.model_dump() if req else None)
    except ValueError as e:
        raise HTTPException(422, str(e)) from e


@router.post("/api/playground/scripts/{name}/bundle")
def playground_bundle_make(name: str):
    """Makes today's bundle now, replacing one already made."""
    _read(name)
    try:
        return bundle.build(name, manual=True)
    except ValueError as e:
        raise HTTPException(422, str(e)) from e


@router.get("/api/playground/bundles/today")
def playground_bundles_today():
    return bundle.today()


@router.post("/api/playground/ids")
def playground_ids(symbols: list[str]):
    """Dhan's security id for each stock - what SYMBOLS needs on Dhan Cloud - or null."""
    return {s: dhan_orders.security_id(s) for s in engine._symbols(symbols)}


@router.post("/api/playground/run")
def playground_run(req: PlaygroundRunRequest):
    """Runs the saved script. Streams NDJSON: `day` {day, of} as each day finishes, then `done` {run}
    (the runs-list row), `error` (the script's own: message, file, line, traceback, day, log) or
    `failed` {message} (anything else)."""
    script, symbols, root = _read(req.script), engine._symbols(req.symbols), engine._root()
    if req.params:
        if bad := [k for k in req.params if not re.match(r"^\w+$", k)]:
            raise HTTPException(422, f"Not a setting name: {', '.join(bad)}")
        script = {**script, "vars": {**script["vars"], "PARAMS": pg.with_params(script["vars"].get("PARAMS", ""), req.params)}}

    def work(q, stop):
        try:
            t0 = time.monotonic()
            start = (date.today() - timedelta(days=int(req.days * 1.6) + WARMUP)).isoformat()
            got, _, skipped = engine._stock_bars(symbols, "5m", start, None)
            if not got:
                raise ValueError(engine._nothing_left(skipped))
            days = pg.trading_days(got, req.days)
            ids = {s: dhan_orders.security_id(s) or str(900000 + i) for i, s in enumerate(got)}
            res = pg.run(script, got, ids, days, req.slippage_bps, stop=stop,
                         progress=lambda i, n: q.put({"type": "day", "day": i, "of": n}))
            if res is None:
                return
            if res["error"]:
                q.put({"type": "error", **res["error"], "log": res["logs"].get(res["error"]["day"], "")})
                return
            coverage = {}
            for s, rows in got.items():
                have = sorted({b["date"] for b in rows} & set(days))
                missing = [d for d in days if d not in have]
                coverage[s] = {"from": have[0] if have else days[0], "to": have[-1] if have else days[0], "sessions": len(have),
                               **({"missing": {"sessions": len(missing), "from": missing[0], "to": missing[-1]}} if missing else {})}
            rep = pg.report(script, res, days, list(got), coverage, req.slippage_bps,
                            {"mode": "dates", "years": None, "start": days[0], "end": days[-1]}, round((time.monotonic() - t0) * 1000))
            rep["skipped"] = skipped
            if req.label:
                rep["label"] += f" · {req.label}"
            rep["batch"], rep["collection"] = req.batch, req.collection
            rep["playground"]["symbols"] = symbols
            folder = engine._runs(root)[0]
            folder.mkdir(parents=True, exist_ok=True)
            path = folder / f"{rep['id']}.json"
            path.write_text(json.dumps(rep))
            q.put({"type": "done", "run": engine._row(path)})
        except Exception as e:  # noqa: BLE001 - whatever it was, the page has to hear about it
            q.put({"type": "failed", "message": str(getattr(e, "detail", e))})
        finally:
            q.put(None)

    def events():
        q, stop = queue.Queue(), threading.Event()
        threading.Thread(target=work, args=(q, stop), daemon=True).start()
        try:
            yield {"type": "start"}
            while (e := q.get()) is not None:
                yield e
        finally:
            stop.set()  # the page went away: the sandboxed run is killed

    return StreamingResponse((json.dumps(e) + "\n" for e in events()), media_type="application/x-ndjson")
