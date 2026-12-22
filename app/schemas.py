"""Every Pydantic request model in one place.

Kept together rather than per-router because several are genuinely shared - TradeAccountRequest
is used by both the journal and paper-trading routers, and splitting them would have one router
importing another's schemas.
"""
from typing import Annotated, Literal

from datetime import date

from pydantic import BaseModel, Field, model_validator

from app.core import price_sources

class ChatRequest(BaseModel):
    sessionId: str
    messages: list[dict]
    model: str | None = None


class AddStockRequest(BaseModel):
    symbol: str


class ScrapeRequest(BaseModel):
    url: str


class ActiveModelRequest(BaseModel):
    model: str


class SentimentRequest(BaseModel):
    url: str


class BulkMaxCollectRequest(BaseModel):
    symbols: list[str]
    source: str = price_sources.DEFAULT_SOURCE
    model: str | None = None


class WatchlistRequest(BaseModel):
    list_name: str


class WatchlistListRequest(BaseModel):
    name: str


class RenameWatchlistRequest(BaseModel):
    new_name: str


class ReorderWatchlistsRequest(BaseModel):
    names: list[str]


class LiteLLMConfigRequest(BaseModel):
    base_url: str
    api_key: str | None = None  # None (omitted) leaves the previously-saved key untouched


class OmniRouteConfigRequest(BaseModel):
    base_url: str = ""  # "" = the default local gateway at http://localhost:20128/v1
    api_key: str | None = None  # None (omitted) leaves the previously-saved key untouched


class AgentRunRequest(BaseModel):
    session_id: str
    message: str
    model: str | None = None
    #: The already-windowed conversation the client has on screen. Passed in rather than read from
    #: chat_messages because the client is the only side that knows what it is actually showing.
    history: list[dict] | None = None


class WorkflowRequest(BaseModel):
    name: str
    description: str | None = None
    #: {"nodes": [...], "edges": [...]} - React Flow's own shape, stored and returned whole.
    graph: dict = {"nodes": [], "edges": []}
    trigger: dict = {"kind": "manual"}
    enabled: bool = False
    #: How many runs' worth of collected rows to keep. Per workflow, because a daily scan and an
    #: hourly one mean very different things by "the last 30".
    retain_runs: int = 30


class DashboardRequest(BaseModel):
    name: str
    description: str | None = None
    #: [{id, type, title, query, options, layout: {x, y, w, h}}] - see app/services/dashboards.py
    panels: list = []
    #: [{name, label, query, field, default}]
    variables: list = []
    #: {from, to, refresh}
    settings: dict = {}


class HomeBoardRequest(BaseModel):
    #: [{id, dashboard_id, panel_id | None, layout: {x, y, w, h}}]
    items: list = []


class DashboardQueryRequest(BaseModel):
    query: dict
    variables: dict = {}
    time_from: str | None = "now-7d"
    time_to: str | None = "now"


class DashboardDrillRequest(DashboardQueryRequest):
    #: What was clicked: {group?, bucket?}
    point: dict = {}


class DashboardValuesRequest(DashboardQueryRequest):
    field: str


class DashboardParamsRequest(BaseModel):
    source: str
    params: dict = {}


class TriggerPreviewRequest(BaseModel):
    trigger: dict


class WorkflowNotifyRequest(BaseModel):
    #: See app/services/workflow_notify.py DEFAULT_NOTIFY for the keys.
    notify: dict


class NotificationReadRequest(BaseModel):
    #: None marks every unread notification of the workflow read.
    ids: list[int] | None = None


class ScreenerConfigRequest(BaseModel):
    #: The `sessionid` cookie from the user's own signed-in screener.in session. Blank keeps the
    #: saved one - the field is write-only in the UI.
    session_cookie: str = ""


class TelegramConfigRequest(BaseModel):
    #: Blank keeps the saved token - the field is write-only in the UI.
    bot_token: str = ""
    chat_id: str = ""


