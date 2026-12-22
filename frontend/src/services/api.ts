// The single door to the backend. Every fetch in this app goes through one of these wrappers, so
// a URL, a query-param name or a request body is spelled once and checked here.
//
// **Request bodies and query params are the backend's own types**, generated from its OpenAPI
// schema into ./api.types.ts by `npm run types:api` (the backend must be running). Regenerate it
// whenever a Pydantic model changes; never edit it - it is build output. Run through npx rather
// than as a devDependency: openapi-typescript 7 peer-depends on TypeScript 5, and this repo is on
// 7, so installing it would need --legacy-peer-deps for a tool that runs three times a year.
//
// **Responses are typed here by hand, or not at all.** FastAPI publishes a schema for what it
// ACCEPTS but not for what it returns: none of the 132 endpoints declares a response model, so
// the generated file says `unknown` for every response body. So the shapes the typed code
// actually relies on are written out below, and everything else is honestly `unknown` - which
// turns a silently-wrong field access into a compile error the day someone converts that page,
// rather than an `undefined` at runtime. Adding return annotations to the routers in app/ would
// let these be generated too; until then, this file is the record.
import type { components } from './api.types.ts'
import type { NewsTags } from '@/lib/newsTags'
import type { Goal } from '@/lib/tradeGoals'
import type { FinCashflow, FinGoal, FinItem, FinSettings, FinSnapshot } from '@/lib/goalMath'
import type { DailyBar, StockMasterRow, Trade, TradeAccount } from '@/lib/types'

/** The request bodies FastAPI validates, from its own schema. */
type Schemas = components['schemas']
export type ManualTradeRequest = Schemas['ManualTradeRequest']
export type TradeAccountRequest = Schemas['TradeAccountRequest']
export type PaperOrderRequest = Schemas['PaperOrderRequest']
export type PaperModifyRequest = Schemas['PaperModifyRequest']
export type LiveOrderRequest = Schemas['LiveOrderRequest']
export type LiveModifyRequest = Schemas['LiveModifyRequest']
export type LiveSettingsRequest = Schemas['LiveSettingsRequest']
export type AlertRequest = Schemas['AlertRequest']
export type WatchRuleRequest = Schemas['WatchRuleRequest']
export type AutoBacktestScriptRequest = Schemas['AutoBacktestScriptRequest']
export type BacktestRunRequest = Schemas['BacktestRunRequest']
export type BacktestSaveRequest = Schemas['BacktestSaveRequest']
export type BalanceAdjustmentRequest = Schemas['BalanceAdjustmentRequest']
export type TradingGoalRequest = Schemas['TradingGoalRequest']
export type ManualBacktestSettingsRequest = Schemas['ManualBacktestSettingsRequest']
export type TradeReviewRequest = Schemas['TradeReviewRequest']
export type ActivitySettingsRequest = Schemas['ActivitySettingsRequest']
export type ActivityDay = Schemas['ActivityDay']
export type BulkMaxCollectRequest = Schemas['BulkMaxCollectRequest']
export type EngineBacktestRequest = Schemas['EngineBacktestRequest']
export type EngineSweepRequest = Schemas['EngineSweepRequest']
export type EngineAutotuneRequest = Schemas['EngineAutotuneRequest']
export type EngineSizing = Schemas['Sizing']
/** A run's history choice as sent: everything, the last `years`, or `start`..`end` (inclusive). */
export type BarRange = Schemas['BarRange']
/** The history a run was given, resolved to dates (null = open-ended), as its report keeps it. */
export type EngineHistory = {
  mode: 'all' | 'years' | 'dates'
  years: number | null
  start: string | null
  end: string | null
}
/** What one stock actually had inside that range - its own listing and data decide, not the range:
 *  sessions the official daily record has that its bars lack, splits/bonuses back-adjusted (price
 *  ratio), and big overnight jumps that match no known ratio, left as they are to be checked. */
export type StockCoverage = {
  from: string
  to: string
  sessions: number
  missing?: { sessions: number; from: string; to: string }
  adjusted?: { date: string; ratio: number }[]
  jumps?: { date: string; move: number }[]
}
export type EngineCoverage = Record<string, StockCoverage>
/** Stocks a run left out, and why (nothing in the range, or no data at all). */
export type EngineSkipped = { symbol: string; reason: string }[]
export type EngineSettingsRequest = Schemas['EngineSettingsRequest']

// --- Response shapes this app actually reads ---------------------------------------------------
// Only the ones typed code depends on. Everything else stays `unknown` on purpose (see above).

/** A candle series as the chart endpoints return it. */
/** A bar from the chart endpoints. Unlike a stored daily bar it always carries a unix `time`
 *  (pre-shifted to IST by scraper.py so the UTC-only axis reads as market-local) and no `date`. */
export type ChartBar = {
  time: number
  open: number
  high: number
  low: number
  close: number
  volume: number
}

/** `bars` includes warmup bars before `visibleFrom` so indicators can be computed across the
 *  whole visible range - the price series itself is the bars at or after it. */
export type ChartResponse = {
  bars: ChartBar[]
  interval: string
  visibleFrom: number | null
  source?: string
}

/** One open paper position, marked to the last known price by the endpoint. */
export type PaperPosition = {
  id: number
  account_id: number
  symbol: string
  direction: 'long' | 'short'
  order_type: 'market' | 'limit'
  status: 'pending' | 'open'
  quantity: number
  entry_price: number
  stop_losses: { id: string; price: number; qty: number }[]
  targets: { id: string; price: number; qty: number }[]
  notes: string | null
  /** When it filled (ISO, IST); null while a limit order is still resting. */
  opened_at: string | null
  created_at: string
  /** Filled in by the positions endpoint from the quote cache, so it can be absent. */
  sector?: string | null
  current_price: number | null
  price_as_of: string | null
  price_stale: boolean
  pnl: number | null
  pnl_pct: number | null
  value: number | null
}

/** Dhan's order book, mirrored (app/core/live.py). Statuses are Dhan's own vocabulary. */
export type LiveOrder = {
  order_id: string
  parent_order_id: string | null
  correlation_id: string | null
  status: 'TRANSIT' | 'PENDING' | 'PART_TRADED' | 'TRADED' | 'REJECTED' | 'CANCELLED' | 'EXPIRED'
  symbol: string | null
  security_id: string
  side: 'BUY' | 'SELL' | null
  product: string | null
  order_type: string | null
  leg: 'ENTRY_LEG' | 'TARGET_LEG' | 'STOP_LOSS_LEG' | null
  quantity: number | null
  filled_qty: number | null
  avg_price: number | null
  price: number | null
  trigger_price: number | null
  error: string | null
  /** Dhan's own time for the order ("YYYY-MM-DD HH:MM:SS", IST): its updateTime, else createTime. */
  time: string | null
}

/** Dhan's position book, mirrored, plus the app's own delayed mark. */
export type LivePosition = {
  security_id: string
  symbol: string | null
  product: string | null
  position_type: string | null
  net_qty: number
  buy_qty: number
  sell_qty: number
  buy_avg: number | null
  sell_avg: number | null
  realised: number | null
  unrealised: number | null
  current_price?: number | null
  mark_pnl?: number
}

export type LiveStatus = {
  configured: boolean
  sandbox: boolean
  base_url: string
  /** Deployable cash from Dhan's fund limit; null when unconfigured or never fetched. */
  balance: number | null
  settings: {
    enabled: boolean
    max_order_value: number
    max_orders_per_day: number
    daily_loss_limit: number
    /** Share of the wallet one position may take before the ticket warns. Advisory. */
    max_position_pct: number
    product: string
    account_id: number | null
  }
  runtime: {
    halted: boolean
    halt_reason: string | null
    orders_today: number
    realised_today: number
  }
  poller: { running: boolean; last_poll: string | null; last_error: string | null }
  unconfirmed: { correlation_id: string; symbol: string | null; error: string | null }[]
}

/** A background collector's state, as the max-history and bulk-collect endpoints report it. */
export type CollectStatus = {
  running: boolean
  error: string | null
  done?: number
  total?: number
  symbol?: string | null
}

/** What a create endpoint answers with - the row's new id, and nothing else. */
export type Created = { id: number }

/** The master search: matching rows, plus the per-board totals so a caller can show the split. */
/** How many rows the master holds, split two ways. The exchange split has three buckets on
 *  purpose: a dual-listed company is ONE row, so nse_only + both + bse_only == total. */
export type StockMasterCounts = {
  total: number
  main: number
  sme: number
  nse: number
  nse_only: number
  bse: number
  bse_only: number
  both: number
}

export type StockMasterSearch = StockMasterCounts & { stocks: StockMasterRow[] }

/** Which price_sources plugin can fetch history, and which one is picked by default. */
export type PriceSources = { sources: string[]; default: string }

/** Every condition an alert can watch for. The four channel ones read `price2` as their second
 *  bound; the four moving_* ones read `price` as the SIZE of a move from `reference_price`, not as
 *  a level. 'above'/'below' are the two the app shipped with, still armed on older rows. */
export type AlertCondition =
  | 'crossing'
  | 'crossing_up'
  | 'crossing_down'
  | 'greater'
  | 'less'
  | 'entering_channel'
  | 'exiting_channel'
  | 'inside_channel'
  | 'outside_channel'
  | 'moving_up'
  | 'moving_down'
  | 'moving_up_pct'
  | 'moving_down_pct'
  | 'above'
  | 'below'

/** How often an armed alert may fire. 'once_per_day' is this app's honest reading of a charting
 *  package's "once per bar", the bar here being a trading day. */
export type AlertTrigger = 'once' | 'once_per_day' | 'every_time'

/** A price condition the user armed, or something the broker did - one feed, two kinds. */
export type Alert = {
  id: number
  kind: 'price' | 'order' | 'workflow' | 'scan'
  symbol: string | null
  condition: AlertCondition | null
  /** The level, the first channel bound, or the size of the move. */
  price: number | null
  /** The channel's other bound; null for every non-channel condition. */
  price2: number | null
  note: string | null
  recurring: boolean
  trigger_mode: AlertTrigger | null
  active: boolean
  expires_at: string | null
  /** What moving_* measures from: the price when armed, re-captured on each firing. */
  reference_price: number | null
  /** The previous observation, which is what lets a crossing be told from a level. */
  last_price: number | null
  last_checked_at: string | null
  fire_count: number
  triggered_at: string | null
  triggered_price: number | null
  message: string | null
  meta: Record<string, unknown>
  acknowledged_at: string | null
  created_at: string
}

/** The condition vocabulary, served by the backend so the picker can't drift from the engine. */
export type AlertConditionMeta = {
  value: AlertCondition
  label: string
  /** Needs a second bound. */
  channel: boolean
  /** Its value is a move, not a level. */
  move: boolean
  percent: boolean
  /** Compares against the previous observation, so a fast round trip between polls is invisible. */
  stateful: boolean
}

/** Query params, minus the ones that weren't set. URLSearchParams wants strings, and an
 *  undefined left in becomes the literal "undefined" in the URL - which the backend then tries to
 *  parse. */
const queryEntries = (params: Record<string, unknown>): [string, string][] =>
  Object.entries(params)
    .filter(([, v]) => v != null && v !== '')
    .map(([k, v]) => [k, String(v)])

/** Fired when the backend says the session is gone (expired, logged out elsewhere, or the
 *  credentials changed). LoginGate listens and puts the login dialog back up, so a stale tab can't
 *  sit there looking signed in. */
export const AUTH_EXPIRED_EVENT = 'auth:expired'

async function json<T = unknown>(res: Response): Promise<T> {
  if (!res.ok) {
    const { detail } = await res.json().catch(() => ({}))
    // The auth endpoints answer 401 as a normal "wrong credentials" reply - only an unexpected 401
    // from the rest of the API means the session itself is gone.
    if (res.status === 401 && !new URL(res.url, location.origin).pathname.startsWith('/api/auth/')) {
      window.dispatchEvent(new Event(AUTH_EXPIRED_EVENT))
    }
    throw new Error(detail || `${res.status} ${res.statusText}`)
  }
  return res.json()
}

// Quote + news + reports for one symbol. The order ticket only wants `quote.currentPrice`, but this
// is the endpoint the app already caches per symbol, so asking for it here is a cache hit.
/** yfinance's quote bag. The named fields are the ones the app reads; the rest are passed
 *  through as-is and looked up by key (StockDetail's fundamentals grid). */
export type StockQuote = {
  currentPrice?: number | null
  shortName?: string | null
  sector?: string | null
  regularMarketChangePercent?: number | null
  [key: string]: unknown
}

/** One news item stored for a symbol (stock_news). */
export type StockNews = {
  title: string
  summary: string | null
  url: string
  published_at: string | null
  source: string | null
  origin: string | null
  sentiment_label: string | null
  laya_tags?: NewsTags | null
}

/** A scraped page kept for a symbol. */
export type StockReport = { id: number; symbol: string; content_markdown: string; scraped_at: string }

/** What /api/stocks/{symbol} answers with. `quote` is {} when the upstream fetch failed. */
export type StockDetail = { quote: StockQuote; news: StockNews[]; reports: StockReport[] }

export const getStockDetail = (symbol: string) => fetch(`/api/stocks/${symbol}`).then(json<StockDetail>)

export const getStockChart = (symbol: string, range: string) =>
  fetch(`/api/stocks/${symbol}/chart?range=${range}`).then(json<ChartResponse>)

/** One benchmark index's live quote. Both fields are null when the upstream quote failed. */
export type IndexQuote = { name: string; price: number | null; changePercent: number | null }

export const getIndices = () => fetch('/api/indices').then(json<IndexQuote[]>)

/** One index row from NSE's Index Performances table. Every number can be missing - NSE omits
 *  PE/PB/DY for several index families. */
export type MacroIndex = {
  name: string
  symbol: string
  last: number | null
  change: number | null
  percentChange: number | null
  open: number | null
  high: number | null
  low: number | null
  previousClose: number | null
  yearHigh: number | null
  yearLow: number | null
  pe: number | string | null
  pb: number | string | null
  dy: number | string | null
  advances: number | string | null
  declines: number | string | null
  unchanged: number | string | null
  perChange30d: number | null
  perChange365d: number | null
}

/** All NSE-published indices, grouped the way NSE groups them (Broad Market, Sectoral, …). */
export type MacroIndices = {
  timestamp: string | null
  advances: number | string | null
  declines: number | string | null
  unchanged: number | string | null
  groups: { key: string; indices: MacroIndex[] }[]
}

export const getMacroIndices = () => fetch('/api/macro-indices').then(json<MacroIndices>)

/** One company in an ET sector. ET carries its name, not an exchange symbol. */
export type SectorMember = {
  name: string
  slug: string | null
  id: string | null
  price: number | null
  change_pct: number | null
  mcap_cr: number | null
  volume_k: number | null
  /** NSE (else BSE) symbol matched from the stocks master by name; null when no exact match. */
  symbol: string | null
}

/** One sector from ET Markets' sector performance (GET /api/sectors). Members are biggest first. */
export type Sector = {
  id: string
  name: string
  mcap_cr: number | null
  mcap_change_cr: number | null
  change_pct: number | null
  advance: number | null
  decline: number | null
  unchanged: number | null
  /** Members by today's move: < -2%, -2..0, 0, 0..+2, > +2%. */
  buckets: [number, number, number, number, number]
  members: SectorMember[]
  /** ET's own "03:53 PM | 09 Oct 2026" stamp of the data. */
  updated: string | null
}

