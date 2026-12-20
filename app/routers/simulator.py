"""The Simulator page (/simulator): strategies run against a pretend Dhan on made-up or past prices
(simulator/README.md). One run at a time; no order here can reach a broker."""
from fastapi import APIRouter, HTTPException

from app.schemas import SimulatorControlRequest, SimulatorStartRequest
from app.services import simulator as sim

router = APIRouter(tags=["simulator"])


@router.get("/api/simulator/setup")
def simulator_setup():
    return sim.setup()


@router.get("/api/simulator/state")
def simulator_state():
    """The run going on, or the last one. Null before the first."""
    return sim.state()


@router.post("/api/simulator/start")
def simulator_start(req: SimulatorStartRequest):
    try:
        sim.start(req.model_dump())
    except BlockingIOError as e:
        raise HTTPException(409, str(e)) from e
    except ValueError as e:
        raise HTTPException(422, str(e)) from e
    return sim.state()


@router.post("/api/simulator/control")
def simulator_control(req: SimulatorControlRequest):
    try:
        sim.control(req.speed, req.paused, req.stop)
    except ValueError as e:
        raise HTTPException(409, str(e)) from e
    return {"ok": True}


@router.get("/api/simulator/runs")
def simulator_runs():
    return sim.runs()


@router.get("/api/simulator/runs/{run_id}")
def simulator_run(run_id: str):
    try:
        return sim.run(run_id)
    except FileNotFoundError as e:
        raise HTTPException(404, str(e)) from e