class ScreenWorkflowRequest(BaseModel):
    url: str
    #: IST "HH:MM". Evening by default - screener's numbers move after the close, not during it.
    time: str = "19:00"
    #: Pages of 50 per run. A 344-result screen is 7 pages; an alert about 350 companies isn't one.
    max_pages: int = 2


class CogencisConfigRequest(BaseModel):
    token: str


class WatchRuleRequest(BaseModel):
    name: str
    text: str


class ActiveBrokerRequest(BaseModel):
    broker: str


class DhanConfigRequest(BaseModel):
    client_id: str
    access_token: str


class KiteConfigRequest(BaseModel):
    api_key: str
    api_secret: str


class BacktestRunRequest(BaseModel):
    symbol: str
    short: int = 20
    long: int = 50
    from_date: str | None = None
    to_date: str | None = None


class BacktestSaveRequest(BacktestRunRequest):
    lessons: str | None = None


class BacktestLessonsRequest(BaseModel):
    lessons: str


class AutoBacktestScriptRequest(BaseModel):
    name: str
    script: str


class ManualTradeRequest(BaseModel):
    symbol: str
    direction: str  # "long" | "short"
    quantity: float
    entry_price: float
    exit_price: float | None = None
    stop_loss: float | None = None
    target: float | None = None
    is_open: bool = False
    result: str | None = None  # "profit" | "loss" | "neutral"
    emotion: str | None = None
    tags: list[str] = []
    notes: str | None = None
    traded_at: str | None = None  # ISO datetime; omitted -> now()
    image_filename: str | None = None  # already-uploaded file (e.g. from the Bulk Trades import)
    setup: str | None = None  # freeform strategy/setup label, e.g. "Breakout" - see manual-backtesting plan
    ideal_risk_amount: float | None = None  # planned risk in rupees, for Expected-R / risk-deviation
    account_id: int | None = None  # which trade_accounts row this belongs to; None = unassigned
    # When the position was actually opened and closed. Both optional; `entried_at` defaults to
    # traded_at (for a hand-logged trade they are the same moment), and without `exited_at` MAE/MFE
    # can't be bounded, so those two metrics are left out of the snapshot rather than guessed at.
    entried_at: str | None = None
    exited_at: str | None = None
    # The review (see the manual_trades column comments). On a PUT these are applied only when
    # actually sent - omitting them leaves the stored review alone - so a caller that predates them
    # (bulk edit, the paper engine) can't wipe one. Send null/[] explicitly to clear.
    mistakes: list[str] | None = None
    execution_checks: dict[str, bool] | None = None
    execution_score: int | None = Field(default=None, ge=1, le=10)
    pre_trade_checks: dict[str, bool] | None = None


class TradeReviewRequest(BaseModel):
    account_id: int | None = None
    period_start: date
    period_end: date
    keep: str | None = None
    stop: str | None = None
    improve: str | None = None
    test: str | None = None
    change: str | None = None  # the ONE rule change this review commits to
    change_from: date | None = None  # when it takes effect - the before/after split