/** One rated stock from GET /api/strength/stocks (app/core/strength.py). */
export type StrengthStock = {
  symbol: string
  close: number
  /** 1..99 - the share of the market this stock's 3/6/9/12-month performance beats. */
  rs: number
  r1m: number
  r3m: number
  r6m: number
  r12m: number
  vs_nifty_6m: number | null
  high_52w: number
  from_high_pct: number
  /** Minervini's 8 trend-template checks; null = not enough history. */
  template: Record<string, boolean | null>
  template_score: number
  avg_value_cr: number
  /** Depths (%) of the latest run of successively shallower pullbacks, oldest first. */
  contractions: number[]
  pivot: number | null
  to_pivot_pct: number | null
  vol_ratio: number | null
  /** Chaikin Money Flow, 21 days: volume-weighted close location, -1..+1. */
  cmf: number | null
  /** Volume on up days / volume on down days, 50 days. */
  ud_ratio: number | null
  tightening: boolean
  volume_dry: boolean
  near_pivot: boolean
  vcp: boolean
  /** Latest day's delivery % (NSE sec_bhavdata_full), and the mean of the 20 days before it. */
  deliv_pct: number | null
  deliv_avg20: number | null
  /** NSE surveillance stage(s) today, e.g. "ST-ASM Stage II"; null when on no list. */
  surveillance: string | null
}
/** One stock's entries on NSE's surveillance lists (GET /api/surveillance, app/core/surveillance.py). */
export type SurveillanceEntry = { kind: 'GSM' | 'LTASM' | 'STASM'; stage: string | null; desc: string | null }
export const getSurveillance = () =>
  fetch('/api/surveillance').then(json<{ as_of: string; stocks: Record<string, SurveillanceEntry[]> }>)
export type StrengthStatus = {
  days: number
  first: string | null
  last: string | null
  missing: number
  ready: boolean
  /** Enough days to show partial results while the first backfill runs. */
  partial_ready: boolean
  sync: { running: boolean; done: number; total: number; errors: number; last_error: string | null }
}
export type RrgPoint = { date: string; ratio: number; momentum: number }
export type RrgSector = {
  id: string
  name: string
  members: number
  mcap_cr: number | null
  tail: RrgPoint[]
  quadrant: 'leading' | 'weakening' | 'lagging' | 'improving'
}

export const getStrengthStatus = () => fetch('/api/strength/status').then(json<StrengthStatus>)
export const getStrengthStocks = () =>
  fetch('/api/strength/stocks').then(
    json<{ as_of: string; days: number; partial: boolean; stocks: StrengthStock[]; skipped: string[] }>,
  )
/** One sector's money flow (GET /api/strength/flows): turnover signed by close location. */
export type SectorFlow = {
  id: string
  name: string
  members: number
  series: { date: string; net_cr: number; pct: number }[]
  net_cr: number
  pct: number
}
export const getSectorFlows = (tf: 'weekly' | 'daily') =>
  fetch(`/api/strength/flows?tf=${tf}`).then(
    json<{ as_of: string; tf: string; recent: number; sectors: SectorFlow[] }>,
  )
export const getRrg = (tf: 'weekly' | 'daily') =>
  fetch(`/api/strength/rrg?tf=${tf}`).then(json<{ as_of: string; tf: string; sectors: RrgSector[] }>)

/** One company in the microcap snapshot (GET /api/microcaps, app/core/microcap.py). Fundamentals
 *  are whatever columns the screener.in account has switched on, so any of them can be null. */
export type Microcap = {
  key: string
  symbol: string | null
  bse_code: string | null
  name: string
  screener_url: string
  price: number | null
  mcap_cr: number | null
  pe: number | null
  pb: number | null
  roce: number | null
  roe: number | null
  opm: number | null
  div_yield: number | null
  sales_qtr_cr: number | null
  np_qtr_cr: number | null
  qtr_sales_yoy: number | null
  qtr_profit_yoy: number | null
  sales_cr: number | null
  profit_cr: number | null
  sales_cagr_3y: number | null
  profit_cagr_3y: number | null
  sales_cagr_5y: number | null
  profit_cagr_5y: number | null
  debt_equity: number | null
  pledge_pct: number | null
  cfo_cr: number | null
  np_last_year_cr: number | null
  fii_pct: number | null
  fii_chg_qtr: number | null
  fii_chg_3y: number | null
  promoter_pct: number | null
  promoter_chg_qtr: number | null
  promoter_chg_4q: number | null
  off_cycle_2y: number
  rs: number | null
  r3m: number | null
  r12m: number | null
  from_high_pct: number | null
  avg_value_cr: number | null
  template_score: number | null
  deliv_pct: number | null
  deliv_avg20: number | null
  surveillance: string | null
  flags: string[]
}
export type MicrocapSnapshot = {
  as_of: string
  fetched_at: string
  band_cr: [number, number]
  count: number
  stocks: Microcap[]
}
export type MicrocapStatus = {
  running: boolean
  error: string | null
  as_of: string | null
  has_cookie: boolean
}
/** A long-term thesis (microcap_theses): the note, the limits that would break it, and how the
 *  stock has moved since (`since`: field -> [at thesis, now]). */
export type MicrocapThesis = {
  key: string
  note: string
  min_roce: number | null
  max_pe: number | null
  max_promoter_drop: number | null
  created_at: string
  breaches: string[]
  since: Record<string, [number | null, number | null]>
}
export type MicrocapThesisIn = Pick<MicrocapThesis, 'note' | 'min_roce' | 'max_pe' | 'max_promoter_drop'>

export const getMicrocaps = () => fetch('/api/microcaps').then(json<MicrocapSnapshot>)
export const getMicrocapStatus = () => fetch('/api/microcaps/status').then(json<MicrocapStatus>)
export const refreshMicrocaps = () =>
  fetch('/api/microcaps/refresh', { method: 'POST' }).then(json<{ started: boolean }>)
export const getMicrocapTheses = () => fetch('/api/microcaps/theses').then(json<MicrocapThesis[]>)
export const saveMicrocapThesis = (key: string, body: MicrocapThesisIn) =>
  fetch(`/api/microcaps/theses/${encodeURIComponent(key)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).then(json)
export const deleteMicrocapThesis = (key: string) =>
  fetch(`/api/microcaps/theses/${encodeURIComponent(key)}`, { method: 'DELETE' }).then(json)

/** An upcoming results board meeting on NSE (GET /api/results-calendar). */
export type ResultsMeeting = { symbol: string; date: string; purpose: string; detail: string | null }

export const getResultsCalendar = () =>
  fetch('/api/results-calendar').then(json<{ results: ResultsMeeting[] }>)

export const getSectors = (exchange: 'NSE' | 'BSE' = 'NSE') =>
  fetch(`/api/sectors?exchange=${exchange}`).then(json<{ sectors: Sector[] }>)

// --- Dashboard (StocksList's terminal view) -------------------------------------------------
// These wrap endpoints StocksList used to hit with bare fetch()es - moved here so the dashboard
// can poll them through react-query (refetchInterval) like every other live view in the app.
/** A tracked symbol on the terminal list: its report counts plus a cached quote. Price and
 *  change are null when the upstream fetch failed for that symbol. */
export type TrackedStock = {
  symbol: string
  report_count: number
  last_scraped: string | null
  price: number | null
  changePercent: number | null
}

export const getStocks = () => fetch('/api/stocks').then(json<TrackedStock[]>)

/** One membership row: a symbol can sit in more than one list. */
export type WatchlistEntry = { symbol: string; list_name: string }

export const getWatchlist = () => fetch('/api/watchlist').then(json<WatchlistEntry[]>)

export const getWatchlistNames = () => fetch('/api/watchlists').then(json<string[]>)

/** One row of the events feed (stock_events, joined to whichever watchlist the symbol is in). */
export type FeedEvent = {
  id: number
  symbol: string
  list_name: string | null
  event_type: string
  headline: string
  detail: string | null
  url: string | null
  event_time: string | null
  sentiment_label: 'positive' | 'negative' | 'neutral' | null
  sentiment_score: number | null
  laya_tags?: NewsTags | null
}

/** How much a symbol is being covered right now versus its own baseline. */
export type AttentionScore = {
  symbol: string
  list_name: string | null
  recent_count: number
  baseline_count: number
  baseline_avg: number
  /** recent vs baseline; null when there is no baseline to divide by. */
  ratio: number | null
  is_new_attention: boolean
}

export const getEvents = (listName?: string) =>
  fetch(`/api/events${listName ? `?list_name=${encodeURIComponent(listName)}` : ''}`).then(json<FeedEvent[]>)

export const getEventsAttention = (listName?: string) =>
  fetch(`/api/events/attention${listName ? `?list_name=${encodeURIComponent(listName)}` : ''}`).then(
    json<AttentionScore[]>,
  )

export const getTopNews = () => fetch('/api/top-news').then(json)

export const getIndexChart = (name: string, range: string) =>
  fetch(`/api/indices/${name}/chart?range=${range}`).then(json<ChartResponse>)

/** Quarterly financials, pivoted: one column per period (the last is 'TTM'), one row per line
 *  item with a value per period. A null is a quarter the source didn't report. */
export type Financials = {
  periods: string[]
  rows: { label: string; values: (number | null)[] }[]
}

export const getStockFinancials = (symbol: string) =>
  fetch(`/api/stocks/${symbol}/financials`).then(json<Financials>)

// Screener.in company page - fundamentals, pros/cons, 12y statements, shareholding, filings.
/** One statement table off a screener.in page: pivoted, values kept as the display strings the
 *  source printed (one table mixes ₹ Cr, % and per-share, so the formatting carries the unit). */
export type ScreenerTable = {
  title: string
  periods: string[]
  rows: { label: string; values: string[] }[]
}

/** A filing screener lists, with its own one-line summary where it has one. */
export type ScreenerDocument = { title: string; detail: string | null; url: string }

/** Everything parseable off a company's screener.in page (app/core/scraper.py). */
export type ScreenerData = {
  url: string
  name: string
  about: string | null
  keyPoints: string | null
  industry: string[]
  ratios: { label: string; value: string }[]
  pros: string[]
  cons: string[]
  /** Keyed by screener's own section id (profit-loss, balance-sheet, …). */
  tables: Record<string, ScreenerTable>
  /** Keyed by the group heading screener prints (Announcements, Annual reports, …). */
  documents: Record<string, ScreenerDocument[]>
}

export const getScreenerData = (symbol: string) =>
  fetch(`/api/stocks/${symbol}/screener`).then(json<ScreenerData>)

/** Where the two EMAs stand, and when they last crossed. `crossover` is set only when the cross
 *  happened on the latest bar - 'bullish' is a golden cross, 'bearish' a death cross. */
export type EmaCrossover = {
  crossover: 'bullish' | 'bearish' | null
  shortEma: number
  longEma: number
  lastCrossoverDate: string | null
}

export const getEmaCrossover = (symbol: string, short: number, long: number) =>
  fetch(`/api/prices/${symbol}/ema-crossover?short=${short}&long=${long}`).then(json<EmaCrossover>)

export const getMaxHistory = (symbol: string) => fetch(`/api/prices/${symbol}/max`).then(json<DailyBar[]>)

export const getMaxHistoryStatus = (symbol: string) =>
  fetch(`/api/prices/${symbol}/max/status`).then(json<CollectStatus>)

// Bar Replay's intraday timeframes (15m/1H/4H) - returns {bars, source}. The first call for a
// symbol is slow (the backend extracts it from the remote minute dataset into a local cache),
// every later one is fast. See minute_data.py.
/** `start`/`end` (inclusive "YYYY-MM-DD") cut the series before the newest-bars cap applies. */
export const getIntradayBars = (symbol: string, interval: string, range?: { start?: string; end?: string }) =>
  fetch(
    `/api/prices/${symbol}/intraday?${new URLSearchParams({
      interval,
      ...(range?.start && { start: range.start }),
      ...(range?.end && { end: range.end }),
    })}`,
  ).then(json<ChartResponse>)

// `source` picks which price_sources plugin (backend) actually fetches the data - see
// GET /api/prices/sources for the live list instead of hardcoding names here.
export const getPriceSources = () => fetch('/api/prices/sources').then(json<PriceSources>)

// `source` is optional and OMITTED when absent rather than sent empty: the endpoint defaults to
// price_sources.DEFAULT_SOURCE, and a `?source=undefined` (which is what a missing one used to
// stringify to, before the sources list had loaded) is a 422 for an unknown source.
export const collectMaxHistory = (symbol: string, source?: string | null) =>
  fetch(`/api/prices/${symbol}/max/collect${source ? `?source=${encodeURIComponent(source)}` : ''}`, {
    method: 'POST',
  }).then(json)

export const collectMaxHistoryBulk = (symbols: string[], source: string) =>
  fetch('/api/prices/max/collect-bulk', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ symbols, source }),
  }).then(json)

/** The bulk collector's progress: which symbol it is on, and how each finished one went. One
 *  failure never stops the batch, so `results` mixes successes and errors. */
export type BulkCollectStatus = {
  running: boolean
  done: number
  total: number
  current_symbol: string | null
  results: { symbol: string; ok: boolean; error: string | null }[]
}

export const getBulkCollectStatus = () =>
  fetch('/api/prices/max/collect-bulk/status').then(json<BulkCollectStatus>)

/** A model the chat can run on: the id the API takes, and what to show in the picker. */
export type ModelOption = { id: string; label: string }

export const getModels = () => fetch('/api/models').then(json<ModelOption[]>)

export const getActiveModel = () => fetch('/api/settings/active-model').then(json<{ model: string | null }>)

/** The standby model an unattended run uses when the default one can't be reached. '' = none. */
export const getFallbackModel = () =>
  fetch('/api/settings/fallback-model').then(json<{ model: string | null }>)

export const setFallbackModel = (model: string) =>
  fetch('/api/settings/fallback-model', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model }),
  }).then(json<{ model: string }>)

export const setActiveModel = (model: string) =>
  fetch('/api/settings/active-model', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model }),
  }).then(json)

/** The proxy's address, and whether a key is stored - the key itself is never sent back. */
export type LiteLLMConfig = { base_url: string | null; has_api_key: boolean }

export const getLiteLLMConfig = () => fetch('/api/settings/litellm').then(json<LiteLLMConfig>)

export const setLiteLLMConfig = (baseUrl: string, apiKey: string | null) =>
  fetch('/api/settings/litellm', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ base_url: baseUrl, api_key: apiKey || null }),
  }).then(json)

/** The gateway's address (blank = the default local one), whether a key is stored, and the auto
 *  routing aliases it offers - served by the backend so the Settings tab and the Model tab can't
 *  disagree about what auto-routing is available. */
export type OmniRouteConfig = {
  base_url: string
  default_base_url: string
  has_api_key: boolean
  auto_models: { id: string; label: string }[]
}

export const getOmniRouteConfig = () => fetch('/api/settings/omniroute').then(json<OmniRouteConfig>)

export const setOmniRouteConfig = (baseUrl: string, apiKey: string | null) =>
  fetch('/api/settings/omniroute', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ base_url: baseUrl, api_key: apiKey || null }),
  }).then(json)

// --- the agent page: background runs, and the flow diagram of what one did --------------------

/** One agent turn executed server-side. It outlives the tab that started it, so `status` is the
 *  server's answer, never the client's. */
export type AgentRun = {
  id: string
  session_id: string
  status: 'running' | 'done' | 'failed'
  prompt: string
  reply: string | null
  error: string | null
  model: string | null
  created_at: string
  finished_at: string | null
  /** Set when a workflow, not a chat, made the run. */
  workflow_id?: string | null
}

export const getAgentRuns = (params: { session_id?: string; status?: string } = {}) => {
  const q = new URLSearchParams(params as Record<string, string>).toString()
  return fetch(`/api/agent/runs${q ? `?${q}` : ''}`).then(json<AgentRun[]>)
}

export const startAgentRun = (body: {
  session_id: string
  message: string
  model?: string
  history?: { role: string; content: string }[]
}) =>
  fetch('/api/agent/runs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).then(json<{ run_id: string; model: string }>)

/** One event off a run's replay-then-follow feed. A reconnect replays from the start, so a client
 *  that missed the first half of a run still receives it. */
export type AgentRunEvent =
  | { type: 'tool-input-available'; toolCallId: string; toolName: string; input: unknown; round: number }
  | { type: 'tool-output-available'; toolCallId: string; output: unknown; isError: boolean }
  | { type: 'done'; status: 'done' | 'failed'; reply: string | null; error: string | null }
  | { type: 'error'; error: string }

/** A React Flow graph of one run: what the agent actually did, node per tool call. */
export type WorkflowNode = {
  id: string
  type: 'task'
  position: { x: number; y: number }
  data: {
    label: string
    kind: 'trigger' | 'tool' | 'reply'
    status: 'done' | 'running' | 'error'
    detail?: string
    args?: Record<string, unknown>
    result?: unknown
    error?: string | null
    items?: number
  }
}

export type WorkflowEdge = {
  id: string
  source: string
  target: string
  label: string
  animated: boolean
  status: string
}

export type AgentWorkflow = { nodes: WorkflowNode[]; edges: WorkflowEdge[]; run?: AgentRun | null }

export const getRunWorkflow = (runId: string) =>
  fetch(`/api/agent/runs/${runId}/workflow`).then(json<AgentWorkflow>)

export const getSessionWorkflow = (sessionId: string) =>
  fetch(`/api/agent/sessions/${sessionId}/workflow`).then(json<AgentWorkflow>)

// --- workflows: the same agent, wired by hand and run with nobody watching -----------------------

/** How a workflow is set off. `time` is IST "HH:MM" and only means anything for `schedule`. */
export type WorkflowTriggerKind =
  | 'manual'
  | 'schedule'
  | 'interval'
  | 'weekly'
  | 'monthly'
  | 'cron'
  | 'market'
  | 'event_scan'
  | 'price_alert'
  | 'order_event'
  | 'workflow_done'

/** Stored whole on the workflow; which fields matter depends on `kind` - see
 *  app/services/workflow_triggers.py. Times are IST "HH:MM". */
export type WorkflowTrigger = {
  kind: WorkflowTriggerKind
  time?: string
  /** interval */
  every?: number
  unit?: 'minutes' | 'hours'
  window?: { start: string; end: string } | null
  /** weekly: 0 = Monday */
  days?: number[]
  /** monthly: 1-31 (clamped to the month) or the last day */
  day?: number | 'last'
  /** cron */
  expr?: string
  /** market: minutes after (+) or before (-) the open or close */
  anchor?: 'open' | 'close'
  offset?: number
  /** any time trigger: skip weekends and NSE trading holidays */
  trading_days_only?: boolean
  /** price_alert: empty = any */
  alert_ids?: number[]
  symbols?: string[]
  /** order_event: empty = any */
  events?: string[]
  /** workflow_done */
  workflow_id?: string
  on?: 'success' | 'failure' | 'any'
}

/** Per-workflow delivery rules - app/services/workflow_notify.py. */
export type WorkflowNotify = {
  on_failure: boolean
  on_success: boolean
  on_output: boolean
  muted: boolean
  snooze_until: string | null
  quiet_start: string | null
  quiet_end: string | null
  digest: boolean
  telegram: boolean
}

/** React Flow's own node shape, plus the fields the executor reads off `data`. */
export type WorkflowGraphNode = {
  id: string
  kind: 'trigger' | 'tool' | 'agent' | 'output'
  position: { x: number; y: number }
  data: {
    label?: string
    /** tool nodes: which tool, and its arguments (values, or `{{ nodeId.field }}` templates) */
    tool?: string
    args?: Record<string, string>
    /** runs this node once per item of the referenced list - the fan-out */
    for_each?: string
    /** agent nodes */
    prompt?: string
    /** condition nodes: everything downstream is skipped unless this holds */
    left?: string
    op?: string
    right?: string
    /** collect nodes */
    series?: string
    rows?: string
    /** output nodes */
    message?: string
    symbol?: string
  }
}

export type WorkflowGraph = {
  nodes: WorkflowGraphNode[]
  edges: { id: string; source: string; target: string }[]
}

export type Workflow = {
  id: string
  name: string
  description: string | null
  graph: WorkflowGraph
  trigger: WorkflowTrigger
  enabled: boolean
  /** How many runs' worth of collected rows to keep. */
  retain_runs: number
  /** Consecutive failed runs; reset by any success. */
  fail_streak: number
  last_run_date: string | null
  created_at: string
  updated_at: string
  /** The newest run, joined on by the list endpoint only - a single GET doesn't carry these. */
  last_run_id?: string | null
  last_run_status?: AgentRun['status'] | null
  last_run_at?: string | null
  last_run_finished_at?: string | null
  last_run_error?: string | null
  last_triggered_at?: string | null
  notify: WorkflowNotify
  /** The trigger in words, worked out by the server (it knows other workflows' names). */
  trigger_label?: string
  /** When an armed time-triggered workflow next runs, holidays included. */
  next_run_at?: string | null
  /** Unread, delivered notifications - list endpoint only. */
  unread?: number
}

/** What the editor's palette is built from - served off the agent's own tool schemas, so a tool
 *  added there appears in the palette with no second list to keep in step. */
export type WorkflowCatalogue = {
  node_kinds: string[]
  trigger_kinds: string[]
  operators: string[]
  order_events: string[]
  tools: { name: string; description: string; parameters: string[]; required: string[] }[]
}

export const getWorkflowCatalogue = () => fetch('/api/workflows/catalogue').then(json<WorkflowCatalogue>)

export const getWorkflows = () => fetch('/api/workflows').then(json<Workflow[]>)

export const getWorkflow = (id: string) => fetch(`/api/workflows/${id}`).then(json<Workflow>)

export type WorkflowInput = Pick<Workflow, 'name' | 'description' | 'graph' | 'trigger' | 'enabled'> & {
  retain_runs?: number
}

export const saveWorkflow = (id: string, body: WorkflowInput) =>
  fetch(`/api/workflows/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).then(json<Workflow>)

