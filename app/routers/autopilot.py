"""/api/autopilots - the Autopilot page's endpoints. Logic lives in app/core/autopilot.py (pure) and
app/services/autopilot.py (the steps); these only validate, store and read back."""
from datetime import date

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from app.core import autopilot as ap
from app.core import db, dhan_orders
from app.services import autopilot as svc

router = APIRouter()

#: Paper days an Autopilot needs before it may go live, and the words that confirm it.
LIVE_AFTER_DAYS = 20
LIVE_CONFIRM = "GO LIVE"


class AutopilotBody(BaseModel):
    config: dict
    confirm: str | None = None


class PauseBody(BaseModel):
    paused: bool


class RunBody(BaseModel):
    half: str  # morning | evening
    day: date | None = None


class PreviewBody(BaseModel):
    source: str = "screen"
    screen_url: str = ""
    watchlists: list[str] = []
    symbols: list[str] = []
    universe: dict = {}
    mode: str = "backtest"


def _get(autopilot_id):
    row = db.get_autopilot(autopilot_id)
    if not row:
        raise HTTPException(404, f"No Autopilot {autopilot_id}")
    return row


def _validate(cfg):
    try:
        return ap.validate(cfg)
    except ValueError as e:
        raise HTTPException(422, str(e)) from e


def _guard(cfg, autopilot_id=None, confirm=None, before=None):
    """Two Autopilots handing one strategy's engine different lists would overwrite each other's
    file on the VM; and live needs a paper record plus a typed confirmation."""
    if cfg["mode"] != "backtest":
        for other in db.list_autopilots():
            oc = other["config"]
            if other["id"] != autopilot_id and not other["paused"] and oc["mode"] != "backtest" and oc["strategy"] == cfg["strategy"]:
                raise HTTPException(409, f"“{oc['name']}” already sends {cfg['strategy']} to the VM - "
                                         "pause it or give this one another strategy")
    if cfg["mode"] == "live" and (before or {}).get("mode") != "live":
        days = [d for d in db.list_autopilot_days(autopilot_id)] if autopilot_id else []
        paper = sum(1 for d in days if d.get("paper"))
        if paper < LIVE_AFTER_DAYS:
            raise HTTPException(422, f"{paper} of {LIVE_AFTER_DAYS} paper days so far - run it on paper first")
        if (confirm or "").strip() != LIVE_CONFIRM:
            raise HTTPException(422, f"type {LIVE_CONFIRM} to confirm real orders")


def _summary(row):
    days = db.list_autopilot_days(row["id"])
    last = svc.with_alerts(days[0]) if days else None
    return {
        **row,
        "next": svc.next_runs(row["config"]),
        "running": svc.running(row["id"]),
        "last_day": last,
        "paper_days": sum(1 for d in days if d.get("paper")),
        "spark": [{"day": d["day"], "net": (d.get("paper") or d.get("backtest") or {}).get("net")} for d in reversed(days[:30])],
    }


@router.get("/api/autopilots")
def list_autopilots():
    return [_summary(r) for r in db.list_autopilots()]


@router.get("/api/autopilots/defaults")
def autopilot_defaults():
    return {"config": ap.defaults(), "live_after_days": LIVE_AFTER_DAYS, "live_confirm": LIVE_CONFIRM}


@router.post("/api/autopilots/preview")
def autopilot_preview(body: PreviewBody):
    """What the source would give today, without saving anything - the setup form's "Try it"."""
    universe = {**ap.defaults()["universe"], **body.universe}
    try:
        symbols = [s.strip().upper() for s in body.symbols if s.strip()]
        screen = svc.source_rows({"source": body.source, "screen_url": body.screen_url,
                                  "watchlists": body.watchlists, "symbols": symbols})
    except Exception as e:  # noqa: BLE001 - a bad URL, a login wall: shown on the form as is
        raise HTTPException(422, str(e)) from e
    needs_ids = body.mode != "backtest"
    ids = {r["symbol"]: dhan_orders.security_id(r["symbol"]) for r in screen["rows"] if r.get("symbol")} if needs_ids else {}
    kept, dropped = ap.choose(screen["rows"], universe, svc._turnover(), ids, needs_ids)
    return {"name": screen.get("name"), "total": screen.get("total"), "fetched": len(screen["rows"]),
            "truncated": screen.get("truncated"), "kept": kept, "dropped": dropped}