class TradeAccountRequest(BaseModel):
    name: str
    strategy: str | None = None  # exactly one strategy per account, by design
    strategy_explanation: str | None = None
    opening_balance: float = 0
    max_position_size: float | None = None
    max_position_size_type: Literal["currency", "percentage"] = "currency"
    max_position_count: int | None = None
    # Trading costs, charged per side of a round trip - see db.py's trade_accounts comment and
    # frontend/src/lib/tradeCosts.js. All default to zero, so an account created before these
    # existed (or by a caller that doesn't know about them) simply has no costs.
    slippage_value: float = 0
    slippage_type: Literal["per_share", "bps"] = "per_share"
    brokerage_flat: float = 0
    brokerage_pct: float = 0
    other_charges_pct: float = 0
    # Volume-spike scan for trades filed under this account - see trade_context.volume_spike. A bar
    # trading at least `multiple` times its own 20-bar average volume, anywhere in the
    # `lookback` bars before entry, counts as a spike.
    vol_spike_multiple: float = 2
    vol_spike_lookback: int = 10
    # Losing trades in a row before Bar Replay interrupts with a reminder. None = off.
    loss_streak_alert: int | None = None

    def settings(self):
        """Cost + volume-spike fields as one dict - everything on the account that is a stored
        setting rather than an identity field."""
        return {
            "slippage_value": self.slippage_value,
            "slippage_type": self.slippage_type,
            "brokerage_flat": self.brokerage_flat,
            "brokerage_pct": self.brokerage_pct,
            "other_charges_pct": self.other_charges_pct,
            "vol_spike_multiple": self.vol_spike_multiple,
            "vol_spike_lookback": self.vol_spike_lookback,
            "loss_streak_alert": self.loss_streak_alert,
        }


class SetupRequest(BaseModel):
    """Creating the account, and changing it. `username` is a display label, not a credential. The
    `current_*` fields are only read by /api/auth/change, which re-proves the existing password and
    PIN before replacing them."""
    username: str
    password: str
    pin: str
    current_password: str | None = None
    current_pin: str | None = None
    current_code: str | None = None


class LoginRequest(BaseModel):
    """The full login - and the re-proof before handing out a new recovery code. `code` is the
    authenticator app's 6 digits, required once it is turned on."""
    password: str
    pin: str
    code: str | None = None


class UnlockRequest(BaseModel):
    """The PIN alone, on a browser that already holds a valid device token."""
    pin: str


class RecoverRequest(BaseModel):
    code: str
    password: str
    pin: str


class ClassifierConfigRequest(BaseModel):
    enabled: bool


class ReviewSuggestRequest(BaseModel):
    notes: str
    mistakes: list[str] = []  # the vocabulary to pick from - the form's own list
    emotions: list[str] = []


class ManualBacktestSettingsRequest(BaseModel):
    setups: list[str] = []
    mistakes: list[str] | None = None  # None = keep the stored list
    risk_deviation_tolerance_pct: float = 10
    opening_balance: float = 0


class TradingGoalRequest(BaseModel):
    id: str
    metric: str  # key into the frontend's GOAL_METRICS - unknown keys simply render as unscored
    operator: Literal["gt", "lt"]  # "gt" = a target to reach, "lt" = a limit to stay under
    target: float
    period: Literal["daily", "weekly", "monthly"]
    mode: Literal["continuous", "binary"] = "continuous"
    label: str | None = None


class BalanceAdjustmentRequest(BaseModel):
    amount: float
    type: str  # "add" (deposit) | "subtract" (withdrawal)
    reason: str | None = None
    notes: str | None = None
    adjusted_at: str | None = None  # ISO datetime; omitted -> now()
    account_id: int | None = None  # which account's wallet this moves


class ActivityPingRequest(BaseModel):
    kind: str  # "analyze" | "review"


class ActivityDay(BaseModel):
    date: str  # "YYYY-MM-DD", the CLIENT's local calendar day - see routers/activity.py
    seconds: int


class ActivityTimeRequest(BaseModel):
    days: list[ActivityDay] = []


class ActivitySettingsRequest(BaseModel):
    qualifiers: dict[str, bool]
    daily_goal_minutes: int


class PaperLegRequest(BaseModel):
    id: str
    price: float
    qty: float


class PaperOrderRequest(BaseModel):
    account_id: int
    symbol: str
    direction: str  # "long" | "short"
    order_type: Literal["market", "limit"] = "market"
    quantity: float
    limit_price: float | None = None  # required for a limit order; ignored for a market one
    # Laddered exits: each leg covers part of the quantity, so "50% at target 1, the rest at
    # target 2" is two legs. Same shape Bar Replay uses.
    stop_losses: list[PaperLegRequest] = []
    targets: list[PaperLegRequest] = []
    notes: str | None = None