export const deleteWorkflow = (id: string) => fetch(`/api/workflows/${id}`, { method: 'DELETE' }).then(json)

export const runWorkflow = (id: string) =>
  fetch(`/api/workflows/${id}/run`, { method: 'POST' }).then(json<{ run_id: string }>)

export const getWorkflowRuns = (id: string) => fetch(`/api/workflows/${id}/runs`).then(json<AgentRun[]>)

/** A collected series: the rows, plus which columns exist and which of them can be plotted.
 *  Only the data can answer "what is numeric here", so the backend works it out. */
export type WorkflowSeries = {
  series: string[]
  selected: string | null
  rows: Record<string, unknown>[]
  columns: string[]
  numeric: string[]
}

export const getWorkflowSeries = (id: string, series?: string, runId?: string) => {
  const q = new URLSearchParams({
    ...(series ? { series } : {}),
    ...(runId ? { run_id: runId } : {}),
  }).toString()
  return fetch(`/api/workflows/${id}/series${q ? `?${q}` : ''}`).then(json<WorkflowSeries>)
}

/** Is this workflow actually working? The thing a feed that has gone quiet cannot tell you. */
export type WorkflowHealth = {
  runs: {
    id: string
    status: 'running' | 'done' | 'failed'
    created_at: string
    finished_at: string | null
    error: string | null
    seconds: number | null
  }[]
  failing_nodes: { name: string; failures: number }[]
  total: number
  failed: number
  avg_seconds: number | null
}

export const getWorkflowHealth = (id: string) =>
  fetch(`/api/workflows/${id}/health`).then(json<WorkflowHealth>)

export type WorkflowTemplate = {
  id: string
  name: string
  /** Market, Watchlist, Events, Portfolio, Screener - the gallery's filter pills. */
  category: string
  description: string
  trigger: WorkflowTrigger
  nodes: number
}

/** Categories in the order the backend declares them, so the pills never drift from the data. */
export type WorkflowTemplateCatalogue = { categories: string[]; templates: WorkflowTemplate[] }

export const getWorkflowTemplates = () =>
  fetch('/api/workflows/templates').then(json<WorkflowTemplateCatalogue>)

/** A workflow generated from a pasted screener.in screen, plus a peek at what it currently matches.
 *  The screen is fetched before anything is saved, so a bad URL fails while you're looking. */
export type ScreenWorkflow = {
  workflow: Workflow
  preview: {
    total: number
    query: string | null
    columns: { key: string; label: string }[]
    rows: Record<string, unknown>[]
  }
}

export const createFromScreen = (body: { url: string; time?: string; max_pages?: number }) =>
  fetch('/api/workflows/from-screen', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).then(json<ScreenWorkflow>)

export const createFromTemplate = (templateId: string) =>
  fetch(`/api/workflows/templates/${templateId}`, { method: 'POST' }).then(json<Workflow>)

// --- workflow triggers & notifications -------------------------------------------------------------

export type TriggerPreview = { error: string | null; label: string | null; next: string[] }

export const previewTrigger = (trigger: WorkflowTrigger) =>
  fetch('/api/workflows/trigger-preview', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ trigger }),
  }).then(json<TriggerPreview>)

/** A workflow's notification: an alerts row, tagged with the workflow and the run that made it. */
export type WorkflowNotification = Omit<Alert, 'meta'> & {
  meta: {
    workflow_id?: string
    run_id?: string | null
    event?: 'failure' | 'success' | 'output'
    /** false = kept in this inbox only (muted, snoozed, rule off, or held for quiet hours) */
    delivered?: boolean
    held_until?: string | null
    delivered_at?: string
    fail_streak?: number
    workflow_node?: string
  }
  workflow_name?: string
}

export const saveWorkflowNotify = (id: string, notify: WorkflowNotify) =>
  fetch(`/api/workflows/${id}/notify`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ notify }),
  }).then(json<Workflow>)

export const getWorkflowNotifications = (id: string) =>
  fetch(`/api/workflows/${id}/notifications`).then(json<WorkflowNotification[]>)

export const readWorkflowNotifications = (id: string, ids?: number[]) =>
  fetch(`/api/workflows/${id}/notifications/read`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids: ids ?? null }),
  }).then(json<{ updated: number }>)

export const deleteWorkflowNotification = (id: string, alertId: number) =>
  fetch(`/api/workflows/${id}/notifications/${alertId}`, { method: 'DELETE' }).then(json)

export const getRecentWorkflowNotifications = (since: string) =>
  fetch(`/api/workflows/notifications/recent?since=${encodeURIComponent(since)}`).then(
    json<WorkflowNotification[]>,
  )

export type TelegramConfig = { has_token: boolean; chat_id: string; last_error: string | null }

export const getTelegramConfig = () => fetch('/api/settings/telegram').then(json<TelegramConfig>)

export const setTelegramConfig = (body: { bot_token: string; chat_id: string }) =>
  fetch('/api/settings/telegram', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).then(json<TelegramConfig>)

export const testTelegram = () => fetch('/api/settings/telegram/test', { method: 'POST' }).then(json)

/** screener.in only serves a few screens to an anonymous visitor; a saved session opens the rest. */
export type ScreenerConfig = { has_session: boolean }

export const getScreenerConfig = () => fetch('/api/settings/screener').then(json<ScreenerConfig>)

export const setScreenerConfig = (session_cookie: string) =>
  fetch('/api/settings/screener', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ session_cookie }),
  }).then(json<ScreenerConfig>)

export const clearScreenerConfig = () =>
  fetch('/api/settings/screener', { method: 'DELETE' }).then(json<ScreenerConfig>)

export const testScreener = () =>
  fetch('/api/settings/screener/test', { method: 'POST' }).then(
    json<{ ok: boolean; name: string; total: number }>,
  )

export const getCogencisConfig = () => fetch('/api/settings/cogencis').then(json<{ has_token: boolean }>)

export const setCogencisToken = (token: string) =>
  fetch('/api/settings/cogencis', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token }),
  }).then(json)

export const getWatchRules = () => fetch('/api/watch-rules').then(json<WatchRule[]>)

/** What the LLM recognised in a rule written in plain English. Every field is optional - a rule
 *  can name any one of them. */
export type WatchCriteria = {
  max_pe?: number | null
  ema_short?: number | null
  ema_long?: number | null
  no_negative_events_days?: number | null
}

/** A saved rule, as the list endpoint returns it. */
export type WatchRule = {
  id: number
  name: string
  rule_text: string
  max_pe: number | null
  ema_short: number | null
  ema_long: number | null
  no_negative_events_days: number | null
  created_at: string
}

/** One rule checked against one symbol: every condition, and whether all of them held. */
export type RuleCheck = {
  symbol?: string
  passed: boolean
  checks: { label: string; passed: boolean; detail: string }[]
}

export const createWatchRule = (rule: WatchRuleRequest) =>
  fetch('/api/watch-rules', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(rule),
  }).then(json<{ ok: boolean; criteria: WatchCriteria }>)

export const deleteWatchRule = (id: number) =>
  fetch(`/api/watch-rules/${id}`, { method: 'DELETE' }).then(json)

export const checkWatchRule = (id: number, symbol?: string) =>
  fetch(`/api/watch-rules/${id}/check${symbol ? `?symbol=${symbol}` : ''}`).then(
    json<RuleCheck | RuleCheck[]>,
  )

/** Which broker is active and what each one has configured. Kite's session dies daily, so
 *  `logged_in_today` is the one that decides whether holdings can be fetched at all. */
export type BrokerConfig = {
  active_broker: string | null
  dhan: { has_credentials: boolean }
  kite: { has_credentials: boolean; logged_in_today: boolean }
}

export const getBrokerConfig = () => fetch('/api/settings/broker').then(json<BrokerConfig>)

export const setActiveBroker = (broker: string) =>
  fetch('/api/settings/broker', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ broker }),
  }).then(json)

export const setDhanConfig = (clientId: string, accessToken: string) =>
  fetch('/api/settings/dhan', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: clientId, access_token: accessToken }),
  }).then(json)

export const setKiteConfig = (apiKey: string, apiSecret: string) =>
  fetch('/api/settings/kite', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ api_key: apiKey, api_secret: apiSecret }),
  }).then(json)

export const getKiteLoginUrl = () => fetch('/api/kite/login-url').then(json<{ url: string }>)

/** One holding at the broker. `ltp` is filled in from this app's own quote cache when the broker
 *  doesn't send a price (Dhan doesn't; Kite does) - see app/services/holdings.py. */
export type Holding = {
  symbol: string
  isin: string | null
  qty: number
  avg_price: number | null
  ltp: number | null
}

/** The portfolio snapshot: deployable cash and the holdings themselves. */
export type Portfolio = { available_balance: number | null; holdings: Holding[] }

export const getHoldings = (broker?: string, force = false) => {
  const params = new URLSearchParams()
  if (broker) params.set('broker_id', broker)
  if (force) params.set('force', 'true')
  const qs = params.toString()
  return fetch(`/api/holdings${qs ? `?${qs}` : ''}`).then(json<Portfolio>)
}

/** A saved EMA-crossover backtest run (the `backtests` table), newest first. */
export type StoredBacktest = {
  id: number
  symbol: string
  short_period: number
  long_period: number
  from_date: string | null
  to_date: string | null
  total_return_pct: number | null
  win_rate: number | null
  num_trades: number | null
  trades: unknown
  lessons: string | null
  created_at: string
}

export const getBacktests = (symbol?: string) =>
  fetch(`/api/backtests${symbol ? `?symbol=${symbol}` : ''}`).then(json<StoredBacktest[]>)

export const runBacktest = (params: BacktestRunRequest) =>
  fetch('/api/backtest/run', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  }).then(json)

export const saveBacktest = (params: BacktestSaveRequest) =>
  fetch('/api/backtest', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  }).then(json)

export const updateBacktestLessons = (id: number, lessons: string) =>
  fetch(`/api/backtest/${id}/lessons`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ lessons }),
  }).then(json)

export const deleteBacktest = (id: number) => fetch(`/api/backtest/${id}`, { method: 'DELETE' }).then(json)

export const getPriceHistory = (symbol: string, days = 365) =>
  fetch(`/api/prices/${symbol}?days=${days}`).then(json<DailyBar[]>)

/** A saved Pine script: what the Auto tab lists and the detail page edits. */
export type AutoBacktestScript = {
  id: number
  name: string
  script: string
  created_at: string
  updated_at: string
}

export const getAutoBacktestScripts = () =>
  fetch('/api/backtest/auto/scripts').then(json<AutoBacktestScript[]>)

export const getAutoBacktestScript = (id: number) =>
  fetch(`/api/backtest/auto/scripts/${id}`).then(json<AutoBacktestScript>)

