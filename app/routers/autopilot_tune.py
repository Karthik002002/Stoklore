"""/api/autopilots/{id}/tune* - the Autopilot's Tune tab. Rules in app/core/autopilot_tune.py, the
work in app/services/autopilot_tune.py. Nothing here changes the Autopilot."""
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from app.core import db
from app.services import autopilot_tune as svc

router = APIRouter()


class TuneBody(BaseModel):
    name: str = Field("", max_length=80)
    values: dict[str, list[float]]
    combine: str = "every"
    days: int = 60
    hold: int = 10
    symbols: list[str] = Field(min_length=1, max_length=50)


def _get(autopilot_id):
    row = db.get_autopilot(autopilot_id)
    if not row:
        raise HTTPException(404, f"No Autopilot {autopilot_id}")
    return row


@router.get("/api/autopilots/{autopilot_id}/tune/setup")
def tune_setup(autopilot_id: int):
    return svc.setup(_get(autopilot_id)["config"])


@router.get("/api/autopilots/{autopilot_id}/tune/stocks")
def tune_stocks(autopilot_id: int):
    try:
        return svc.stocks(_get(autopilot_id)["config"])
    except HTTPException:
        raise
    except Exception as e:  # noqa: BLE001 - a login wall, a deleted list: the form shows it as is
        raise HTTPException(422, str(e)) from e


@router.get("/api/autopilots/{autopilot_id}/tunes")
def list_tunes(autopilot_id: int):
    _get(autopilot_id)
    return svc.list_runs(autopilot_id)


@router.post("/api/autopilots/{autopilot_id}/tunes")
def create_tune(autopilot_id: int, body: TuneBody):
    return svc.start(_get(autopilot_id), body.name, body.values, body.combine, body.days, body.hold, body.symbols)


@router.get("/api/autopilots/{autopilot_id}/tunes/{run_id}")
def get_tune(autopilot_id: int, run_id: str):
    return svc.get(autopilot_id, run_id)


@router.delete("/api/autopilots/{autopilot_id}/tunes/{run_id}")
def delete_tune(autopilot_id: int, run_id: str):
    svc.delete(autopilot_id, run_id)
    return {"ok": True}