class PaperModifyRequest(BaseModel):
    stop_losses: list[PaperLegRequest] = []
    targets: list[PaperLegRequest] = []


class PaperMoveRequest(BaseModel):
    """Move an open paper position or a closed paper trade to another paper account."""
    account_id: int


class PaperCloseRequest(BaseModel):
    quantity: float | None = None  # partial close; omitted = the whole remaining position


class LiveOrderRequest(BaseModel):
    """One real order. `stop_price`/`target_price` turn it into a Dhan Super Order, which is the
    shape worth wanting: the exits then live at the broker instead of in this app's poller."""
    symbol: str
    direction: str  # "long" | "short"
    quantity: int
    limit_price: float | None = None  # omitted = market order
    stop_price: float | None = None
    target_price: float | None = None
    trailing_jump: float | None = None
    product: Literal["INTRADAY", "CNC", "MARGIN", "MTF"] | None = None
    # Omitted = MARKET, or LIMIT when limit_price is set (what older clients send). STOP_LOSS is a
    # stop-limit (trigger + limit_price), STOP_LOSS_MARKET a stop-market (trigger only).
    order_type: Literal["MARKET", "LIMIT", "STOP_LOSS", "STOP_LOSS_MARKET"] | None = None
    trigger_price: float | None = None
    validity: Literal["DAY", "IOC"] = "DAY"
    disclosed_quantity: int | None = None
    # After-market order: queued now, sent to the exchange at `amo_time`.
    amo: bool = False
    amo_time: Literal["PRE_OPEN", "OPEN", "OPEN_30", "OPEN_60"] | None = None
    # What the UI showed the user when they pressed the button. Sizing guardrails are checked
    # against this for a market order, so the cap means something before the fill price exists.
    reference_price: float | None = None


class LiveModifyRequest(BaseModel):
    leg: Literal["ENTRY_LEG", "TARGET_LEG", "STOP_LOSS_LEG"]
    price: float | None = None
    quantity: int | None = None
    target_price: float | None = None
    stop_price: float | None = None
    trailing_jump: float | None = None


class LiveSettingsRequest(BaseModel):
    enabled: bool | None = None
    max_order_value: float | None = None
    max_orders_per_day: int | None = None
    daily_loss_limit: float | None = None
    max_position_pct: float | None = None
    product: Literal["INTRADAY", "CNC", "MARGIN", "MTF"] | None = None
    account_id: int | None = None
    api_base_url: str | None = None  # set to Dhan's sandbox while testing; blank = live


#: Kept in step with alerts.CONDITIONS - the module is the authority on what each one means, this
#: is only the door. 'above'/'below' are the two the app shipped with; they map onto
#: greater/less on the way in so old clients and old rows keep working.
AlertCondition = Literal[
    "crossing", "crossing_up", "crossing_down", "greater", "less",
    "entering_channel", "exiting_channel", "inside_channel", "outside_channel",
    "moving_up", "moving_down", "moving_up_pct", "moving_down_pct",
    "above", "below",
]


class AlertRequest(BaseModel):
    symbol: str
    condition: AlertCondition
    #: The level, or the first bound of a channel, or the size of the move for the moving_* ones.
    price: float
    #: The channel's other bound. Required by the four channel conditions, ignored by the rest.
    price2: float | None = None
    note: str | None = None
    trigger_mode: Literal["once", "once_per_day", "every_time"] = "once"
    #: ISO datetime. Omitted means it watches until it fires or is deleted.
    expires_at: str | None = None
    #: Legacy: the old spelling of trigger_mode == 'every_time'.
    recurring: bool = False


class AlertUpdateRequest(BaseModel):
    """Every field optional - this is also how an alert is paused (`active: false`) and resumed."""
    symbol: str | None = None
    condition: AlertCondition | None = None
    price: float | None = None
    price2: float | None = None
    note: str | None = None
    trigger_mode: Literal["once", "once_per_day", "every_time"] | None = None
    expires_at: str | None = None
    active: bool | None = None