export const createAutoBacktestScript = (script: AutoBacktestScriptRequest) =>
  fetch('/api/backtest/auto/scripts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(script),
  }).then(json)

export const updateAutoBacktestScript = (id: number, script: AutoBacktestScriptRequest) =>
  fetch(`/api/backtest/auto/scripts/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(script),
  }).then(json)

export const deleteAutoBacktestScript = (id: number) =>
  fetch(`/api/backtest/auto/scripts/${id}`, { method: 'DELETE' }).then(json)

export const getManualTrades = () => fetch('/api/manual-trades').then(json<Trade[]>)

export const createManualTrade = (trade: ManualTradeRequest) =>
  fetch('/api/manual-trades', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(trade),
  }).then(json<Created>)

export const updateManualTrade = (id: number, trade: ManualTradeRequest) =>
  fetch(`/api/manual-trades/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(trade),
  }).then(json)

export const deleteManualTrade = (id: number) =>
  fetch(`/api/manual-trades/${id}`, { method: 'DELETE' }).then(json)

// 'exit' is the after/at-close shot every trade always had; 'entry' is the chart when it opened.
export const uploadManualTradeImage = (id: number, file: File | Blob, kind: 'exit' | 'entry' = 'exit') => {
  const form = new FormData()
  form.append('file', file)
  return fetch(`/api/manual-trades/${id}/image?kind=${kind}`, { method: 'POST', body: form }).then(json)
}

/** One round trip a broker tradebook import would write (app/core/tradebook.py). */
export type TradebookTrade = {
  symbol: string
  direction: 'long' | 'short'
  quantity: number
  entry_price: number
  exit_price: number | null
  entried_at: string
  exited_at: string | null
  fills: number
  remaining?: number
}
/** A fill the import won't guess about, with why. */
export type TradebookAmbiguous = {
  symbol: string
  side?: 'buy' | 'sell'
  direction?: 'long' | 'short'
  quantity: number
  price?: number
  at?: string
  entried_at?: string
  reason: string
}
export type TradebookPreview = {
  broker: string
  fills: number
  skipped: Record<string, number>
  trades: TradebookTrade[]
  duplicates: number
  open: TradebookTrade[]
  ambiguous: TradebookAmbiguous[]
}
const tradebookPost = (path: string, csv: string, accountId: number | null) =>
  fetch(`/api/manual-trades/import/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ csv, account_id: accountId }),
  })
export const previewTradebook = (csv: string, accountId: number | null) =>
  tradebookPost('preview', csv, accountId).then(json<TradebookPreview>)
export const commitTradebook = (csv: string, accountId: number | null) =>
  tradebookPost('commit', csv, accountId).then(
    json<{ created: number; ids: number[]; duplicates: number; open: number; ambiguous: number }>,
  )

export const analyzeBulkTradeImage = (file: File, model?: string) => {
  const form = new FormData()
  form.append('file', file)
  const qs = model ? `?model=${encodeURIComponent(model)}` : ''
  return fetch(`/api/manual-trades/bulk/analyze${qs}`, { method: 'POST', body: form }).then(json)
}

// `kind` is 'journal' (hand-logged trades) or 'paper' (live simulation). Defaults to journal, so
// every existing caller keeps behaving exactly as before.
export const getTradeAccounts = (kind: 'journal' | 'paper' = 'journal') =>
  fetch(`/api/trade-accounts?kind=${kind}`).then(json<TradeAccount[]>)

export const createTradeAccount = (account: TradeAccountRequest, kind: 'journal' | 'paper' = 'journal') =>
  fetch(`/api/trade-accounts?kind=${kind}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(account),
  }).then(json)

export const updateTradeAccount = (id: number, account: TradeAccountRequest) =>
  fetch(`/api/trade-accounts/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(account),
  }).then(json)

export const deleteTradeAccount = (id: number) =>
  fetch(`/api/trade-accounts/${id}`, { method: 'DELETE' }).then(json)

export const getManualBacktestSettings = () =>
  fetch('/api/settings/manual-backtest').then(json<ManualBacktestSettingsRequest>)

export const setManualBacktestSettings = (settings: ManualBacktestSettingsRequest) =>
  fetch('/api/settings/manual-backtest', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(settings),
  }).then(json)

/** A Keep/Stop/Improve/Test review of one period, and the one rule change it commits to. */
export type TradeReview = {
  id: number
  account_id: number | null
  period_start: string
  period_end: string
  keep: string | null
  stop: string | null
  improve: string | null
  test: string | null
  change: string | null
  change_from: string | null
  created_at: string
}

export const getTradeReviews = () => fetch('/api/trade-reviews').then(json<TradeReview[]>)

export const saveTradeReview = (review: TradeReviewRequest, id?: number) =>
  fetch(id == null ? '/api/trade-reviews' : `/api/trade-reviews/${id}`, {
    method: id == null ? 'POST' : 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(review),
  }).then(json)

export const deleteTradeReview = (id: number) =>
  fetch(`/api/trade-reviews/${id}`, { method: 'DELETE' }).then(json)

/** The local Laya classifier (Settings > Classifier). */
export type ClassifierConfig = { enabled: boolean; installed: boolean; loaded: boolean; model: string }

export const getClassifierConfig = () => fetch('/api/settings/classifier').then(json<ClassifierConfig>)

export const setClassifierConfig = (enabled: boolean) =>
  fetch('/api/settings/classifier', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled }),
  }).then(json<ClassifierConfig>)

/** What Laya reads in a trade's notes - suggestions for the review form, never saved on their own. */
export type ReviewSuggestion = {
  mistakes: { label: string; probability: number }[]
  emotion: { label: string; confidence: number } | null
}

export const suggestReview = (notes: string, mistakes: string[], emotions: string[]) =>
  fetch('/api/manual-trades/suggest-review', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ notes, mistakes, emotions }),
  }).then(json<ReviewSuggestion>)

// --- login ----------------------------------------------------------------------------------------
// The session lives in an HttpOnly cookie the browser attaches by itself: there is no token here to
// keep, and nothing for a script on the page to read.

export type AuthStatus = {
  configured: boolean
  authenticated: boolean
  /** This browser did a full login inside the trust window, so the PIN alone unlocks it. */
  device_trusted: boolean
  username: string | null
  pin_length: number
  has_recovery_code: boolean
  /** An authenticator app is on: a full login also needs its 6-digit code. */
  totp: boolean
}

/** What every way in answers with. `recovery_code` appears only where a new one was issued. */
export type SignedIn = {
  ok: true
  username: string | null
  trusted_until: string | null
  recovery_code?: string
}

export const getAuthStatus = () => fetch('/api/auth/status').then(json<AuthStatus>)

const authPost = <T>(path: string, body?: unknown) =>
  fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).then(json<T>)

/** The full login. Trusts this browser for 48 hours, after which the password is needed again. */
export const login = (password: string, pin: string, code?: string) =>
  authPost<SignedIn>('/api/auth/login', { password, pin, code })

/** The PIN alone - only works on a browser the backend already trusts. */
export const unlock = (pin: string) => authPost<SignedIn>('/api/auth/unlock', { pin })

/** Only possible once, and only from the machine running the app (never through a tunnel). The
 *  recovery code comes back here and is never retrievable again. */
export const setupAccount = (creds: { username: string; password: string; pin: string }) =>
  authPost<SignedIn>('/api/auth/setup', creds)

/** `forgetDevice` also drops this browser's trust, so the next visit needs the password. */
export const logout = (forgetDevice = false) =>
  authPost<{ ok: true }>(`/api/auth/logout?forget_device=${forgetDevice}`)

/** Re-proves the current password and PIN, then signs every other browser out and untrusts them. */
export const changeCredentials = (
  next: { username: string; password: string; pin: string },
  current: { password: string; pin: string; code?: string },
) =>
  authPost<SignedIn>('/api/auth/change', {
    ...next,
    current_password: current.password,
    current_pin: current.pin,
    current_code: current.code,
  })

/** The one-time code: works from anywhere, including through a tunnel. Issues a fresh code. */
export const recoverAccount = (code: string, password: string, pin: string) =>
  authPost<SignedIn>('/api/auth/recover', { code, password, pin })

/** A fresh recovery code, shown once. Needs the current password and PIN. */
export const newRecoveryCode = (password: string, pin: string, code?: string) =>
  authPost<{ recovery_code: string }>('/api/auth/recovery-code', { password, pin, code })

/** Authenticator app: start returns a secret to add, confirm turns it on with the first code
 *  (and signs every other browser out), off needs the password, PIN and a current code. */
export const totpStart = (password: string, pin: string) =>
  authPost<{ secret: string; uri: string; qr: string }>('/api/auth/totp/start', { password, pin })
export const totpConfirm = (code: string) => authPost<SignedIn>('/api/auth/totp/confirm', { code })
export const totpOff = (password: string, pin: string, code: string) =>
  authPost<{ ok: true }>('/api/auth/totp/off', { password, pin, code })

// There is no reset endpoint on purpose: one that needed no credentials would be reachable by any
// page the browser opens. Wiping a forgotten login is `python -m app.reset_login` on the machine.

export const getTradingGoals = () => fetch('/api/trading-goals').then(json<Goal[]>)

export const setTradingGoals = (goals: TradingGoalRequest[]) =>
  fetch('/api/trading-goals', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(goals),
  }).then(json)

/** Cash moved in or out of an account's wallet, outside of trading. */
export type BalanceAdjustment = {
  id: number
  account_id: number | null
  amount: number
  /** 'add' is a deposit, 'subtract' a withdrawal (same pair lib/tradeAccounts works in). */
  type: 'add' | 'subtract'
  reason: string | null
  notes: string | null
  adjusted_at: string
}

export const getBalanceAdjustments = () =>
  fetch('/api/manual-trades/balance-adjustments').then(json<BalanceAdjustment[]>)

export const createBalanceAdjustment = (adjustment: BalanceAdjustmentRequest) =>
  fetch('/api/manual-trades/balance-adjustments', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(adjustment),
  }).then(json)

export const deleteBalanceAdjustment = (id: number) =>
  fetch(`/api/manual-trades/balance-adjustments/${id}`, { method: 'DELETE' }).then(json)

export const pingActivity = (kind: string) =>
  fetch('/api/activity/ping', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind }),
  }).then(json)

// Per-day backlog, not a heartbeat: [{ date: 'YYYY-MM-DD', seconds }]. The browser owns the tally
// (see lib/activityTime.js); this is the occasional catch-up that keeps the year graph fed.
export const postActivityTime = (days: ActivityDay[]) =>
  fetch('/api/activity/time', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ days }),
  }).then(json)

/** One day in the consistency window: was the app used in a way that counts. */
export type ActivityDaySummary = { date: string; seconds_active: number; qualifies: boolean }

/** The streak/consistency picture (app/routers/activity.py), read by the tracker and the banner. */
export type ActivitySummary = {
  days: ActivityDaySummary[]
  today_qualifies: boolean
  today_breakdown: { traded: boolean; analyzed: boolean; reviewed: boolean }
  current_streak: number
  best_streak: number
  days_missed_in_a_row: number
  avg_seconds_today: number
  avg_seconds_7d: number
  daily_goal_minutes: number
  qualifiers: Record<string, boolean>
}

export const getActivitySummary = () => fetch('/api/activity/summary').then(json<ActivitySummary>)

export const getActivitySettings = () => fetch('/api/settings/activity').then(json<ActivitySettingsRequest>)

export const setActivitySettings = (settings: ActivitySettingsRequest) =>
  fetch('/api/settings/activity', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(settings),
  }).then(json)

/** A previously-scraped symbol, as the @-tag search returns it - NOT the listed-equity master
 *  (that is searchStocksMaster below, which answers with a different shape entirely). */
export type SymbolMatch = { symbol: string; last_scraped: string | null }

export const searchStocks = (q = '') =>
  fetch(`/api/stocks/search?q=${encodeURIComponent(q)}`).then(json<SymbolMatch[]>)

/** A freshly scraped symbol: the resolved symbol, and the page as markdown. */
export type AddedStock = { symbol: string; content_markdown: string }

export const addStock = (symbol: string) =>
  fetch('/api/stocks', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ symbol }),
  }).then(json<AddedStock>)

// `board` is 'MAIN' | 'SME' | undefined (both boards). Rows carry name, series, board, market_lot,
// face_value, listing_date and ISIN, so every caller can show what a symbol actually is.
// NSE's top gainers/losers, one blob covering every index bucket. Fetched from NSE at most once a
// day (it only moves after the close) - `refresh` forces it.
/** One row of NSE's movers table. `change` is derived from ltp - prev_price, not from NSE's own
 *  net_price, which sometimes carries a different basis (see scraper._mover_row). */
export type MoverRow = {
  symbol: string
  series: string | null
  ltp: number | null
  prev_price: number | null
  perChange: number | null
  trade_quantity: number | null
  /** ₹ lakh, as NSE sends it. */
  turnover: number | null
  change: number | null
  /** A real corporate action, or null - NSE's own '-' placeholder is dropped. */
  ca_purpose: string | null
  ca_ex_date: string | null
}

/** NSE's post-close gainers/losers, one entry per index bucket. `trade_date` is the session the
 *  snapshot belongs to, not when it was fetched. */
export type MoverGroup = { key: string; label: string; gainers: MoverRow[]; losers: MoverRow[] }

export type MarketMovers = {
  timestamp: string | null
  trade_date: string | null
  groups: MoverGroup[]
  /** When this app last fetched it, and whether that fetch failed and this is the stored copy. */
  fetched_at: string | null
  stale: boolean
}

export const getMarketMovers = (refresh = false) =>
  fetch(`/api/market-movers${refresh ? '?refresh=1' : ''}`).then(json<MarketMovers>)

export const searchStocksMaster = (q = '', board?: string) =>
  fetch(`/api/stocks-master?q=${encodeURIComponent(q)}${board ? `&board=${board}` : ''}`).then(
    json<StockMasterSearch>,
  )

// `board` forces every row onto that board; omitted, each row's board comes from its SERIES code
// (SM/ST = NSE EMERGE), which is what makes one importer handle both CSVs.
// No file to upload: BSE serves its whole active-equity list as one JSON call, so this is a button
// rather than a file picker. Merges onto existing NSE rows by ISIN - see db.upsert_bse_master.
/** A BSE merge: `merged` gained a scrip code on an existing NSE row, `added` are BSE-only rows. */
export type BseImportResult = StockMasterCounts & { merged: number; added: number }

export const importBseMaster = () =>
  fetch('/api/stocks-master/import-bse', { method: 'POST' }).then(json<BseImportResult>)

export const importStocksMaster = (file: File, board?: string) => {
  const form = new FormData()
  form.append('file', file)
  return fetch(`/api/stocks-master/import${board ? `?board=${board}` : ''}`, {
    method: 'POST',
    body: form,
  }).then(json<StockMasterCounts & { imported: number; imported_sme: number; imported_main: number }>)
}

export const deleteStockMaster = (symbol: string) =>
  fetch(`/api/stocks-master/${symbol}`, { method: 'DELETE' }).then(json)

// --- Paper trading ---------------------------------------------------------------------------
// Open positions come from paper_positions; closed ones are ordinary manual_trades tagged
// 'paper', so history/statistics reuse getManualTrades rather than a paper-specific endpoint.

export const getPaperAccounts = () => fetch('/api/paper/accounts').then(json<TradeAccount[]>)

export const createPaperAccount = (payload: TradeAccountRequest) =>
  fetch('/api/paper/accounts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }).then(json)

export const getPaperPositions = (accountId?: number | null) =>
  fetch(`/api/paper/positions${accountId != null ? `?account_id=${accountId}` : ''}`).then(
    json<PaperPosition[]>,
  )

/** A placed paper order: filled at `entry_price`, or resting there when status is 'pending'. */
export type PaperPlaced = { id: number; entry_price: number; status: 'pending' | 'open' }

export const createPaperOrder = (payload: PaperOrderRequest) =>
  fetch('/api/paper/orders', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }).then(json<PaperPlaced>)

export const modifyPaperPosition = (id: number, payload: PaperModifyRequest) =>
  fetch(`/api/paper/positions/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }).then(json)