@router.post("/api/autopilots")
def create_autopilot(body: AutopilotBody):
    cfg = _validate(body.config)
    if cfg["mode"] == "live":
        raise HTTPException(422, "a new Autopilot starts on backtest or paper")
    _guard(cfg)
    return _summary(db.create_autopilot(cfg))


@router.get("/api/autopilots/{autopilot_id}")
def get_autopilot(autopilot_id: int):
    return _summary(_get(autopilot_id))


@router.put("/api/autopilots/{autopilot_id}")
def update_autopilot(autopilot_id: int, body: AutopilotBody):
    row = _get(autopilot_id)
    cfg = _validate(body.config)
    _guard(cfg, autopilot_id, body.confirm, row["config"])
    changes = ap.diff(row["config"], cfg)
    return _summary(db.update_autopilot(autopilot_id, cfg, changes))


@router.post("/api/autopilots/{autopilot_id}/pause")
def pause_autopilot(autopilot_id: int, body: PauseBody):
    row = _get(autopilot_id)
    if not body.paused:
        _guard(row["config"], autopilot_id, before=row["config"])
    out = db.set_autopilot_paused(autopilot_id, body.paused, "paused by you" if body.paused else None)
    err = svc.stand_down(row["config"]) if body.paused else None
    return {**_summary(out), "stand_down_error": err}


@router.delete("/api/autopilots/{autopilot_id}")
def delete_autopilot(autopilot_id: int):
    row = _get(autopilot_id)
    err = svc.stand_down(row["config"])
    return {"deleted": db.delete_autopilot(autopilot_id), "stand_down_error": err}


@router.get("/api/autopilots/{autopilot_id}/days")
def autopilot_days(autopilot_id: int):
    _get(autopilot_id)
    return [svc.with_alerts(d) for d in db.list_autopilot_days(autopilot_id)]


@router.get("/api/autopilots/{autopilot_id}/review")
def autopilot_review(autopilot_id: int):
    _get(autopilot_id)
    days = list(reversed(db.list_autopilot_days(autopilot_id)))
    out = ap.review(days)
    out["costs"] = round(sum((d.get("paper") or d.get("backtest") or {}).get("costs") or 0 for d in days), 2)
    paired = [d for d in days if d.get("paper") and d.get("backtest")]
    out["gap"] = {"days": len(paired),
                  "avg": round(sum(d["paper"]["net"] - d["backtest"]["net"] for d in paired) / len(paired), 2) if paired else None}
    syms = [[k["symbol"] for k in (d.get("universe") or [])] for d in days]
    out["overlap"] = [ap.overlap(b, a) for a, b in zip(syms, syms[1:])]
    return out


@router.get("/api/autopilots/{autopilot_id}/trades")
def autopilot_trades(autopilot_id: int):
    """Every trade of every day, for the Review tab's breakdowns."""
    return {"strategy": _get(autopilot_id)["config"]["strategy"], "trades": svc.all_trades(autopilot_id)}


@router.get("/api/autopilots/{autopilot_id}/history")
def autopilot_history(autopilot_id: int):
    _get(autopilot_id)
    made = ap.by_config(db.list_autopilot_days(autopilot_id))
    return [{**h, "result": made.get(h["id"])} for h in db.autopilot_history(autopilot_id)]


@router.post("/api/autopilots/{autopilot_id}/run")
def run_autopilot(autopilot_id: int, body: RunBody):
    row = _get(autopilot_id)
    if body.half not in ("morning", "evening"):
        raise HTTPException(422, "half must be morning or evening")
    day = body.day or svc.last_trading_day()
    if not svc.run_now(row, body.half, day):
        raise HTTPException(409, f"the {body.half} is already running")
    return {"started": body.half, "day": day}