class BarRange(BaseModel):
    """Which stretch of history a run uses: everything, the last `years`, or `start`..`end`
    (inclusive, either end may be open). Each stock uses what it has inside it - see
    minute_data.range_bounds."""
    mode: Literal["all", "years", "dates"] = "all"
    years: float | None = Field(None, gt=0, le=30)
    start: date | None = None
    end: date | None = None

    @model_validator(mode="after")
    def _complete(self):
        if self.mode == "years" and not self.years:
            raise ValueError("say how many years")
        if self.mode == "dates" and not (self.start or self.end):
            raise ValueError("give a start date, an end date, or both")
        if self.mode == "dates" and self.start and self.end and self.start > self.end:
            raise ValueError("the range starts after it ends")
        return self


class Sizing(BaseModel):
    """Backtest position sizing - the engine's sizing/capital params (hft src/core.hpp `Sizing`).
    fixed: `qty` shares every trade. scale: `qty` grows and shrinks with capital + P&L so far.
    all_in: each entry buys as much as capital + P&L so far pays for. The last two compound."""
    mode: Literal["fixed", "scale", "all_in"] = "fixed"
    capital: float = Field(100000, gt=0, le=1e12)


class EngineBacktestRequest(BaseModel):
    strategy: str
    symbols: list[str]
    interval: str = "5m"
    # every value list is one axis of the sweep; the run count is the product of their lengths
    params: dict[str, list[float]] = {}
    cost_bps: float = Field(3, ge=0, le=100)
    # set: Dhan's real charges plus this much slippage a side, in place of cost_bps (core/trade_costs.py)
    slippage_bps: float | None = Field(None, ge=0, le=100)
    sizing: Sizing = Sizing()
    label: str | None = None
    range: BarRange = BarRange()
    # the engine's --trade-from (IST-shifted epoch seconds): earlier bars only warm the indicators.
    # Autopilot's shadow backtest uses it to trade one day on bars that start a week earlier.
    trade_from: int | None = None


class EngineSweepRequest(BaseModel):
    strategy: str
    symbols: list[str]
    interval: str = "5m"
    # "oat" = one param at a time around the base values; "grid" = every combination
    mode: Literal["oat", "grid"] = "oat"
    # as typed: "9" | "5,9,13" | "5:20:5"; a param with several values is swept, one value is fixed
    params: dict[str, str] = {}
    # oat only: base value for a swept param (default: the strategy's default)
    base: dict[str, float] = {}
    cost_bps: float = Field(3, ge=0, le=100)
    # set: Dhan's real charges plus this much slippage a side, in place of cost_bps (core/trade_costs.py)
    slippage_bps: float | None = Field(None, ge=0, le=100)
    sizing: Sizing = Sizing()
    label: str | None = None
    range: BarRange = BarRange()


class EngineAutotuneRequest(BaseModel):
    """Walk-forward tuning of one strategy, on each stock separately (app/core/autotune.py)."""
    strategy: str
    symbols: list[str] = Field(min_length=1, max_length=30)
    interval: str = "5m"
    # as typed, like a sweep: several values ("5:20:1", "5,9,13") are tuned, one value is fixed
    params: dict[str, str] = {}
    train: int = Field(60, ge=5, le=500)  # sessions each pick is tuned on
    test: int = Field(5, ge=1, le=60)  # sessions each pick then trades, unseen, before re-tuning
    range: BarRange = BarRange(mode="years", years=1)  # the stretch of each stock's history to walk
    min_trades: int = Field(30, ge=1, le=10000)  # a cell with fewer train trades is never picked
    margin: float = Field(0.15, ge=0, le=5)  # how much better a new pick must score to replace the current one
    cost_bps: float = Field(3, ge=0, le=100)
    # set: Dhan's real charges plus this much slippage a side, in place of cost_bps (core/trade_costs.py)
    slippage_bps: float | None = Field(None, ge=0, le=100)
    sizing: Sizing = Sizing()