/** What a close answers with: the price it went out at, and the journal rows it wrote. */
export type PaperClosed = { closed_at: number; trade_ids: number[] }

/** Move an open paper position to another paper account. */
export const movePaperPosition = (id: number, accountId: number) =>
  fetch(`/api/paper/positions/${id}/account`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ account_id: accountId }),
  }).then(json<{ ok: boolean; account: string }>)

/** Move a closed paper trade to another paper account. */
export const movePaperTrade = (id: number, accountId: number) =>
  fetch(`/api/paper/trades/${id}/account`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ account_id: accountId }),
  }).then(json<{ ok: boolean; account: string }>)

export const closePaperPosition = (id: number, quantity?: number | null) =>
  fetch(`/api/paper/positions/${id}/close`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ quantity: quantity ?? null }),
  }).then(json<PaperClosed>)

// Engine heartbeat - drives the live/stale pulse on the Holdings tab.
/** The paper engine's heartbeat (app/core/paper.py's `state`), plus what the UI needs to judge a
 *  stale timestamp: whether the market is open at all, and the interval to measure staleness in. */
export type PaperStatus = {
  running: boolean
  last_poll: string | null
  last_error: string | null
  checked: number
  market_open: boolean
  poll_seconds: number
}

export const getPaperStatus = () => fetch('/api/paper/status').then(json<PaperStatus>)

// Force one sweep. The backend loop only runs during market hours, so this is what refreshes
// prices on demand outside them.
/** One forced sweep: the exits it fired now, and the ones it back-filled from history first. */
export type PaperPollResult = { triggered: unknown[]; caught_up: unknown[]; last_poll: string | null }

export const pollPaperEngine = () => fetch('/api/paper/poll', { method: 'POST' }).then(json<PaperPollResult>)

// --- Shareholding pattern -------------------------------------------------------------------
// The screener returns one row per symbol with the change already classified server-side (see
/** What changed between two filings. Deliberately not a diagnosis of the corporate action -
 *  `verdict` says which filings are worth reading, not what happened in them. */
export type ShareholdingChange = {
  promoter_pp: number | null
  promoter_shares_delta: number | null
  public_shares_delta: number | null
  total_shares_delta: number | null
  public_holders_delta: number | null
  /** True when the shares demonstrably came from the public; null when the detail is missing. */
  organic: boolean | null
  verdict: string
}

/** The cumulative move over the last `span` filings, and whether it arrived gradually. */
export type ShareholdingWindow = {
  total_pp: number | null
  steps: number
  largest_step: number | null
  gradual: boolean | null
}

/** One company on the screener. */
export type ShareholdingRow = {
  symbol: string
  company: string | null
  period_date: string
  off_cycle: boolean
  promoter_pct: number | null
  public_pct: number | null
  filings: number
  has_detail: boolean
  last_change: ShareholdingChange | null
  window: ShareholdingWindow
  /** 'quiet' nothing moved, 'organic' the public was the counterparty, 'verify' read the filing. */
  flag: 'quiet' | 'organic' | 'verify'
  /** Just enough points to draw the shape of the holding. */
  spark: { period_date: string; promoter_pct: number | null }[]
}

export type ShareholdingScreener = {
  rows: ShareholdingRow[]
  sort: { key: string; order: string }
  coverage: { filings: number; symbols: number; latest_period: string | null; without_detail: number }
  /** verdict key -> the sentence shown for it. */
  verdicts: Record<string, string>
}

// app/core/shareholding.py) - nothing here recomputes it, so the page and the stock detail block
// can never disagree about what a move was.
export const getShareholding = (params: Record<string, string | number | undefined> = {}) => {
  const query = new URLSearchParams(queryEntries(params)).toString()
  return fetch(`/api/shareholding${query ? `?${query}` : ''}`).then(json<ShareholdingScreener>)
}

export const getShareholdingSymbol = (symbol: string) => fetch(`/api/shareholding/${symbol}`).then(json)

/** The collector's progress. `phase` names which pass is running (filings, then XBRL detail). */
export type ShareholdingStatus = {
  running: boolean
  phase: string | null
  done: number
  total: number
  new: number
  details: number
  error: string | null
}

export const getShareholdingStatus = () => fetch('/api/shareholding/status').then(json<ShareholdingStatus>)

// Either a "last N years" shorthand or an explicit { from, to } span from the range picker - the
// backend prefers the span when both arrive.
export const syncShareholding = ({
  years = 1,
  from,
  to,
}: {
  years?: number
  from?: string
  to?: string
} = {}) => {
  const query = new URLSearchParams(from && to ? { from_date: from, to_date: to } : { years: String(years) })
  return fetch(`/api/shareholding/sync?${query}`, { method: 'POST' }).then(json)
}

// --- Live trading (Dhan) ----------------------------------------------------------------------
// Real money. Every mutating call here can be refused by the backend's guardrails, which answer
// with a LIST of reasons rather than one message (see app/core/dhan_orders.py) - `json()` above
// only unpacks a string detail, so these unpack the list themselves and join it.
async function liveJson<T = unknown>(res: Response): Promise<T> {
  if (!res.ok) {
    const { detail } = await res.json().catch(() => ({}))
    const errors = detail?.errors
    throw new Error(Array.isArray(errors) ? errors.join(' ') : detail || `${res.status} ${res.statusText}`)
  }
  return res.json()
}

const post = (url: string, payload?: unknown) =>
  fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  }).then(liveJson)

export const getLiveStatus = () => fetch('/api/live/status').then(json<LiveStatus>)

export const updateLiveSettings = (payload: LiveSettingsRequest) =>
  fetch('/api/live/settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }).then(liveJson)

export const getLiveOrders = (openOnly = false) =>
  fetch(`/api/live/orders${openOnly ? '?open_only=true' : ''}`).then(json<LiveOrder[]>)

export const getLivePositions = () => fetch('/api/live/positions').then(json<LivePosition[]>)

export const syncLive = () => post('/api/live/sync')

export const placeLiveOrder = (payload: LiveOrderRequest) => post('/api/live/orders', payload)

export const modifyLiveOrder = (orderId: string, payload: LiveModifyRequest) =>
  fetch(`/api/live/orders/${orderId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }).then(liveJson)

export const cancelLiveOrder = (orderId: string, leg?: string | null) =>
  fetch(`/api/live/orders/${orderId}${leg ? `?leg=${leg}` : ''}`, { method: 'DELETE' }).then(liveJson)

export const closeLivePosition = (securityId: string) => post(`/api/live/positions/${securityId}/close`)

// Halts for the day and cancels everything still working. Does NOT close open positions - see the
// endpoint's own note on why a panic button must not trade.
export const livePanic = () => post('/api/live/panic')

export const resumeLive = () => post('/api/live/resume')

// The supported answer to a send that timed out: ask the broker what became of it. Never re-send.
export const recoverLiveOrder = (correlationId: string) =>
  post(`/api/live/recover?correlation_id=${encodeURIComponent(correlationId)}`)

// --- Alerts -----------------------------------------------------------------------------------
// One feed for two kinds: price levels you armed, and what the broker did (fills, rejections,
// positions going flat) written by the live mirror.
export const getAlertConditions = () =>
  fetch('/api/alerts/conditions').then(json<{ conditions: AlertConditionMeta[]; triggers: AlertTrigger[] }>)

export const updateAlert = (id: number, patch: Partial<AlertRequest> & { active?: boolean }) =>
  fetch(`/api/alerts/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  }).then(json<Alert>)

export const getAlerts = (params: { active?: boolean; kind?: string; limit?: number } = {}) => {
  const query = new URLSearchParams(queryEntries(params)).toString()
  return fetch(`/api/alerts${query ? `?${query}` : ''}`).then(json<Alert[]>)
}

/** What POST /api/alerts answers with - the new id, plus whether the level is already true so
 *  the UI can say the alert will fire on the next sweep rather than "some time". */
export type AlertCreated = { id: number; current_price: number | null; already_true: boolean }

export const createAlert = (payload: AlertRequest) => post('/api/alerts', payload) as Promise<AlertCreated>

export const acknowledgeAlerts = (ids?: number[]) => post('/api/alerts/acknowledge', ids ?? null)

export const deleteAlert = (id: number) => fetch(`/api/alerts/${id}`, { method: 'DELETE' }).then(liveJson)

// --- dashboards: panels over the app's data, arranged by the user ---------------------------------

export type PanelType =
  | 'timeseries'
  | 'stat'
  | 'table'
  | 'bar'
  | 'pie'
  | 'heatmap'
  | 'treemap'
  | 'health'
  | 'notifications'
export type PanelShape = 'rows' | 'timeseries' | 'aggregate' | 'stat' | 'heatmap' | 'treemap'
export type PanelOp = 'eq' | 'ne' | 'gt' | 'gte' | 'lt' | 'lte' | 'contains' | 'in' | 'set'
export type PanelFilter = { field: string; op: PanelOp; value: string }

/** What a panel asks its source for - see app/services/dashboard_query.py. */
export type PanelQuery = {
  source: string
  params: Record<string, string>
  shape?: PanelShape
  filters?: PanelFilter[]
  /** The numeric field to plot or aggregate; empty counts rows. */
  value?: string | null
  group_by?: string | null
  /** A treemap tile's area; empty = equal tiles. */
  size?: string | null
  agg?: 'last' | 'first' | 'avg' | 'sum' | 'min' | 'max' | 'count'
  bucket?: 'run' | 'hour' | 'day' | 'week' | 'month' | 'all'
  sort?: 'desc' | 'asc'
  limit?: number
}

export type PanelOptions = {
  unit?: string
  decimals?: number
  tone?: 'bad' | 'good'
  /** A treemap's colour scale: ± this value is full colour; empty = the largest value. */
  scale?: number
}

export type DashboardPanel = {
  id: string
  type: PanelType
  title: string
  query: PanelQuery
  options: PanelOptions
  /** On a 12-column grid. */
  layout: { x: number; y: number; w: number; h: number }
}

/** A dashboard-wide dropdown, e.g. $symbol, filled from one field of a source. */
export type DashboardVariable = {
  name: string
  label: string
  query: { source: string; params: Record<string, string> }
  field: string
  default?: string
}

export type DashboardSettings = { from: string; to: string; refresh: number }

export type Dashboard = {
  id: string
  name: string
  description: string | null
  panels: DashboardPanel[]
  variables: DashboardVariable[]
  settings: DashboardSettings
  created_at: string
  updated_at: string
}

export type DashboardSummary = {
  id: string
  name: string
  description: string | null
  panel_count: number
  created_at: string
  updated_at: string
}

export type DashboardSource = {
  id: string
  label: string
  description: string
  time_field: string
  /** A snapshot (today's movers, latest closes) ignores the time range. */
  snapshot: boolean
  params: { name: string; label: string; required: boolean }[]
}

export type FieldInfo = { name: string; type: 'number' | 'text' | 'time' }
export type ShapedRows = { rows: Record<string, unknown>[]; columns: FieldInfo[]; total: number }
export type ShapedSeries = { series: { key: string; points: { time: string; value: number }[] }[] }
export type ShapedAggregate = { items: { key: string; value: number; count: number }[]; total: number }
export type ShapedStat = {
  value: number | null
  previous: number | null
  change: number | null
  at: string | null
  spark: { time: string; value: number }[]
}
export type ShapedHeatmap = { x: string[]; y: string[]; cells: { x: string; y: string; value: number }[] }
export type ShapedTreemap = {
  items: { key: string; size: number; color: number | null; count: number }[]
  color_max: number | null
}

/** The "All" choice of a variable - a filter on it drops out rather than matching nothing. */
export const DASHBOARD_ALL = '__all__'

export type PanelRequest = {
  query: PanelQuery
  variables: Record<string, string>
  time_from: string | null
  time_to: string | null
}

const dashboardPost = <T>(url: string, body: unknown) =>
  fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).then(json<T>)

export const getDashboards = () => fetch('/api/dashboards').then(json<DashboardSummary[]>)

export const getDashboard = (id: string) => fetch(`/api/dashboards/${id}`).then(json<Dashboard>)

/** A pin on the home page's board: a whole dashboard (`panel_id` null) or one panel of it. A reference,
 *  not a copy - editing the panel in its dashboard changes it on home too. */
export type HomePin = {
  id: string
  dashboard_id: string
  panel_id: string | null
  layout: { x: number; y: number; w: number; h: number }
}
export type HomeBoard = { items: HomePin[] }

export const getHomeBoard = () => fetch('/api/home-board').then(json<HomeBoard>)

export const saveHomeBoard = (board: HomeBoard) =>
  fetch('/api/home-board', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(board),
  }).then(json<HomeBoard>)

export type DashboardInput = Pick<Dashboard, 'name' | 'description' | 'panels' | 'variables' | 'settings'>

export const saveDashboard = (id: string, body: DashboardInput) =>
  fetch(`/api/dashboards/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).then(json<Dashboard>)

export const createDashboard = (body: DashboardInput) => dashboardPost<Dashboard>('/api/dashboards', body)

export const deleteDashboard = (id: string) => fetch(`/api/dashboards/${id}`, { method: 'DELETE' }).then(json)

export const getDashboardSources = () =>
  fetch('/api/dashboards/sources').then(
    json<{ sources: DashboardSource[]; panel_types: PanelType[]; shapes: Record<PanelType, PanelShape> }>,
  )

export const getDashboardParams = (source: string, params: Record<string, string>) =>
  dashboardPost<Record<string, { value: string; label: string }[]>>('/api/dashboards/params', {
    source,
    params,
  })

export const getDashboardFields = (request: PanelRequest) =>
  dashboardPost<FieldInfo[]>('/api/dashboards/fields', request)

export const getDashboardValues = (request: PanelRequest & { field: string }) =>
  dashboardPost<string[]>('/api/dashboards/values', request)

export const queryPanel = <T>(request: PanelRequest) => dashboardPost<T>('/api/dashboards/query', request)

export const drillPanel = (request: PanelRequest & { point: { group?: string; bucket?: string } }) =>
  dashboardPost<ShapedRows>('/api/dashboards/drill', request)

export const getDashboardTemplates = () =>
  fetch('/api/dashboards/templates').then(
    json<{ id: string; name: string; description: string; category: 'Trading' | 'Market' | 'Workflows' }[]>,
  )

export const createDashboardFromTemplate = (templateId: string) =>
  dashboardPost<Dashboard>(`/api/dashboards/templates/${templateId}`, {})

export const createDashboardFromWorkflow = (workflowId: string) =>
  dashboardPost<Dashboard>(`/api/dashboards/from-workflow/${workflowId}`, {})

// --- C++ trading engine (~/Coding/hft) - app/routers/engine.py -------------------------------------
// Backtest, paper and live runs share one shape: the engine's own report JSON. Times are
// IST-shifted epoch seconds, as on every chart endpoint.

export type EngineStrategy = { name: string; params: Record<string, number> }

export type EngineSummary = {
  net: number
  gross: number
  costs: number
  trades: number
  win_rate: number
  avg_win: number
  avg_loss: number
  max_dd: number
  sharpe: number
  days: number
  from: number
  to: number
  /** calibration metrics - on runs made after they were added */
  profit_factor?: number
  expectancy?: number
  avg_hold_min?: number
  trades_per_day?: number
  ret_dd?: number
}

export type EngineRunRow = {
  id: string
  source: 'backtest' | 'paper' | 'live'
  created: string
  strategy: string
  params: Record<string, number>
  symbols: string[]
  interval: string
  summary: EngineSummary
  /** backtests only: the sweep this run belongs to, and which params that sweep varied */
  batch?: string
  varied?: string[]
  label?: string | null
  /** paper/live only */
  halted?: boolean
  /** backtests made with a history range (older ones used the newest 30k bars) */
  history?: EngineHistory
  coverage?: EngineCoverage
  skipped?: EngineSkipped
  /** backtests made after the run page existed: the background job that ran it (null = run now),
   *  how the engine was called, the exact request (re-runnable as-is), and Compound sizing */
  job?: number | null
  engine?: { cmd: string; build: string | null; ms: number }
  request?: EngineBacktestRequest
  sizing?: EngineSizing
  /** Dhan's charges plus this much slippage a side; null/absent = the flat cost_bps */
  slippage_bps?: number | null
  /** playground runs: the import's name, and a short id of the code it ran (reruns share it) */
  collection?: string | null
  code?: string
  /** saved from the run page, into the run's own file */
  note?: string | null
  tags?: string[]
}

/** [symbol, entry time, exit time, signed qty, entry px, exit px, gross pnl, its cost]. The cost is there
 *  once charged at Dhan's rates; older runs and the VM's reports book one flat rate instead. */
export type EngineTrade = [string, number, number, number, number, number, number, number?]

export type EngineRun = EngineRunRow & {
  equity: [number, number][]
  daily: [number, number][]
  by_symbol: Record<string, { pnl: number; trades: number }>
  trades: EngineTrade[]
  /** the Autopilot day this run belongs to */
  autopilot?: { id: number; name: string; day: string; summary: string | null } | null
  /** made in the Python playground: the code it ran and what it printed, by day (IST midnight) */
  playground?: PlaygroundRunInfo
  /** made in the Simulator: the settings that make it again */
  simulator?: SimRunRow['settings']
}

export type PlaygroundScript = {
  name: string
  files: Record<string, string>
  requirements: string
  vars: Record<string, string>
}
export type PlaygroundRunInfo = Omit<PlaygroundScript, 'name'> & {
  script: string
  /** the stocks asked for (run.symbols has only those with bars) */
  symbols?: string[]
  days: number
  /** Dhan calls the playground couldn't answer */
  refused: string[]
  /** trades Dhan's 15:20 square-off closed */
  squared_off: number
  logs: Record<string, string>
}
export type PlaygroundCodeError = {
  message: string
  traceback: string
  file: string | null
  line: number | null
  day: number
  log: string
}
export type PlaygroundEvent =
  | { type: 'start' }
  | { type: 'day'; day: number; of: number }
  | { type: 'done'; run: EngineRunRow }
  | ({ type: 'error' } & PlaygroundCodeError)
  | { type: 'failed'; message: string }

export const getPlaygroundScripts = () => fetch('/api/playground/scripts').then(json<string[]>)
export const getPlaygroundScript = (name: string) =>
  fetch(`/api/playground/scripts/${encodeURIComponent(name)}`).then(json<PlaygroundScript>)
export const savePlaygroundScript = (s: PlaygroundScript) =>
  fetch(`/api/playground/scripts/${encodeURIComponent(s.name)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ files: s.files, requirements: s.requirements, vars: s.vars }),
  }).then(json<PlaygroundScript>)
