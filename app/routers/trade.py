"""The phone's Trade mode (mobile/assets/trade.js): Home, Watch, Stock, orders. Phone-shaped answers built
on the paper engine (app/core/paper.py, routers/paper_trading.py) - one request per screen, so the phone
makes one Tailscale round trip, not five.

PAPER ONLY. `mode` other than "paper" is refused here; real orders need routers/live_trading.py wired in,
a Dhan static IP and server-side limits first (docs/trade-app.md)."""
from datetime import datetime

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from app.core import db
from app.core.config import IST
from app.routers import paper_trading
from app.schemas import PaperCloseRequest, PaperLegRequest, PaperOrderRequest

router = APIRouter(tags=["trade"])


class TradeOrder(BaseModel):
    account_id: int
    symbol: str
    side: str  # "buy" | "sell"
    quantity: float
    order_type: str = "market"  # "market" | "limit"
    limit_price: float | None = None
    stop: float | None = None
    target: float | None = None
    mode: str = "paper"


def _account(account_id):
    accounts = db.list_trade_accounts("paper")
    if not accounts:
        raise HTTPException(404, "No paper account yet. Create one in Stoklore → Paper trading.")
    return accounts, next((a for a in accounts if a["id"] == account_id), accounts[0])


def _today(t):
    v = t.get("exited_at") or t.get("traded_at")
    if not v:
        return False
    if isinstance(v, str):
        v = datetime.fromisoformat(v)
    if isinstance(v, datetime):
        v = v.astimezone(IST).date() if v.tzinfo else v.date()
    return v == datetime.now(IST).date()


@router.get("/api/trade/home")
def home(account_id: int | None = None):
    accounts, acct = _account(account_id)
    rows = paper_trading.paper_positions(acct["id"])
    open_ = [p for p in rows if p["status"] == "open"]
    fills = [
        {"id": t["id"], "symbol": t["symbol"], "direction": t["direction"], "quantity": t["quantity"],
         "entry": t["entry_price"], "exit": t["exit_price"],
         "pnl": round((t["exit_price"] - t["entry_price"]) * t["quantity"] * (-1 if t["direction"] == "short" else 1), 2),
         "at": str(t.get("exited_at") or t.get("traded_at"))}
        for t in db.list_manual_trades()
        if t.get("account_id") == acct["id"] and "paper" in (t.get("tags") or []) and t.get("exit_price") is not None and _today(t)
    ]
    realised = round(sum(f["pnl"] for f in fills), 2)
    unrealised = round(sum(p["pnl"] or 0 for p in open_), 2)
    balance = db.account_balance_at(acct["id"], None) or 0
    used = round(sum(p["entry_price"] * p["quantity"] for p in rows), 2)
    return {
        "accounts": [{"id": a["id"], "name": a["name"]} for a in accounts],
        "account": {"id": acct["id"], "name": acct["name"]},
        "balance": round(balance, 2), "used": used, "available": round(balance - used, 2),
        "realised": realised, "unrealised": unrealised, "pnl": round(realised + unrealised, 2),
        "positions": open_, "pending": [p for p in rows if p["status"] == "pending"], "fills": fills,
        "live": False,  # ponytail: paper only until live_trading is wired with limits
    }


@router.get("/api/trade/watch")
def watch(list_name: str | None = None):
    """The lists and their symbols only: the phone fetches every price itself, so the server isn't
    asked for quotes every few seconds."""
    names = db.list_watchlist_names()
    pick = list_name if list_name in names else (names[0] if names else None)
    return {"lists": names, "list": pick, "symbols": [r["symbol"] for r in db.list_watchlist() if r["list_name"] == pick][:40]}


# The chart's look and behaviour, served once per Trade-mode session; the bars themselves come from the
# phone's own request to the price source. Override any key with the `trade_chart_template` setting
# (JSON), e.g. to change the default interval or an indicator's colour, without shipping an APK.
CHART_TEMPLATE = {
    "version": 1,
    "intervals": ["1m", "5m", "15m", "1H", "1D"],
    "interval": "5m",
    "type": "candles",  # candles | line | area
    "colors": {"up": "#089981", "down": "#f23645", "line": "#2962ff", "grid": "rgba(255,255,255,.045)", "text": "#8b8f98",
               "entry": "#2962ff", "stop": "#f23645", "target": "#089981"},
    "indicators": [
        {"id": "vol", "name": "Volume", "about": "bars under the price", "kind": "volume", "on": True, "color": "#5d606b"},
        {"id": "ema20", "name": "EMA 20", "about": "exponential moving average", "kind": "ema", "length": 20, "on": True, "color": "#f7a600"},
        {"id": "ema50", "name": "EMA 50", "about": "exponential moving average", "kind": "ema", "length": 50, "on": False, "color": "#2962ff"},
        {"id": "vwap", "name": "VWAP", "about": "volume-weighted average, each day", "kind": "vwap", "on": False, "color": "#b45cf2"},
    ],
}


@router.get("/api/trade/chart-template")
def chart_template():
    import json

    try:
        return {**CHART_TEMPLATE, **json.loads(db.get_setting_value("trade_chart_template") or "{}")}
    except ValueError:
        return CHART_TEMPLATE


@router.post("/api/trade/order")
def order(req: TradeOrder):
    if req.mode != "paper":
        raise HTTPException(403, "Live trading is off. Paper orders only for now.")
    if req.side not in ("buy", "sell"):
        raise HTTPException(422, "side must be buy or sell")
    legs = lambda price: [PaperLegRequest(id="l1", price=price, qty=req.quantity)] if price else []
    return paper_trading.create_paper_order(PaperOrderRequest(
        account_id=req.account_id, symbol=req.symbol, direction="long" if req.side == "buy" else "short",
        order_type="limit" if req.order_type == "limit" else "market", quantity=req.quantity,
        limit_price=req.limit_price, stop_losses=legs(req.stop), targets=legs(req.target), notes="phone",
    ))


@router.post("/api/trade/positions/{position_id}/close")
def close(position_id: int):
    """Exit an open position at the live price, or cancel a limit order that hasn't filled."""
    p = db.get_paper_position(position_id)
    if not p:
        raise HTTPException(404, "That position is already gone")
    if p["status"] == "pending":
        db.delete_paper_position(position_id)
        return {"cancelled": True}
    return paper_trading.close_paper_position(position_id, PaperCloseRequest())


@router.post("/api/trade/close-all")
def close_all(account_id: int):
    done, failed = 0, []
    for p in db.list_paper_positions(account_id):
        try:
            close(p["id"])
            done += 1
        except HTTPException as e:
            failed.append(f"{p['symbol']}: {e.detail}")
    return {"closed": done, "failed": failed}