class EngineCoverageRequest(BaseModel):
    """Which trading days a run would really have bars for, asked before running it."""
    symbols: list[str] = Field(min_length=1, max_length=200)
    range: BarRange = BarRange()
    days: int | None = Field(None, ge=1, le=1000)  # the newest N trading days, instead of a range


class PlaygroundScript(BaseModel):
    """A playground script as saved: its .py files, requirements.txt and {{NAME}} values."""
    files: dict[str, str]
    requirements: str = ""
    vars: dict[str, str] = {}


class PlaygroundBundleSetup(BaseModel):
    source: Literal["autopilot", "watchlist", "scan", "symbols"]
    autopilot_id: int | None = None
    watchlists: list[str] = []
    scan_id: int | None = None
    marks: list[Literal["A", "B", "C"]] = []
    symbols: list[str] = Field(default=[], max_length=200)
    at: str = "08:50"


class PlaygroundCopyRequest(BaseModel):
    name: str = Field(min_length=1, max_length=60)


class PlaygroundRunRequest(BaseModel):
    """Runs the script as saved, on the newest `days` trading days of these stocks."""
    script: str
    symbols: list[str] = Field(min_length=1, max_length=50)
    days: int = Field(20, ge=1, le=120)
    slippage_bps: float = Field(2.0, ge=0, le=100)
    params: dict[str, float] = Field({}, max_length=30)  # set in the script's PARAMS for this run only
    label: str | None = Field(None, max_length=60)
    batch: str | None = Field(None, pattern=r"^[\w-]{1,40}$")  # the import this run came in
    collection: str | None = Field(None, max_length=60)  # that import's name


class EngineRunNotesRequest(BaseModel):
    """A note and tags kept inside a run's own file (runs are files, not rows)."""
    note: str | None = Field(None, max_length=5000)
    tags: list[str] = Field([], max_length=20)


class EngineJobRequest(BaseModel):
    """A run for the background queue: `request` is exactly what the run-now endpoint of `kind`
    takes, checked against that shape before it's queued."""
    kind: Literal["backtest", "sweep", "autotune"]
    request: dict
    label: str | None = Field(None, max_length=200)
    priority: int = Field(0, ge=-100, le=100)


class EngineJobPriority(BaseModel):
    priority: int = Field(ge=-100, le=100)


class EngineJobConfig(BaseModel):
    workers: int = Field(ge=1, le=8)  # jobs at once; each auto-tune job still walks 4 stocks at a time


class ScanRequest(BaseModel):
    """A chart scan: the stocks to flip through, in order."""
    name: str = Field(min_length=1, max_length=120)
    source: str = Field(max_length=200)
    symbols: list[str] = Field(min_length=1, max_length=2000)


class ScanUpdateRequest(BaseModel):
    position: int | None = Field(None, ge=0)
    finished: bool | None = None


class ScanMarkRequest(BaseModel):
    """priority null + no note clears the mark."""
    priority: Literal["A", "B", "C"] | None = None
    note: str | None = Field(None, max_length=500)
    price: float | None = None


class ScanToWatchlistRequest(BaseModel):
    priorities: list[Literal["A", "B", "C"]] = Field(min_length=1)
    list_name: str = Field(min_length=1, max_length=80)


class EngineSettingsRequest(BaseModel):
    name: str = ""
    engine_dir: str = ""
    vps: str = ""
    vps_reports: str = ""


FinKind = Literal["bank", "fd", "mf", "stock", "epf", "ppf", "nps", "gold", "property", "cash",
                  "other", "loan", "credit_card"]
FinAssetClass = Literal["equity", "debt", "gold", "cash", "real_estate", "other"]


class FinItemRequest(BaseModel):
    name: str = Field(min_length=1)
    kind: FinKind
    asset_class: FinAssetClass = "other"
    is_liquid: bool = False
    interest_pct: float | None = Field(default=None, ge=0, le=100)
    archived: bool = False