export const copyPlaygroundScript = (from: string, name: string) =>
  fetch(`/api/playground/scripts/${encodeURIComponent(from)}/copy`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  }).then(json<PlaygroundScript>)
/** Dhan's security id per stock, null when it isn't an NSE cash stock */
/** Where a script's morning Dhan Cloud bundle takes its stocks from, and when it's made (IST). */
export type PlaygroundBundleSetup = {
  source: 'autopilot' | 'watchlist' | 'scan' | 'symbols'
  autopilot_id?: number | null
  watchlists?: string[]
  scan_id?: number | null
  marks?: ('A' | 'B' | 'C')[]
  symbols?: string[]
  at: string
}
/** One morning's bundle (app/services/playground_bundle.py): made, failed (`error`) or not yet (`pending`). */
export type PlaygroundBundle = {
  script: string
  day: string
  made?: string
  manual?: boolean
  pending?: string
  error?: string
  source?: string
  symbols?: string[]
  ids?: Record<string, string | null>
  files?: Record<string, string>
  requirements?: string
  vars?: Record<string, string>
  tested?: boolean | null
  note?: string | null
  changes?: {
    since: string
    added: string[]
    removed: string[]
    files: string[]
    vars: string[]
    requirements: boolean
  } | null
}
const pgSend = <T>(url: string, method: string, body?: unknown) =>
  fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).then(json<T>)
export const getPlaygroundBundleSetup = (name: string) =>
  fetch(`/api/playground/scripts/${encodeURIComponent(name)}/bundle-setup`).then(
    json<PlaygroundBundleSetup | null>,
  )
export const savePlaygroundBundleSetup = (name: string, setup: PlaygroundBundleSetup | null) =>
  pgSend<PlaygroundBundleSetup | null>(
    `/api/playground/scripts/${encodeURIComponent(name)}/bundle-setup`,
    'PUT',
    setup ?? undefined,
  )
export const makePlaygroundBundle = (name: string) =>
  pgSend<PlaygroundBundle>(`/api/playground/scripts/${encodeURIComponent(name)}/bundle`, 'POST')
export const getTodaysBundles = () => fetch('/api/playground/bundles/today').then(json<PlaygroundBundle[]>)

export const getPlaygroundIds = (symbols: string[]) =>
  fetch('/api/playground/ids', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(symbols),
  }).then(json<Record<string, string | null>>)

/** Runs the saved script, streaming `day` events; resolves with the last event (done, error or
 *  failed). `signal` aborts it, which kills the run on the server. */
export async function runPlayground(
  req: {
    script: string
    symbols: string[]
    days: number
    slippage_bps: number
    params?: Record<string, number>
    label?: string
    batch?: string
    collection?: string
  },
  onDay: (day: number, of: number) => void,
  signal?: AbortSignal,
) {
  const res = await fetch('/api/playground/run', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(req),
    signal,
  })
  if (!res.ok || !res.body) return json<never>(res)
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) throw new Error('The run stopped before it finished - check the backend log')
    buffer += value
    const lines = buffer.split('\n')
    buffer = lines.pop()!
    for (const line of lines) {
      if (!line) continue
      const e = JSON.parse(line) as PlaygroundEvent
      if (e.type === 'day') onDay(e.day, e.of)
      else if (e.type !== 'start') return e
    }
  }
}

export type EngineSettings = {
  name: string
  engine_dir: string
  vps: string
  vps_reports: string
  built: boolean
}

/** One stock's trading days with bars, out of those the range should have; nothing known until cached. */
export type BarsCoverage =
  | { symbol: string; cached: false }
  | {
      symbol: string
      cached: true
      have: number
      expected: number
      missing: number
      from: string | null
      to: string | null
    }

export const getEngineCoverage = (body: { symbols: string[]; range: BarRange; days: number | null }) =>
  fetch('/api/engine/coverage', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).then(json<BarsCoverage[]>)
export const refetchBars = (symbol: string) =>
  fetch(`/api/engine/refetch/${encodeURIComponent(symbol)}`, { method: 'POST' }).then(
    json<{ symbol: string; added: number }>,
  )

export const getEngineStrategies = () => fetch('/api/engine/strategies').then(json<EngineStrategy[]>)

export const getEngineRuns = () => fetch('/api/engine/runs').then(json<EngineRunRow[]>)

/** Simulator runs (sim-…) are kept apart from the engine's, but open on the same page. */
export const getEngineRun = (id: string) =>
  fetch(`/api/${id.startsWith('sim-') ? 'simulator' : 'engine'}/runs/${encodeURIComponent(id)}`).then(
    json<EngineRun>,
  )

// --- Simulator (app/routers/simulator.py): strategies against a pretend Dhan, one run at a time ---

/** simulator/moods.json: how a stock behaves for a stretch. simulator/days.json: a scripted whole day. */
export type SimMood = string
/** Multipliers on the usual market, 1 = as usual; `up` is the chance a move goes up */
export type SimTune = {
  move: number
  trend: number
  volume: number
  gap: number
  together: number
  length: number
  up: number
  /** the mix of moods, null = the usual one */
  chances: Record<SimMood, number> | null
}
export type SimRequest = {
  strategies: string[]
  source: 'sim' | 'past'
  days: number
  seed: number
  /** one mood all day, a scripted day, or null for a mix */
  mood: SimMood | null
  tune: SimTune
  start: string | null
  end: string | null
  capital: number
  trouble: 'none' | 'some' | 'lots'
  /** times real time; 0 = as fast as it goes */
  speed: number
}
export type SimSetup = {
  strategies: string[]
  stocks: { symbol: string; size: 'large' | 'mid' | 'small'; sector: string }[]
  /** every mood, with its usual chance in the mix */
  chances: Record<SimMood, number>
  /** the scripted days */
  days: string[]
}
/** [time (IST-shifted seconds), open, high, low, close, volume] */
export type SimBar = [number, number, number, number, number, number]
export type SimStock = SimSetup['stocks'][number] & {
  /** yesterday's close */
  prev: number | null
  price: number | null
  bars: SimBar[]
  /** [from, to, mood] in minutes after 09:15, up to now only; empty for past days */
  moods: [number, number, SimMood][]
}
export type SimPosition = {
  symbol: string
  qty: number
  avg: number
  price: number
  since: number
  gross: number
  cost: number
}
export type SimStrategy = {
  name: string
  /** after costs: the whole run, and today alone */
  net: number
  day_net: number
  costs: number
  used: number
  buying_power: number
  max_loss: number | null
  positions: SimPosition[]
  trades: EngineTrade[]
  equity: [number, number][]
  log: string[]
  error: { message: string; file?: string | null; line?: number | null } | null
  /** [reason, how often], commonest first */
  refused: [string, number][]
  refused_count: number
}
export type SimState = {
  status: 'starting' | 'running' | 'finished' | 'stopped' | 'failed'
  settings: SimRequest
  error: string | null
  stocks: SimStock[]
  strategies: SimStrategy[]
  /** strategy -> its saved run's id, once over */
  runs: Record<string, string>
  now?: number
  day?: string
  day_no?: number
  speed?: number
  paused?: boolean
}
export type SimRunRow = {
  id: string
  created: string
  strategy: string
  summary: EngineSummary
  error: boolean
  settings: Partial<Omit<SimRequest, 'tune'>> & {
    tune?: Partial<SimTune> | null
    reject?: number
    errors?: number
    replay?: string[] | null
  }
}

export const getSimSetup = () => fetch('/api/simulator/setup').then(json<SimSetup>)
export const getSimState = () => fetch('/api/simulator/state').then(json<SimState | null>)
export const getSimRuns = () => fetch('/api/simulator/runs').then(json<SimRunRow[]>)
export const startSim = (req: SimRequest) => pgSend<SimState>('/api/simulator/start', 'POST', req)
export const controlSim = (c: { speed?: number; paused?: boolean; stop?: boolean }) =>
  pgSend<{ ok: true }>('/api/simulator/control', 'POST', c)

// --- Algos (app/routers/algos.py): the engine's strategies on this machine, pretend money only ---

export type AlgoStart = {
  symbols: string[]
  interval: '1m' | '5m' | '15m' | '1H'
  params: Record<string, number>
  max_loss: number
  max_qty: number
  max_orders: number
}
/** The engine's own status file, rewritten every second. Times are IST-shifted seconds. */
export type AlgoLive = {
  t: number
  done: boolean
  halted: boolean
  why: string
  paused: boolean
  /** when the last price came, 0 before the first */
  quoted: number
  pnl: number
  costs: number
  orders: number
  /** [symbol, signed qty, average price, last price, since (0 = not known), stop, target (0 = none; newer engines)] */
  positions: [string, number, number, number, number, number?, number?][]
  /** [symbol, in, out, signed qty, price in, price out, gross P&L] */
  trades: [string, number, number, number, number, number, number][]
}
export type Algo = {
  strategy: string
  defaults: Record<string, number>
  status: 'off' | 'preparing' | 'running' | 'stopping' | 'done' | 'crashed'
  step: string | null
  error: string | null
  settings: (AlgoStart & { day: string }) | null
  live: AlgoLive | null
  log: string[]
  pausing: boolean
  /** starts by itself every trading day at 09:05 with its last settings */
  auto: boolean
  /** crash restarts today, and whether it gave up after the third */
  restarts: number
  gave_up: boolean
  free: boolean // on the free quotes, a few seconds behind (no valid Dhan login when it started)
  /** stop and target set from the phone, per held symbol */
  levels: Record<string, { stop: number | null; target: number | null }>
}
export type AlgosState = {
  now: number
  open: boolean
  /** why nothing can be started right now */
  closed: string | null
  token: { set: boolean; until: string | null }
  battery: { percent: number; plugged: boolean } | null
  /** why the next auto start would fail (an expiring Dhan login), or null */
  auto_warning: string | null
  /** the day's caffeinate is keeping the laptop awake */
  awake: boolean
  /** today's own actions and the scheduler's, for Activity. t is IST-shifted seconds */
  actions: { t: number; who: 'you' | 'auto'; what: string }[]
  algos: Algo[]
}
export const getAlgos = () => fetch('/api/algos').then(json<AlgosState>)
const algoPost = (strategy: string, what: string, body?: unknown) =>
  pgSend<AlgosState>(`/api/algos/${encodeURIComponent(strategy)}/${what}`, 'POST', body)
export const startAlgo = (strategy: string, req: AlgoStart) => algoPost(strategy, 'start', req)
export const pauseAlgo = (strategy: string, paused: boolean) => algoPost(strategy, 'pause', { paused })
export const stopAlgo = (strategy: string) => algoPost(strategy, 'stop')
export const autoAlgo = (strategy: string, on: boolean) => algoPost(strategy, 'auto', { on })
export const setAlgoLevels = (strategy: string, symbol: string, stop: number | null, target: number | null) =>
  algoPost(strategy, 'levels', { symbol, stop, target })
export type AlgoBar = { t: number; o: number; h: number; l: number; c: number; v: number }
export const getAlgoBars = (symbol: string, interval: string) =>
  fetch(`/api/algos/bars?symbol=${encodeURIComponent(symbol)}&interval=${interval}`).then(
    json<{ bars: AlgoBar[] }>,
  )
export type PastTrade = {
  algo: string
  day: string
  sym: string
  at: number
  out: number
  qty: number
  pin: number
  pout: number
  pnl: number
}
export const getAlgoHistory = (days: number) =>
  fetch(`/api/algos/history?days=${days}`).then(json<{ trades: PastTrade[] }>)
// every running one at once, and the laptop itself (Phone.tsx)
export const pauseAlgos = (paused: boolean) => pgSend<AlgosState>('/api/algos/pause', 'POST', { paused })
export const stopAlgos = () => pgSend<AlgosState>('/api/algos/stop', 'POST')
export const sleepLaptop = () => pgSend<AlgosState>('/api/algos/sleep', 'POST')

export const runEngineBacktest = (req: EngineBacktestRequest) =>
  fetch('/api/engine/backtest', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(req),
  }).then(json<{ batch: string; runs: EngineRunRow[]; skipped: EngineSkipped }>)

