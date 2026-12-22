"""The Algos page (/algos): start, pause and stop the engine's strategies on this machine, from a phone
or here. Pretend money only - see app/services/algos.py."""
from fastapi import APIRouter, HTTPException

from app.schemas import AlgoAutoRequest, AlgoLevelsRequest, AlgoPauseRequest, AlgoStartRequest
from app.services import algos, health

router = APIRouter(tags=["algos"])


def _do(fn, *args):
    try:
        fn(*args)
    except BlockingIOError as e:
        raise HTTPException(409, str(e)) from e
    except ValueError as e:
        raise HTTPException(422, str(e)) from e
    return algos.state()


@router.get("/api/algos")
def algos_state():
    return algos.state()


@router.get("/api/algos/health")
def algos_health():
    return health.report()


@router.get("/api/algos/bars")
def algos_bars(symbol: str, interval: str = "5m"):
    """A position's chart: today's candles."""
    if interval not in algos.SECONDS:
        raise HTTPException(422, "interval is one of 1m, 5m, 15m, 1H")
    return {"bars": algos.bars(symbol.upper(), interval)}


@router.get("/api/algos/history")
def algos_history(days: int = 7):
    """Finished trades of past days (Trades › Yesterday / Week)."""
    return {"trades": algos.history(max(1, min(days, 31)))}


@router.post("/api/algos/pause")
def algos_pause_all(req: AlgoPauseRequest):
    algos.note("you", "paused every algo" if req.paused else "allowed new trades on every algo")
    return _do(algos.every, algos.pause, req.paused)


@router.post("/api/algos/stop")
def algos_stop_all():
    algos.note("you", "stopped every algo for today")
    return _do(algos.every, algos.stop)


@router.post("/api/algos/sleep")
def algos_sleep():
    """Puts the laptop to sleep (the phone screen)."""
    return _do(algos.sleep)


@router.post("/api/algos/{strategy}/start")
def algos_start(strategy: str, req: AlgoStartRequest):
    out = _do(algos.start, strategy, req.model_dump())
    algos.note("you", f"started {strategy}")
    return out


@router.post("/api/algos/{strategy}/settings")
def algos_save(strategy: str, req: AlgoStartRequest):
    """Settings for its next start, without starting it."""
    out = _do(algos.save, _known(strategy), req.model_dump())
    algos.note("you", f"changed {strategy}'s settings")
    return out


@router.post("/api/algos/{strategy}/pause")
def algos_pause(strategy: str, req: AlgoPauseRequest):
    out = _do(algos.pause, _known(strategy), req.paused)
    algos.note("you", f"{'paused' if req.paused else 'allowed new trades on'} {strategy}")
    return out


@router.post("/api/algos/{strategy}/levels")
def algos_levels(strategy: str, req: AlgoLevelsRequest):
    """Stop and target for one open position, from its chart on the phone."""
    return _do(algos.set_levels, _known(strategy), req.symbol.upper(), req.stop, req.target)


@router.post("/api/algos/{strategy}/auto")
def algos_auto(strategy: str, req: AlgoAutoRequest):
    """Start it every trading day at 09:05 with its last settings (or not)."""
    out = _do(algos.set_auto, _known(strategy), req.on)
    algos.note("you", f"turned auto start {'on' if req.on else 'off'} for {strategy}")
    return out


@router.post("/api/algos/{strategy}/stop")
def algos_stop(strategy: str):
    out = _do(algos.stop, _known(strategy))
    algos.note("you", f"stopped {strategy} for today")
    return out


def _known(strategy):
    """The name becomes a folder, so only ones the engine itself lists."""
    if strategy not in {a["strategy"] for a in algos.state(0)["algos"]}:
        raise HTTPException(404, f"No strategy '{strategy}'")
    return strategy