class FinSnapshotRow(BaseModel):
    item_id: int
    as_of: date
    value: float = Field(ge=0)


class FinCashflowRow(BaseModel):
    month: date
    income: float = Field(default=0, ge=0)
    expenses: float = Field(default=0, ge=0)


class FinMonthlyUpdateRequest(BaseModel):
    """The one-screen monthly update: every item's balance, plus that month's income/expenses."""
    snapshots: list[FinSnapshotRow]
    cashflow: FinCashflowRow | None = None


class FinGoalFunding(BaseModel):
    item_id: int
    pct: float = Field(gt=0, le=100)


class FinGoalRequest(BaseModel):
    name: str = Field(min_length=1)
    category: Literal["emergency", "savings", "purchase", "lifestyle", "retirement", "other"]
    target_amount: float = Field(gt=0)
    target_date: date
    priority: int = Field(default=3, ge=1, le=5)
    expected_return_pct: float = Field(default=7, ge=-50, le=50)
    monthly_contribution: float = Field(default=0, ge=0)
    funding: list[FinGoalFunding] = []
    notes: str | None = None


class FinSettingsRequest(BaseModel):
    emergency_months: float = Field(default=6, ge=0, le=60)
    target_equity_pct: float = Field(default=60, ge=0, le=100)
    target_debt_pct: float = Field(default=30, ge=0, le=100)
    target_gold_pct: float = Field(default=10, ge=0, le=100)


class SimulatorTune(BaseModel):
    """Multipliers on the simulator's usual market (simulator/feeds/simulated.py); 1 = as usual."""
    move: float = Field(default=1, ge=0.25, le=4)
    trend: float = Field(default=1, ge=0, le=4)
    volume: float = Field(default=1, ge=0.1, le=5)
    gap: float = Field(default=1, ge=0, le=5)
    together: float = Field(default=1, ge=0, le=3)
    length: float = Field(default=1, ge=0.25, le=4)
    up: float = Field(default=0.5, ge=0, le=1)
    chances: dict[str, Annotated[float, Field(ge=0, le=100)]] | None = None


class SimulatorStartRequest(BaseModel):
    strategies: list[str] = Field(min_length=1, max_length=4)
    source: Literal["sim", "past"] = "sim"
    days: int = Field(default=1, ge=1, le=60)
    seed: int = Field(default=1, ge=0, le=2**31)
    mood: str | None = None
    tune: SimulatorTune = SimulatorTune()
    start: date | None = None
    end: date | None = None
    capital: float = Field(default=100_000, ge=1_000, le=100_000_000)
    trouble: Literal["none", "some", "lots"] = "none"
    speed: float = Field(default=60, ge=0, le=10_000)


class SimulatorControlRequest(BaseModel):
    speed: float | None = Field(default=None, ge=0, le=10_000)
    paused: bool | None = None
    stop: bool = False


class AlgoStartRequest(BaseModel):
    """One strategy on live prices with pretend money. There is no field for real money on purpose."""
    symbols: list[str] = Field(min_length=1, max_length=50)
    interval: Literal["1m", "5m", "15m", "1H"] = "5m"
    params: dict[Annotated[str, Field(pattern=r"^[a-z_][a-z0-9_]*$")], Annotated[float, Field(allow_inf_nan=False)]] = {}
    max_loss: float = Field(default=2000, gt=0, le=1_000_000)
    max_qty: int = Field(default=100, ge=1, le=100_000)
    max_orders: int = Field(default=40, ge=1, le=1000)


class AlgoPauseRequest(BaseModel):
    paused: bool


class AlgoAutoRequest(BaseModel):
    on: bool


class AlgoLevelsRequest(BaseModel):
    symbol: str = Field(min_length=1, max_length=30)
    stop: float | None = None
    target: float | None = None