export const saveEngineRunNotes = (id: string, note: string | null, tags: string[]) =>
  fetch(`/api/engine/runs/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ note, tags }),
  }).then(json<{ note: string | null; tags: string[] }>)

export const deleteEngineRun = (id: string) =>
  fetch(`/api/engine/runs/${encodeURIComponent(id)}`, { method: 'DELETE' }).then(json)

export const deleteEngineBatch = (batch: string) =>
  fetch(`/api/engine/batches/${encodeURIComponent(batch)}`, { method: 'DELETE' }).then(
    json<{ deleted: number }>,
  )

export const getEngineSettings = () => fetch('/api/engine/settings').then(json<EngineSettings>)

export const updateEngineSettings = (settings: EngineSettingsRequest) =>
  fetch('/api/engine/settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(settings),
  }).then(json<EngineSettings>)

export const syncEngineLive = () =>
  fetch('/api/engine/live/sync', { method: 'POST' }).then(json<{ reports: number }>)

/** One parameter set of a sweep: its summary and a ~40-point equity sparkline, not its trades. */
export type EngineSweepRun = {
  params: Record<string, number>
  /** oat: the param this run varies, "" for the base run. grid: always "". */
  axis: string
  summary: EngineSummary
  spark: number[]
}

export type EngineSweepRow = {
  id: string
  created: string
  label: string | null
  strategy: string
  mode: 'oat' | 'grid'
  symbols: string[]
  interval: string
  cost_bps: number
  slippage_bps?: number | null
  /** every param's value in the base run (oat) / its fixed value (grid) */
  base: Record<string, number>
  /** the swept params and their values */
  axes: Record<string, number[]>
  count: number
  best: { params: Record<string, number>; summary: EngineSummary } | null
  history?: EngineHistory
  coverage?: EngineCoverage
  skipped?: EngineSkipped
}

export type EngineSweep = Omit<EngineSweepRow, 'count' | 'best'> & { runs: EngineSweepRun[] }

export const runEngineSweep = (req: EngineSweepRequest) =>
  fetch('/api/engine/sweep', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(req),
  }).then(json<EngineSweep>)

export const getEngineSweeps = () => fetch('/api/engine/sweeps').then(json<EngineSweepRow[]>)

export const getEngineSweep = (id: string) =>
  fetch(`/api/engine/sweeps/${encodeURIComponent(id)}`).then(json<EngineSweep>)

export const deleteEngineSweep = (id: string) =>
  fetch(`/api/engine/sweeps/${encodeURIComponent(id)}`, { method: 'DELETE' }).then(json)

/** Summary of stitched out-of-sample windows (app/core/autotune.py `summarize`): the engine's own
 *  fields, computed over several windows joined. */
export type EngineAutotuneSummary = Pick<
  EngineSummary,
  'net' | 'gross' | 'costs' | 'trades' | 'win_rate' | 'avg_win' | 'avg_loss' | 'max_dd' | 'sharpe' | 'days'
> &
  Required<Pick<EngineSummary, 'profit_factor' | 'expectancy' | 'ret_dd'>>

/** One walk-forward window: what was picked on its train sessions and how that did on its test ones. */
export type EngineAutotuneWindow = {
  train: [string, string]
  test: [string, string]
  /** every param of the pick, or null: no cell scored above zero, so the window was sat out */
  chosen: Record<string, number> | null
  switched: boolean
  cells: number
  eligible: number
  is: EngineSummary | null
  oos: EngineSummary | null
  baseline: EngineSummary
  /** the test window's first/last bar (IST-shifted epoch) - reports from before these lack them */
  start?: number
  end?: number
  /** where the pick finished among every cell on this window's unseen bars (1 = best), of how many */
  rank?: number | null
  of?: number
  /** the cell that did best on this window - what the tuner would have picked with hindsight */
  best?: { params: Record<string, number>; net: number } | null
}

/** One grid cell as if traded, unchanged, in every test window (hindsight - no walk could have
 *  known it), with how often the tuner actually picked it. Swept params only. */
export type EngineAutotuneCell = {
  params: Record<string, number>
  net: number
  trades: number
  win_rate: number
  profit_factor: number
  expectancy: number
  windows: number
  positive_windows: number
  picked: number
  /** mean in-sample net per window */
  is_net: number
}

export type EngineAutotuneStats = {
  windows: number
  traded_windows: number
  sat_out: number
  switches: number
  /** OOS net per session / in-sample net per session; null when in-sample never made money */
  wfe: number | null
  beats_baseline: boolean
  /** share of consecutive picks within one grid step of each other */
  stability: number | null
  /** deflated Sharpe: probability the OOS Sharpe is real after `trials` tries per window */
  dsr: number | null
  trials: number
}

export type EngineAutotuneRow = {
  id: string
  /** the multi-stock run this report came from - every stock of one run shares it */
  batch?: string
  created: string
  strategy: string
  symbol: string
  interval: string
  params: Record<string, string>
  /** the baseline's params: strategy defaults + the fixed values + cost */
  defaults: Record<string, number>
  axes: Record<string, number[]>
  train: number
  test: number
  /** the range walked; a number (sessions) on reports made before ranges */
  history: EngineHistory | number
  coverage?: StockCoverage
  min_trades: number
  margin: number
  cost_bps: number
  slippage_bps?: number | null
  sessions: [string, string]
  stats: EngineAutotuneStats
  oos: EngineAutotuneSummary
  baseline: EngineAutotuneSummary
  /** the best cell with hindsight (reports from before cells were kept have none) */
  best_cell?: EngineAutotuneCell | null
  /** the background job that walked it (null = run now); newer reports only */
  job?: number | null
  /** the engine's compounding args, e.g. ["sizing=1", "capital=100000"]; null = fixed qty */
  sizing?: string[] | null
}

type Stitched = {
  summary: EngineAutotuneSummary
  equity: [number, number][]
  daily: [number, number][]
  /** every executed trade, out-of-sample, oldest first */
  trades?: EngineTrade[]
}

export type EngineAutotuneReport = Omit<EngineAutotuneRow, 'oos' | 'baseline' | 'best_cell'> & {
  windows: EngineAutotuneWindow[]
  /** every cell, best out-of-sample net first */
  cells?: EngineAutotuneCell[]
  oos: Stitched
  baseline: Stitched
  /** cumulative in-sample net per session of each pick, carried over its test sessions: the promise */
  promised: [number, number][]
}

/** One walk-forward per stock; `errors` are the stocks that couldn't be walked (the rest still ran). */
export type EngineAutotuneEvent =
  | { type: 'start'; batch: string; symbols: number }
  | { type: 'report'; report: EngineAutotuneRow }
  | { type: 'error'; symbol: string; error: string }
  | { type: 'done'; batch: string }

/** Streams the walk (NDJSON, one event a line) into `onEvent` as each stock finishes; resolves on
 *  `done`. A refused request throws like any other call; a stream cut short throws too. */
export async function runEngineAutotune(
  req: EngineAutotuneRequest,
  onEvent: (e: EngineAutotuneEvent) => void,
) {
  const res = await fetch('/api/engine/autotune', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(req),
  })
  if (!res.ok || !res.body) return json(res)
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) throw new Error('The walk stopped before it finished - check the backend log')
    buffer += value
    const lines = buffer.split('\n')
    buffer = lines.pop()!
    for (const line of lines) {
      if (!line) continue
      const e = JSON.parse(line) as EngineAutotuneEvent
      onEvent(e)
      if (e.type === 'done') return
    }
  }
}

export const getEngineAutotunes = () => fetch('/api/engine/autotune').then(json<EngineAutotuneRow[]>)

export const getEngineAutotune = (id: string) =>
  fetch(`/api/engine/autotune/${encodeURIComponent(id)}`).then(json<EngineAutotuneReport>)

export const deleteEngineAutotuneBatch = (batch: string) =>
  fetch(`/api/engine/autotune/batches/${encodeURIComponent(batch)}`, { method: 'DELETE' }).then(
    json<{ deleted: number }>,
  )

export const deleteEngineAutotune = (id: string) =>
  fetch(`/api/engine/autotune/${encodeURIComponent(id)}`, { method: 'DELETE' }).then(json)

// --- engine background queue (app/services/engine_jobs.py) ----------------------------------------
// "Run in background" queues exactly what "Run now" sends; a job only points at the runs it made.

export type EngineJobKind = 'backtest' | 'sweep' | 'autotune'
export type EngineJobStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled' | 'interrupted'
export type EngineJob = {
  id: number
  kind: EngineJobKind
  request: EngineBacktestRequest | EngineSweepRequest | EngineAutotuneRequest
  label: string | null
  status: EngineJobStatus
  priority: number
  cancel: boolean
  progress: { done: number; total: number } | null
  result: {
    batch?: string
    ids?: string[]
    sweep?: string
    skipped?: EngineSkipped
    errors?: { symbol: string; error: string }[]
  } | null
  error: string | null
  created_at: string
  started_at: string | null
  finished_at: string | null
}

const jobPost = <T>(url: string, body?: unknown, method = 'POST') =>
  fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).then(json<T>)

export const queueEngineJob = (
  kind: EngineJobKind,
  request: EngineBacktestRequest | EngineSweepRequest | EngineAutotuneRequest,
  priority = 0,
) => jobPost<EngineJob>('/api/engine/jobs', { kind, request, priority })

export const getEngineJobs = () => fetch('/api/engine/jobs').then(json<EngineJob[]>)
export const cancelEngineJob = (id: number) => jobPost<EngineJob>(`/api/engine/jobs/${id}/cancel`)
export const retryEngineJob = (id: number) => jobPost<EngineJob>(`/api/engine/jobs/${id}/retry`)
export const setEngineJobPriority = (id: number, priority: number) =>
  jobPost<EngineJob>(`/api/engine/jobs/${id}`, { priority }, 'PATCH')
export const deleteEngineJob = (id: number) => jobPost(`/api/engine/jobs/${id}`, undefined, 'DELETE')
export const getEngineJobsConfig = () =>
  fetch('/api/engine/jobs/config').then(json<{ workers: number; max: number }>)
export const setEngineJobsConfig = (workers: number) =>
  jobPost<{ workers: number; max: number }>('/api/engine/jobs/config', { workers }, 'PUT')

// --- chart scans (app/routers/scans.py) ------------------------------------------------------------
// A list of stocks flipped through in the chart modal's slideshow, each marked A/B/C as it goes.

export type ScanPriority = 'A' | 'B' | 'C'
export type ScanMark = {
  symbol: string
  priority: ScanPriority | null
  note: string | null
  price: number | null
  marked_at: string
}
export type Scan = {
  id: number
  name: string
  source: string
  symbols: string[]
  position: number
  created_at: string
  finished_at: string | null
  marks: ScanMark[]
}
export type ScanRow = Omit<Scan, 'marks'> & { a: number; b: number; c: number }

const scanSend = <T>(url: string, method: string, body?: unknown) =>
  fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).then(json<T>)

export const createScan = (name: string, source: string, symbols: string[]) =>
  scanSend<Scan>('/api/scans', 'POST', { name, source, symbols })
export const getScans = () => fetch('/api/scans').then(json<ScanRow[]>)
export const getScan = (id: number) => fetch(`/api/scans/${id}`).then(json<Scan>)
export const updateScan = (id: number, patch: { position?: number; finished?: boolean }) =>
  scanSend<Scan>(`/api/scans/${id}`, 'PATCH', patch)
export const markScan = (
  id: number,
  symbol: string,
  mark: { priority: ScanPriority | null; note?: string | null; price?: number | null },
) => scanSend<{ mark: ScanMark | null }>(`/api/scans/${id}/marks/${encodeURIComponent(symbol)}`, 'PUT', mark)
export const scanToWatchlist = (id: number, priorities: ScanPriority[], list_name: string) =>
  scanSend<{ list_name: string; added: number }>(`/api/scans/${id}/watchlist`, 'POST', {
    priorities,
    list_name,
  })
export const deleteScan = (id: number) => scanSend<{ ok: boolean }>(`/api/scans/${id}`, 'DELETE')

// --- Net worth + money goals (/finance). Shapes live in lib/goalMath.ts. ---
export type FinanceData = {
  items: FinItem[]
  snapshots: FinSnapshot[]
  goals: FinGoal[]
  cashflow: FinCashflow[]
  settings: FinSettings
}
export type FinItemInput = Pick<
  FinItem,
  'name' | 'kind' | 'asset_class' | 'is_liquid' | 'interest_pct' | 'archived'
>
export type FinGoalInput = Omit<FinGoal, 'id'>

const sendJson = (url: string, method: string, body?: unknown) =>
  fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).then(json)

export const getFinance = () => fetch('/api/finance').then(json<FinanceData>)
// Today's value of CAS items repriced from their last statement's units (app/core/fin_live.py).
export type FinLiveValue = {
  value: number
  statement_value: number
  priced: number
  count: number
  as_of: string | null
}
export const getFinanceLive = (fresh = false) =>
  fetch(`/api/finance/live${fresh ? '?fresh=true' : ''}`).then(json<{ items: Record<string, FinLiveValue> }>)
export const saveFinItem = (item: FinItemInput, id?: number) =>
  id ? sendJson(`/api/finance/items/${id}`, 'PUT', item) : sendJson('/api/finance/items', 'POST', item)
export const deleteFinItem = (id: number) => sendJson(`/api/finance/items/${id}`, 'DELETE')
export const saveMonthlyUpdate = (body: {
  snapshots: { item_id: number; as_of: string; value: number }[]
  cashflow?: FinCashflow | null
}) => sendJson('/api/finance/monthly-update', 'POST', body)
export const deleteFinSnapshot = (id: number) => sendJson(`/api/finance/snapshots/${id}`, 'DELETE')
export const deleteFinCashflow = (month: string) => sendJson(`/api/finance/cashflow/${month}`, 'DELETE')
export const saveFinGoal = (goal: FinGoalInput, id?: number) =>
  id ? sendJson(`/api/finance/goals/${id}`, 'PUT', goal) : sendJson('/api/finance/goals', 'POST', goal)
export const deleteFinGoal = (id: number) => sendJson(`/api/finance/goals/${id}`, 'DELETE')
export const saveFinSettings = (settings: FinSettings) => sendJson('/api/finance/settings', 'PUT', settings)
export type CasImportResult = {
  as_of: string
  file_type: string | null
  imported: { name: string; value: number; new: boolean }[]
  missing: string[]
  warnings: string[]
}
export const importCas = (file: File, password: string) => {
  const body = new FormData()
  body.append('file', file)
  body.append('password', password)
  return fetch('/api/finance/cas', { method: 'POST', body }).then(json<CasImportResult>)
}
export const linkTradeAccount = (accountId: number) =>
  sendJson(`/api/finance/link-trade-account/${accountId}`, 'POST') as Promise<{ id: number }>

// --- /options: index option chains from NSE's EOD F&O bhavcopy (app/routers/options.py) ----------

export type OptionUnderlying = 'NIFTY' | 'BANKNIFTY' | 'FINNIFTY'
export type OptionSide = {
  price: number | null
  change: number | null
  oi: number | null
  oi_change: number | null
  volume: number | null
  traded: boolean
  iv: number | null
  buildup: 'long_buildup' | 'short_buildup' | 'short_covering' | 'long_unwinding' | null
  delta?: number
  gamma?: number
  theta?: number
  vega?: number
}
export type OptionChain = {
  underlying: OptionUnderlying
  date: string
  rate: number
  expiry: string
  dte: number
  lot: number | null
  spot: number | null
  future: number | null
  forward: number | null
  forward_source: 'parity' | 'future' | 'carry' | null
  atm: number | null
  atm_iv: number | null
  straddle: number | null
  pcr_oi: number | null
  pcr_volume: number | null
  max_pain: number | null
  ce_oi: number
  pe_oi: number
  ce_volume: number
  pe_volume: number
  rows: { strike: number; ce: OptionSide | null; pe: OptionSide | null }[]
}
export type OptionsStatus = {
  days: string[]
  latest: string | null
  sync: { running: boolean; done: number; total: number; errors: number; last_error: string | null }
  underlyings: OptionUnderlying[]
  rate: number
}
export type OptionHistoryPoint = Pick<
  OptionChain,
  | 'spot'
  | 'future'
  | 'atm'
  | 'atm_iv'
  | 'straddle'
  | 'pcr_oi'
  | 'pcr_volume'
  | 'max_pain'
  | 'ce_oi'
  | 'pe_oi'
  | 'dte'
  | 'expiry'
> & { date: string }

const q = (params: Record<string, string | undefined>) =>
  new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => !!e[1])).toString()

export const getOptionsStatus = () => fetch('/api/options/status').then(json<OptionsStatus>)
export const getOptionUnderlyings = (date?: string) =>
  fetch(`/api/options/underlyings?${q({ date })}`).then(
    json<{
      date: string
      underlyings: {
        underlying: OptionUnderlying
        spot: number | null
        expiries: { expiry: string; dte: number; lot: number | null }[]
      }[]
    }>,
  )
export const getOptionChain = (u: OptionUnderlying, expiry?: string, date?: string) =>
  fetch(`/api/options/chain?${q({ u, expiry, date })}`).then(json<OptionChain>)
export const getOptionHistory = (u: OptionUnderlying, expiry?: string) =>
  fetch(`/api/options/history?${q({ u, expiry })}`).then(
    json<{ underlying: OptionUnderlying; expiry: string | null; points: OptionHistoryPoint[] }>,
  )
export const getOptionTerm = (u: OptionUnderlying, date?: string) =>
  fetch(`/api/options/term?${q({ u, date })}`).then(
    json<{
      underlying: OptionUnderlying
      date: string
      points: { expiry: string; dte: number; atm_iv: number }[]
    }>,
  )
export const getOptionsSettings = () =>
  fetch('/api/settings/options').then(json<{ risk_free_rate: number; default: number }>)
export const setOptionsSettings = (risk_free_rate: number) =>
  fetch('/api/settings/options', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ risk_free_rate }),
  }).then(json<{ risk_free_rate: number; default: number }>)

// /options?tab=datasets|backtest - open option history on request and the EOD strategy backtester
export type OptionDatasetFile = {
  underlying: 'NIFTY' | 'BANKNIFTY'
  year: number
  size: number | null
  installed: boolean
  installed_size: number | null
  stale: boolean
}
export type OptionDatasets = {
  repo: string
  page: string
  licence: string
  reachable: boolean
  files: OptionDatasetFile[]
  coverage: Record<string, { first: string; last: string } | null>
  job: { running: boolean; done: number; total: number; current: string | null; error: string | null }
  bhavcopy: { days: number; first: string | null; last: string | null }
}
export const getOptionDatasets = () => fetch('/api/options/datasets').then(json<OptionDatasets>)
export const downloadOptionDataset = (underlying: string, years: number[]) =>
  fetch('/api/options/datasets/download', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ underlying, years }),
  }).then(json<OptionDatasets['job']>)
export const deleteOptionDataset = (underlying: string, year: number) =>
  fetch(`/api/options/datasets/${underlying}/${year}`, { method: 'DELETE' }).then(json<OptionDatasets>)

export type BacktestLeg = { side: 'buy' | 'sell'; type: 'CE' | 'PE'; offset: number; lots: number }
export type OptionBacktestRequest = {
  underlying: OptionUnderlying
  source: 'rissin' | 'bhavcopy' | `custom:${string}`
  start?: string
  end?: string
  expiry: 'weekly' | 'monthly'
  entry_dte: number
  legs: BacktestLeg[]
  target_pct?: number | null
  stop_pct?: number | null
  max_days?: number | null
  slippage_pct: number
  cost_per_order: number
  min_volume: number
  lot: number
}
export type OptionBacktestTrade = {
  entry_date: string
  exit_date: string
  expiry: string
  reason: 'expiry' | 'stop' | 'target' | 'days'
  days: number
  underlying: number
  legs: (Omit<BacktestLeg, 'offset'> & { strike: number; entry: number; exit: number })[]
  premium: number
  points: number
  mae: number
  costs: number
  pnl: number
}
export type OptionBacktestResult = {
  underlying: OptionUnderlying
  source: string
  start: string
  end: string
  days: number
  seconds: number
  trades: OptionBacktestTrade[]
  skipped: Record<'no_entry' | 'no_strike' | 'illiquid' | 'incomplete', number>
  warnings: number
  summary: {
    trades: number
    wins: number
    win_rate: number | null
    avg_win: number | null
    avg_loss: number | null
    expectancy: number | null
    total: number
    max_drawdown: number
    best: number | null
    worst: number | null
    costs: number
    by_year: Record<string, number>
    equity: { date: string; equity: number; drawdown: number }[]
  }
}
export const runOptionBacktest = (body: OptionBacktestRequest) =>
  fetch('/api/options/backtest', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).then(json<OptionBacktestResult>)

// Custom dataset URLs (app/core/options_sources.py)
export type SourceFile = { path: string; url: string; size: number | null }
export type SourceMappingField =
  | 'date'
  | 'expiry'
  | 'strike'
  | 'option_type'
  | 'close'
  | 'settle'
  | 'volume'
  | 'oi'
  | 'underlying'
  | 'spot'
  | 'granularity'
export type SourceMapping = Partial<Record<SourceMappingField, string | null>>
export type ResolvedSource = {
  kind: 'huggingface' | 'zenodo' | 'github' | 'direct'
  name: string
  licence: string | null
  gated: boolean
  version: string | null
  files: SourceFile[]
  skipped: number
}
export type SourcePreview = {
  columns: string[]
  types: string[]
  rows: (string | null)[][]
  mapping: SourceMapping
}
export type CustomSource = {
  id: string
  name: string
  url: string
  kind: string | null
  licence: string | null
  version: string | null
  files: SourceFile[]
  mapping: SourceMapping
  underlying: OptionUnderlying | null
  enabled: boolean
  created: string
  synced: string | null
  report: { path: string; rows?: number; kept?: number; dropped?: number; error?: string }[] | null
  coverage?: Record<string, { first: string; last: string; days: number }>
  update: { checked: string; changed: string[]; gone: string[]; new_version: boolean } | null
  disk: number
  job: { running: boolean; done: number; total: number; current: string | null; error: string | null } | null
}
export type SourceDefinition = Pick<
  CustomSource,
  'name' | 'url' | 'kind' | 'licence' | 'version' | 'files' | 'mapping'
> & {
  underlying?: OptionUnderlying | null
}
const optionsSend = <T>(url: string, body?: unknown, method = 'POST') =>
  fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).then(json<T>)
export const resolveSource = (url: string) =>
  optionsSend<ResolvedSource>('/api/options/sources/resolve', { url })
export const previewSource = (file: SourceFile) =>
  optionsSend<SourcePreview>('/api/options/sources/preview', { file })
export const getSources = () => fetch('/api/options/sources').then(json<CustomSource[]>)
export const createSource = (d: SourceDefinition) => optionsSend<CustomSource>('/api/options/sources', d)
export const patchSource = (
  id: string,
  d: Partial<Pick<CustomSource, 'name' | 'enabled' | 'mapping' | 'underlying'>>,
) => optionsSend<CustomSource>(`/api/options/sources/${id}`, d, 'PATCH')
export const checkSource = (id: string) =>
  optionsSend<NonNullable<CustomSource['update']>>(`/api/options/sources/${id}/check`)
export const syncSource = (id: string) => optionsSend<CustomSource['job']>(`/api/options/sources/${id}/sync`)
export const deleteSource = (id: string) =>
  optionsSend<CustomSource[]>(`/api/options/sources/${id}`, undefined, 'DELETE')

// --- Autopilot (/autopilot) ----------------------------------------------------------------------
// A screener.in screen -> an engine strategy -> a daily summary. Backend: app/routers/autopilot.py.

export type AutopilotMode = 'backtest' | 'paper' | 'live'

export type AutopilotConfig = {
  name: string
  /** where the day's stocks come from: a screener.in screen, or watchlists plus hand-picked stocks */
  source: 'screen' | 'watchlist'
  screen_url: string
  /** any number of the app's watchlists, merged in this order */
  watchlists: string[]
  /** hand-picked NSE symbols, added after the lists */
  symbols: string[]
  /** a config saved when the source was one list; read as `watchlists: [watchlist]` */
  watchlist?: string
  universe: {
    max: number
    rank: 'screen' | 'turnover'
    min_turnover_cr: number
    price_min: number
    price_max: number
  }
  strategy: string
  interval: string
  params: Record<string, number>
  /** extra loss a side on top of Dhan's charges; missing on configs saved before it existed */
  slippage_bps: number
  risk: {
    capital: number
    max_positions: number
    max_loss_day: number
    max_qty: number
    auto_pause_dd: number
  }
  schedule: { pick: string; summary: string }
  notify: { telegram: 'summary' | 'failures' | 'off' }
  mode: AutopilotMode
}

export type AutopilotStock = {
  symbol: string
  name: string | null
  rank: number
  turnover_cr: number | null
  close: number | null
  security_id: string | null
  note: string | null
}

export type AutopilotDrop = { symbol: string; reason: string }

export type AutopilotStepName = 'pick' | 'check' | 'handover' | 'collect' | 'backtest' | 'summary'
export type AutopilotStep = {
  status: 'running' | 'ok' | 'skipped' | 'failed'
  at: string
  note: string | null
}

export type AutopilotNumbers = {
  net: number
  trades: number
  wins: number
  worst: number
  costs: number
  profit_factor: number | null
}

export type AutopilotRegime = {
  trend: 'up' | 'down' | 'flat' | null
  vol: 'low' | 'normal' | 'high' | null
  nifty_pct: number | null
  vix: number | null
}

/** Something that went wrong on a day, including steps that said "ok" or "skipped" (app/core/autopilot.py day_alerts). */
export type AutopilotAlert = {
  kind: 'failed' | 'bars' | 'telegram'
  step: AutopilotStepName
  title: string
  detail: string
}

export type AutopilotDay = {
  autopilot_id: number
  day: string
  config_id: number | null
  screen: { name: string | null; kind?: 'screen' | 'watchlist'; total: number | null; fetched: number } | null
  universe: AutopilotStock[] | null
  dropped: AutopilotDrop[] | null
  steps: Partial<Record<AutopilotStepName, AutopilotStep>>
  backtest: AutopilotNumbers | null
  backtest_run: string | null
  paper: AutopilotNumbers | null
  paper_report: string | null
  regime: AutopilotRegime | null
  summary: string | null
  /** picked stocks the backtest had no bars for that day */
  no_bars: string[]
  alerts: AutopilotAlert[]
}

export type Autopilot = {
  id: number
  config: AutopilotConfig
  paused: boolean
  paused_reason: string | null
  created_at: string
  updated_at: string
  next: { pick: string; summary: string }
  running: ('morning' | 'evening')[]
  last_day: AutopilotDay | null
  paper_days: number
  spark: { day: string; net: number | null }[]
}

export type AutopilotReview = {
  days: number
  trades: number
  wins: number
  /** win rate over the last 10 days, and over the days before those */
  recent_win_rate: number | null
  earlier_win_rate: number | null
  net: number
  green: number
  grid: Record<
    string,
    { days: number; net: number; trades: number; wins: number; avg: number; win_rate: number | null }
  >
  weekday: Record<string, { days: number; net: number; avg: number }>
  rolling: { day: string; equity: number; config_id: number | null; win_rate: number | null }[]
  drawdown: number
  current_drawdown: number
  best: string | null
  worst: string | null
  /** everything paid in costs over those days */
  costs: number
  gap: { days: number; avg: number | null }
  overlap: number[]
}

export type AutopilotHistory = {
  id: number
  autopilot_id: number
  config: AutopilotConfig
  changes: string[]
  at: string
  /** what the days picked with this version made; null before its first result */
  result: { days: number; net: number; avg: number } | null
}

export type AutopilotPreview = {
  name: string | null
  total: number | null
  fetched: number
  truncated: boolean
  kept: AutopilotStock[]
  dropped: AutopilotDrop[]
}

const send = (method: string, url: string, body?: unknown) =>
  fetch(url, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })

export const getAutopilots = () => fetch('/api/autopilots').then(json<Autopilot[]>)
export const getAutopilot = (id: number) => fetch(`/api/autopilots/${id}`).then(json<Autopilot>)
export const getAutopilotDefaults = () =>
  fetch('/api/autopilots/defaults').then(
    json<{ config: AutopilotConfig; live_after_days: number; live_confirm: string }>,
  )
export const createAutopilot = (config: AutopilotConfig) =>
  send('POST', '/api/autopilots', { config }).then(json<Autopilot>)
export const updateAutopilot = (id: number, config: AutopilotConfig, confirm?: string) =>
  send('PUT', `/api/autopilots/${id}`, { config, confirm }).then(json<Autopilot>)
export const pauseAutopilot = (id: number, paused: boolean) =>
  send('POST', `/api/autopilots/${id}/pause`, { paused }).then(
    json<Autopilot & { stand_down_error: string | null }>,
  )
export const deleteAutopilot = (id: number) =>
  send('DELETE', `/api/autopilots/${id}`).then(json<{ deleted: number; stand_down_error: string | null }>)
export const getAutopilotDays = (id: number) => fetch(`/api/autopilots/${id}/days`).then(json<AutopilotDay[]>)
export const getAutopilotReview = (id: number) =>
  fetch(`/api/autopilots/${id}/review`).then(json<AutopilotReview>)
export const getAutopilotTrades = (id: number) =>
  fetch(`/api/autopilots/${id}/trades`).then(json<{ strategy: string; trades: EngineTrade[] }>)
export const getAutopilotHistory = (id: number) =>
  fetch(`/api/autopilots/${id}/history`).then(json<AutopilotHistory[]>)
export const runAutopilot = (id: number, half: 'morning' | 'evening', day?: string) =>
  send('POST', `/api/autopilots/${id}/run`, { half, day }).then(json<{ started: string; day: string }>)
export const previewAutopilot = (
  c: Pick<AutopilotConfig, 'source' | 'screen_url' | 'watchlists' | 'symbols' | 'universe' | 'mode'>,
) =>
  send('POST', '/api/autopilots/preview', {
    source: c.source,
    screen_url: c.screen_url,
    watchlists: c.watchlists,
    symbols: c.symbols,
    universe: c.universe,
    mode: c.mode,
  }).then(json<AutopilotPreview>)

// --- Autopilot › Tune (app/routers/autopilot_tune.py) -----------------------------------------------

export type TuneCombine = 'every' | 'one_at_a_time'
export type TuneRule = { int: boolean; time: boolean; min: number | null }
export type TuneSetup = {
  strategy: string
  interval: string
  slippage_bps: number
  /** every param that can be tuned, at the Autopilot's value */
  params: Record<string, number>
  /** params Risk owns */
  fixed: Record<string, number>
  rules: Record<string, TuneRule>
  limit: number
}
/** `costs`: missing on runs made before it was kept */
export type TuneNumbers = { net: number; costs?: number; trades: number; win_rate: number; max_dd: number }
export type TuneRow = TuneNumbers & {
  /** only the params in the run's `keys` */
  params: Record<string, number>
  /** the Autopilot's own values when the run started */
  now: boolean
  /** the same set on the days kept back */
  check: TuneNumbers | null
}
export type TuneSpan = { from: string; to: string; days: number }
type TuneHead = {
  id: string
  autopilot_id: number
  created: string
  status: 'running' | 'done' | 'failed'
  stage?: string
  error: string | null
  name: string
  strategy: string
  interval: string
  /** older runs: one flat rate */
  cost_bps?: number
  slippage_bps?: number
  symbols: string[]
  combine: TuneCombine
  days: number
  hold: number
  values: Record<string, number[]>
  current: Record<string, number>
  fixed: Record<string, number>
  /** the rest only once it is done */
  keys?: string[]
  tuned_on?: TuneSpan
  checked_on?: TuneSpan | null
  /** the best set's chance of being a real edge, allowing for how many sets were tried */
  luck?: { dsr: number | null; trials: number } | null
  skipped?: { symbol: string; reason: string }[]
  stale?: string[]
  coverage?: Record<string, { from: string; to: string; sessions: number }>
}
export type TuneRun = TuneHead & { rows?: TuneRow[] }
export type TuneListItem = TuneHead & {
  count: number
  best: TuneRow | null
  now: TuneRow | null
  now_rank: number | null
}
export type TuneRequest = {
  name: string
  values: Record<string, number[]>
  combine: TuneCombine
  days: number
  hold: number
  symbols: string[]
}

export const getTuneSetup = (id: number) => fetch(`/api/autopilots/${id}/tune/setup`).then(json<TuneSetup>)
export const getTuneStocks = (id: number) =>
  fetch(`/api/autopilots/${id}/tune/stocks`).then(json<{ symbols: string[]; dropped: number }>)
export const getTunes = (id: number) => fetch(`/api/autopilots/${id}/tunes`).then(json<TuneListItem[]>)
export const getTune = (id: number, run: string) =>
  fetch(`/api/autopilots/${id}/tunes/${run}`).then(json<TuneRun>)
export const createTune = (id: number, body: TuneRequest) =>
  send('POST', `/api/autopilots/${id}/tunes`, body).then(json<TuneRun>)
export const deleteTune = (id: number, run: string) =>
  send('DELETE', `/api/autopilots/${id}/tunes/${run}`).then(json<{ ok: boolean }>)
