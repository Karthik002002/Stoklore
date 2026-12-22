import { createRootRoute, createRoute, createRouter, redirect } from '@tanstack/react-router'
import type { SearchSchemaInput } from '@tanstack/react-router'
import { PageError } from './components/ErrorBoundary'
import AgentPage from './agent/AgentPage'
import DashboardList from './dashboards/DashboardList'
import DashboardPage from './dashboards/DashboardPage'
import { AUTOPILOT_TABS, AutopilotDetail, AutopilotList } from './autopilot/Autopilot'
import type { AutopilotTab } from './autopilot/Autopilot'
import { AutopilotSetup, SETUP_SECTIONS } from './autopilot/AutopilotSetup'
import type { SetupSection } from './autopilot/AutopilotSetup'
import WorkflowData from './workflows/WorkflowData'
import WorkflowEditor from './workflows/WorkflowEditor'
import WorkflowLayout, { WorkflowsShell } from './workflows/WorkflowLayout'
import WorkflowList from './workflows/WorkflowList'
import WorkflowNotifications from './workflows/WorkflowNotifications'
import WorkflowOverview from './workflows/WorkflowOverview'
import WorkflowRun from './workflows/WorkflowRun'
import WorkflowRuns from './workflows/WorkflowRuns'
import Alerts from './Alerts'
import App from './App'
import AutoBacktestDetail from './AutoBacktestDetail'
import Backtesting from './Backtesting'
import Engine from './Engine'
import EngineAutotunePage from './EngineAutotunePage'
import EngineRunPage from './EngineRunPage'
import Simulator from './Simulator'
import Algos from './Algos'
import Phone from './Phone'
import MobileApp, { M_TABS } from './mobile/MobileApp'
import type { MTab } from './mobile/MobileApp'
import { isPhone } from '@/lib/phone'
import { ScanReview, ScansList } from './Scans'
import BarReplay from './features/bar-replay'
import EventsFeed from './EventsFeed'
import Holdings from './Holdings'
import PaperTrading from './paper/PaperTrading'
import EarningsPage from './EarningsPage'
import LeadersPage from './LeadersPage'
import OptionsPage from './OptionsPage'
import type { OptionsTab } from './OptionsPage'
import type { OptionUnderlying } from './services/api'
import MicrocapsPage from './MicrocapsPage'
import RiskPage from './RiskPage'
import ChartPage from './ChartPage'
import PaperPositionChart from './paper/PaperPositionChart'
import PaperTradeDetail from './paper/PaperTradeDetail'
import LiveTrading from './live/LiveTrading'
import LivePositionChart from './live/LivePositionChart'
import StockDetail from './StockDetail'
import Home from './Home'
import Settings from './Settings'
import Shareholding from './Shareholding'
import TopNews from './TopNews'
import TradeSimulation from './TradeSimulation'
import FinancePage from './FinancePage'

// Search params arrive as `unknown` - they came off a URL somebody could have hand-edited. Every
// validateSearch below is the same shape it has always been; the only thing TypeScript adds is
// that the value each one hands back now has a type the pages can rely on.

/** True when `value` is one of `allowed`, and narrows it to that literal union. Replaces the bare
 *  `.includes()` calls this file used to make: identical at runtime (a non-string is never in a
 *  list of strings), but it tells the caller WHICH string it got. */
const oneOf = <T extends string>(allowed: readonly T[], value: unknown): value is T =>
  typeof value === 'string' && (allowed as readonly string[]).includes(value)

/** A number from the URL, or undefined - the same guard every account param already used. */
const numeric = (value: unknown) => (Number.isFinite(Number(value)) && value ? Number(value) : undefined)

const SETTINGS_TABS = [
  'appearance',
  'account',
  'model',
  'litellm',
  'omniroute',
  'cogencis',
  'telegram',
  'screener',
  'classifier',
  'broker',
  'rules',
  'data',
  'stocks',
  'activity',
  'shortcuts',
  'backtesting',
  'accounts',
  'paper-accounts',
  'engine',
  'chart-templates',
  'options',
] as const

// Settings is its own page (/settings?tab=). `settings` stays on the root route only so a link from
// when it was a dialog on every page (`/holdings?settings=broker`) still lands - beforeLoad below
// redirects it. `broker` is shared by Holdings' own broker picker (see holdingsRoute below), so
// Settings' Broker sub-tabs and Holdings' broker selection are always in sync.
export type SettingsTab = (typeof SETTINGS_TABS)[number]
type Broker = 'dhan' | 'kite'
/** Which listing of a symbol a stock page is showing. */
export type Exchange = 'NSE' | 'BSE'

const rootRoute = createRootRoute({
  component: App,
  // `broker` always comes OUT of here (it defaults to dhan), but a link never has to put it in -
  // which is what SearchSchemaInput expresses: the parameter type is what callers may pass, the
  // return type is what pages read back. Without it, every typed <Link> in the app would be made
  // to spell out `search={{ broker }}` to satisfy a param this function fills in itself.
  validateSearch: (
    search: { settings?: SettingsTab; broker?: Broker } & SearchSchemaInput,
  ): { settings?: SettingsTab; broker: Broker } => ({
    settings: oneOf(SETTINGS_TABS, search.settings) ? search.settings : undefined,
    broker: search.broker === 'kite' ? 'kite' : 'dhan',
  }),
  beforeLoad: ({ search }) => {
    if (search.settings)
      throw redirect({ to: '/settings', search: { tab: search.settings, broker: search.broker } })
  },
})

const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/settings',
  validateSearch: (search: { tab?: SettingsTab } & SearchSchemaInput): { tab: SettingsTab } => ({
    tab: oneOf(SETTINGS_TABS, search.tab) ? search.tab : 'model',
  }),
  component: Settings,
})

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  // `sector` (an ET sector id) opens that sector in the home Sector Performance panel - how the
  // Leaders page's rotation view links a sector to its stocks.
  validateSearch: (search): { list?: string; tab?: 'home' | 'board'; sector?: string } => ({
    list: typeof search.list === 'string' && search.list ? search.list : undefined,
    tab: search.tab === 'home' || search.tab === 'board' ? search.tab : undefined,
    sector: search.sector != null && search.sector !== '' ? String(search.sector) : undefined,
  }),
  component: Home,
})

// A stock is identified by exchange + symbol, not by symbol alone: the same ticker can be listed
// on both NSE and BSE, and stocks_master already carries the split (an NSE row with a bse_code is
// one company on both). The exchange is the first segment so the URL says which listing is being
// read before the symbol does.
const stockRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/stock/$exchange/$symbol',
  // A hand-typed or stale exchange lands on NSE rather than 404ing - the segment picks a listing,
  // it does not gate the page.
  params: {
    parse: ({ exchange, symbol }: { exchange: string; symbol: string }) => ({
      exchange: exchange.toUpperCase() === 'BSE' ? ('BSE' as const) : ('NSE' as const),
      symbol: symbol.toUpperCase(),
    }),
    stringify: ({ exchange, symbol }: { exchange: Exchange; symbol: string }) => ({ exchange, symbol }),
  },
  component: StockDetail,
})

// Every /stock/SYMBOL link ever bookmarked, shared into chat, or pasted into a note. Redirected
// rather than removed: the old shape was the only shape for the app's whole life until now.
const legacyStockRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/stock/$symbol',
  beforeLoad: ({ params, search }) => {
    throw redirect({
      to: '/stock/$exchange/$symbol',
      params: { exchange: 'NSE', symbol: params.symbol },
      search,
      replace: true,
    })
  },
})

const eventsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/events',
  component: EventsFeed,
})

const topNewsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/top-news',
  component: TopNews,
})

// Holdings plus, on Dhan, the account's live trading: open positions, the day's order book and an
// order ticket. Kite has only the Holdings view - this app sends orders through Dhan alone.
export const HOLDINGS_VIEWS = ['holdings', 'positions', 'orders', 'trade'] as const
export type HoldingsView = (typeof HOLDINGS_VIEWS)[number]

const holdingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/holdings',
  validateSearch: (
    search: { view?: HoldingsView; kite_login?: string } & SearchSchemaInput,
  ): { kiteLogin?: 'success' | 'failed'; view?: HoldingsView } => ({
    kiteLogin:
      search.kite_login === 'success' || search.kite_login === 'failed' ? search.kite_login : undefined,
    view: oneOf(HOLDINGS_VIEWS, search.view) && search.view !== 'holdings' ? search.view : undefined,
  }),
  component: Holdings,
})

// Deliberately NOT /holdings - that one is the broker portfolio (what YOU own). This is the
// companies' own shareholding pattern (who owns THEM), and the two would be a coin-flip to guess
// apart from the URL alone.
const shareholdingRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/shareholding',
  component: Shareholding,
})

const BACKTESTING_VIEWS = ['overview', 'trades', 'statistics', 'goals', 'reviews'] as const
type BacktestingView = (typeof BACKTESTING_VIEWS)[number]

const backtestingRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/backtesting',
  // `account` is the selected trade account, shared by all four sub-tabs - in the URL so a
  // per-account view is shareable and survives a reload. Undefined = every account at once.
  //
  // `f` is the include/exclude trade filter, kept as one opaque string rather than a param per
  // facet (eight facets × value list + mode would be sixteen). Its grammar and validation live in
  // lib/tradeFilters.js - parseFilters drops anything it doesn't recognise, so a hand-mangled URL
  // degrades to fewer filters instead of a crash.
  validateSearch: (
    search: { view?: BacktestingView; account?: number; f?: string } & SearchSchemaInput,
  ): { view: BacktestingView; account?: number; f?: string } => ({
    view: oneOf(BACKTESTING_VIEWS, search.view) ? search.view : 'overview',
    account: numeric(search.account),
    f: typeof search.f === 'string' && search.f ? search.f : undefined,
  }),
  component: Backtesting,
})

// Live-price paper trading. Its own top-level route rather than a Backtesting tab: this is
// simulated money moving right now, and having it one click from the historical journal makes the
// two easy to confuse. `account` is in the URL for the same reason it is on /backtesting - a
// per-account view should survive a reload.
const PAPER_VIEWS = ['overview', 'holdings', 'trades'] as const
type PaperView = (typeof PAPER_VIEWS)[number]

const paperRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/paper',
  validateSearch: (
    search: { view?: PaperView; account?: number } & SearchSchemaInput,
  ): { view: PaperView; account?: number } => ({
    view: oneOf(PAPER_VIEWS, search.view) ? search.view : 'overview',
    account: numeric(search.account),
  }),
  component: PaperTrading,
})

// Monte Carlo over a trade log. Its own top-level route rather than a fifth Backtesting tab: the
// /backtesting tabs all describe trades that happened, this one projects trades that haven't - and
// it runs over paper accounts too, which that page's account picker deliberately excludes.
//
// Two independent selections, not one: `account` is the Single tab's one account (no "all accounts"
// option - pooling two strategies describes a trader who doesn't exist), and `accounts` is the
// Multiple tab's comma-separated list, each still simulated on its own. Keeping them separate means
// switching tabs doesn't destroy the other tab's selection. `view` is the inner tab under Multiple:
// 'comparison' or a stringified account id.
// One position, on the Bar Replay chart. A child route of /paper rather than a tab: the chart wants
// the whole viewport, and a position is a thing you drill into and come back from.
const paperPositionRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/paper/$symbol',
  validateSearch: (search): { account?: number } => ({ account: numeric(search.account) }),
  component: PaperPositionChart,
})

// A TradingView-style workspace: the chart with your watchlists in a sidebar (ChartPage). The
// stock and the list ride in the URL so a reload, or a link, lands on the same chart.
const chartRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/chart',
  validateSearch: (search): { symbol?: string; list?: string } => ({
    symbol: typeof search.symbol === 'string' && search.symbol ? search.symbol.toUpperCase() : undefined,
    list: typeof search.list === 'string' && search.list ? search.list : undefined,
  }),
  component: ChartPage,
})

// One finished trade, on the bars it happened on. Keyed by the journal row's id, not by symbol:
// a stock traded five times has five of these, and only the id says which one is being read.
const paperTradeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/paper/trade/$tradeId',
  validateSearch: (search): { account?: number } => ({ account: numeric(search.account) }),
  component: PaperTradeDetail,
})

// Price conditions being watched, and the feed of what fired. Its own page rather than a panel on
// /live: alerts run whether or not live trading is switched on, and thirteen conditions with a
// trigger mode and an expiry do not fit in a sidebar.
const alertsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/alerts',
  component: Alerts,
})

// Chart scans (Scans.tsx): the history and "scan a watchlist", and one scan's review by A/B/C
// priority. The scanning itself happens in the chart modal (components/ChartModal.tsx).
const scansRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/scans',
  component: ScansList,
})
const scanRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/scans/$scanId',
  component: ScanReview,
})

// The agent chat. `session` is the open conversation, so a pasted link carries it. `view=workflow`
// was the old Workflow tab - workflows have their own section now, so it redirects there.
const text = (value: unknown) => (typeof value === 'string' && value ? value : undefined)

const agentRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/agent',
  validateSearch: (
    search: { session?: string; view?: string } & SearchSchemaInput,
  ): { session?: string; view?: string } => ({ session: text(search.session), view: text(search.view) }),
  beforeLoad: ({ search }) => {
    if (search.view === 'workflow') throw redirect({ to: '/workflows', replace: true })
  },
  component: AgentPage,
})

// Workflows lived under /agent/workflows before they got their own section. Every such link still
// lands on the same screen; a bare workflow id opened the editor there, so it opens it here.
const toWorkflowsAddress = ({ params, location }: { params: object; location: { searchStr: string } }) => {
  const rest = (params as { _splat?: string })._splat ?? ''
  const path = !rest
    ? '/workflows'
    : !rest.includes('/') && rest !== 'new'
      ? `/workflows/${rest}/editor`
      : `/workflows/${rest}`
  throw redirect({ href: `${path}${location.searchStr}`, replace: true })
}
const legacyWorkflowsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/agent/workflows',
  beforeLoad: toWorkflowsAddress,
})
const legacyWorkflowRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/agent/workflows/$',
  beforeLoad: toWorkflowsAddress,
})

export const WORKFLOW_STATUS_FILTERS = ['running', 'succeeded', 'failed', 'never', 'armed'] as const
export type WorkflowStatusFilter = (typeof WORKFLOW_STATUS_FILTERS)[number]

// Workflows: automations that run without you. A shell (the card every screen sits in), the list,
// and one layout per workflow whose tabs are each a URL - so a reload, a bookmark or a notification
// click lands on the exact tab, run, node or notification it was about.
const workflowsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/workflows',
  component: WorkflowsShell,
})

const workflowsIndexRoute = createRoute({
  getParentRoute: () => workflowsRoute,
  path: '/',
  validateSearch: (
    search: { status?: WorkflowStatusFilter } & SearchSchemaInput,
  ): { status?: WorkflowStatusFilter } => ({
    status: oneOf(WORKFLOW_STATUS_FILTERS, search.status) ? search.status : undefined,
  }),
  component: WorkflowList,
})

// `node` is the node open in the inspector (editor) or the drawer (a run).
const nodeSearch = (search: { node?: string } & SearchSchemaInput): { node?: string } => ({
  node: text(search.node),
})

const workflowNewRoute = createRoute({
  getParentRoute: () => workflowsRoute,
  path: '/new',
  validateSearch: nodeSearch,
  component: WorkflowEditor,
})

const workflowRoute = createRoute({
  getParentRoute: () => workflowsRoute,
  path: '/$workflowId',
  component: WorkflowLayout,
})

const workflowOverviewRoute = createRoute({
  getParentRoute: () => workflowRoute,
  path: '/',
  component: WorkflowOverview,
})

const workflowEditorRoute = createRoute({
  getParentRoute: () => workflowRoute,
  path: '/editor',
  validateSearch: nodeSearch,
  component: WorkflowEditor,
})

const RUN_STATUSES = ['running', 'done', 'failed'] as const
type RunStatus = (typeof RUN_STATUSES)[number]

const workflowRunsRoute = createRoute({
  getParentRoute: () => workflowRoute,
  path: '/runs',
  validateSearch: (search: { status?: RunStatus } & SearchSchemaInput): { status?: RunStatus } => ({
    status: oneOf(RUN_STATUSES, search.status) ? search.status : undefined,
  }),
  component: WorkflowRuns,
})

const workflowRunRoute = createRoute({
  getParentRoute: () => workflowRoute,
  path: '/runs/$runId',
  validateSearch: nodeSearch,
  component: WorkflowRun,
})

const workflowDataRoute = createRoute({
  getParentRoute: () => workflowRoute,
  path: '/data',
  validateSearch: (
    search: { series?: string; column?: string; by?: string } & SearchSchemaInput,
  ): { series?: string; column?: string; by?: string } => ({
    series: text(search.series),
    column: text(search.column),
    by: text(search.by),
  }),
  component: WorkflowData,
})

// `open` is the notification whose detail is showing - what a click in the alerts feed or on a
// desktop notification links to.
const workflowNotificationsRoute = createRoute({
  getParentRoute: () => workflowRoute,
  path: '/notifications',
  validateSearch: (
    search: { filter?: 'unread'; open?: number } & SearchSchemaInput,
  ): { filter?: 'unread'; open?: number } => ({
    filter: search.filter === 'unread' ? 'unread' : undefined,
    open: numeric(search.open),
  }),
  component: WorkflowNotifications,
})

// Real orders, mirrored from Dhan. A sibling of /paper rather than a tab inside it: the two pages
// look alike on purpose, and the one thing that must never happen is clicking the wrong tab.
const liveRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/live',
  component: LiveTrading,
})

// One live position on the Bar Replay chart, where the stop and target lines are legs of a Super
// Order at the broker - dragging one sends a modify.
const livePositionRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/live/$symbol',
  component: LivePositionChart,
})

// The C++ trading engine's backtests, sweeps and paper/live sessions (app/routers/engine.py). `tab` is
// Backtests (the default when absent) or Auto-tune; `run` is the open run's detail, `batch` the
// batch the heatmap shows, `sweep` the open parameter sweep and `autotune` the open walk-forward
// report and `tunebatch` the open multi-stock run, so all survive a reload. Either of those with no
// tab opens on the Auto-tune tab. `jobs` is the background queue.
export type EngineTab = 'backtest' | 'autotune' | 'jobs' | 'playground'
const engineRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/engine',
  validateSearch: (
    search,
  ): {
    tab?: EngineTab
    run?: string
    batch?: string
    sweep?: string
    autotune?: string
    tunebatch?: string
  } => ({
    tab:
      search.tab === 'autotune' ||
      search.tab === 'backtest' ||
      search.tab === 'jobs' ||
      search.tab === 'playground'
        ? search.tab
        : search.autotune || search.tunebatch
          ? 'autotune'
          : undefined,
    run: typeof search.run === 'string' && search.run ? search.run : undefined,
    batch: typeof search.batch === 'string' && search.batch ? search.batch : undefined,
    sweep: typeof search.sweep === 'string' && search.sweep ? search.sweep : undefined,
    autotune: typeof search.autotune === 'string' && search.autotune ? search.autotune : undefined,
    tunebatch: typeof search.tunebatch === 'string' && search.tunebatch ? search.tunebatch : undefined,
  }),
  component: Engine,
})

// One run, in full: every metric, trade, symbol and time-of-day breakdown the engine's report
// supports, plus how it was made (EngineRunPage.tsx). The run id is the whole key.
// One auto-tune run (EngineAutotunePage.tsx): every stock of it on one chart, and the full report
// of each stock picked - `stocks`, comma-separated symbols. The run id is the batch (or, for a walk
// from before batches, the report's own id); the Auto-tune tab's list links here.
const engineAutotuneRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/engine/autotune/$runId',
  validateSearch: (search): { stocks?: string } => ({
    stocks: typeof search.stocks === 'string' && search.stocks ? search.stocks : undefined,
  }),
  component: EngineAutotunePage,
})

// Strategies against a pretend Dhan on made-up or past prices (Simulator.tsx). The run lives on the
// server, so there is nothing to keep in the URL.
const simulatorRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/simulator',
  component: Simulator,
})

// The engine's strategies running on this machine, pretend money only; made for a phone (Algos.tsx).
const algosRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/algos',
  component: Algos,
})

// The one screen made for a phone, without the app around it (Phone.tsx, and App.tsx leaves out the rail).
const phoneRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/phone',
  component: Phone,
})

// The phone app (mobile/MobileApp.tsx): its own shell, no rail. ?algo= and ?pos=algo:SYM are its sheets.
type MobileSearch = { algo?: string; pos?: string }
const mobileSearch = (s: MobileSearch & SearchSchemaInput): MobileSearch => ({
  algo: typeof s.algo === 'string' ? s.algo : undefined,
  pos: typeof s.pos === 'string' ? s.pos : undefined,
})
const mobileRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/m',
  beforeLoad: () => {
    throw redirect({ to: '/m/$tab', params: { tab: 'now' } })
  },
})
function MobilePage() {
  const { tab } = mobileTabRoute.useParams()
  const { algo, pos } = mobileTabRoute.useSearch()
  return <MobileApp tab={tab as MTab} algo={algo} pos={pos} />
}
const mobileTabRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/m/$tab',
  validateSearch: mobileSearch,
  beforeLoad: ({ params }) => {
    if (!oneOf(M_TABS, params.tab)) throw redirect({ to: '/m/$tab', params: { tab: 'now' } })
  },
  component: MobilePage,
})

const engineRunRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/engine/runs/$runId',
  component: EngineRunPage,
})

// The swing book's risk across every account (RiskPage): open risk to stops, unprotected positions,
// sector concentration, correlated pairs, results coming up.
// Upcoming results board meetings (EarningsPage), narrowed to what you track or hold.
const earningsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/earnings',
  component: EarningsPage,
})

// Strongest stocks in the strongest sectors (LeadersPage): RS rating, trend template, VCP scan and
// sector rotation over the NSE bhavcopy history.
// Index option chains, OI and volatility from NSE's EOD F&O bhavcopy (OptionsPage). Underlying,
// expiry, end-of-day date, tab and the builder's legs live in the URL so a reload or a shared link lands on the same view.
const optionsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/options',
  // dataset management moved to Settings > Options; an old /options?tab=datasets link still lands there
  beforeLoad: ({ location }) => {
    if ((location.search as { tab?: string }).tab === 'datasets')
      throw redirect({ to: '/settings', search: { tab: 'options' }, replace: true })
  },
  validateSearch: (
    search: { u?: string; expiry?: string; date?: string; tab?: string; legs?: string } & SearchSchemaInput,
  ): { u: OptionUnderlying; expiry?: string; date?: string; tab: OptionsTab; legs?: string } => ({
    u: search.u === 'BANKNIFTY' || search.u === 'FINNIFTY' ? search.u : 'NIFTY',
    expiry:
      typeof search.expiry === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(search.expiry)
        ? search.expiry
        : undefined,
    date:
      typeof search.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(search.date) ? search.date : undefined,
    tab: (['oi', 'vol', 'builder', 'backtest'] as const).find((t) => t === search.tab) ?? 'chain',
    // the strategy builder's legs (lib/optionsMath.ts encodeLegs) - decoded and validated there
    legs: typeof search.legs === 'string' && search.legs.length < 2000 ? search.legs : undefined,
  }),
  component: OptionsPage,
})

const leadersRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/leaders',
  // the tab and the rotation view live in the URL, so coming back (or reloading) lands where you were
  validateSearch: (
    search,
  ): { tab?: 'scan' | 'rotation' | 'rs'; tf?: 'weekly' | 'daily'; view?: 'graph' | 'timeline' | 'flow' } => ({
    tab: search.tab === 'rotation' || search.tab === 'rs' ? search.tab : undefined,
    tf: search.tf === 'daily' ? 'daily' : undefined,
    view: search.view === 'timeline' || search.view === 'flow' ? search.view : undefined,
  }),
  component: LeadersPage,
})

// Every company between ₹100 and ₹2,000 Cr (MicrocapsPage): fundamentals, strength, ownership, red
// flags and your long-term theses, from the weekly microcap snapshot.
const microcapsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/microcaps',
  component: MicrocapsPage,
})

const riskRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/risk',
  component: RiskPage,
})

const simulationRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/simulation',
  validateSearch: (
    search: {
      mode?: 'single' | 'multiple'
      account?: number
      accounts?: string
      view?: string
    } & SearchSchemaInput,
  ): { mode: 'single' | 'multiple'; account?: number; accounts?: string; view?: string } => ({
    mode: search.mode === 'multiple' ? 'multiple' : 'single',
    account: numeric(search.account),
    accounts: typeof search.accounts === 'string' && search.accounts ? search.accounts : undefined,
    view: typeof search.view === 'string' && search.view ? search.view : undefined,
  }),
  component: TradeSimulation,
})

const financeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/finance',
  validateSearch: (
    search: { view?: 'networth' | 'goals' | 'focus' | 'projection' } & SearchSchemaInput,
  ): { view: 'networth' | 'goals' | 'focus' | 'projection' } => ({
    view:
      search.view === 'goals' || search.view === 'focus' || search.view === 'projection'
        ? search.view
        : 'networth',
  }),
  component: FinancePage,
})

const autoBacktestDetailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/backtest/auto/$scriptId',
  component: AutoBacktestDetail,
})

// Replay progress (symbol/timeframe/bar pointer, orders, indicators, chart settings) lives in
// the persisted Zustand store (features/bar-replay/store.js), not the URL - so this route has no
// search params of its own, and a reload of /backtest/replay just reads that store back.
const barReplayRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/backtest/replay',
  component: BarReplay,
})

// Dashboards: panels over workflow data (and, later, other sources), arranged on a grid. Everything
// about a view is in the URL - time range, refresh, variable values, edit mode, the panel being edited
// or shown full screen, and what was drilled into - so a reload or a pasted link shows exactly it.
const dashboardsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/dashboards',
  component: DashboardList,
})

export type DashboardDrill = { panel: string; group?: string; bucket?: string }
export type DashboardSearch = {
  from?: string
  to?: string
  refresh?: number
  vars?: Record<string, string>
  edit?: boolean
  panel?: string
  view?: string
  drill?: DashboardDrill
}

const stringRecord = (value: unknown) =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(
        Object.entries(value as Record<string, unknown>).filter(
          (entry): entry is [string, string] => typeof entry[1] === 'string',
        ),
      )
    : undefined

const dashboardRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/dashboards/$dashboardId',
  validateSearch: (search: DashboardSearch & SearchSchemaInput): DashboardSearch => {
    const drill = search.drill as Partial<DashboardDrill> | undefined
    return {
      from: text(search.from),
      to: text(search.to),
      refresh: numeric(search.refresh),
      vars: stringRecord(search.vars),
      edit: search.edit === true || (search.edit as unknown) === 'true' ? true : undefined,
      panel: text(search.panel),
      view: text(search.view),
      drill:
        drill && typeof drill.panel === 'string'
          ? { panel: drill.panel, group: text(drill.group), bucket: text(drill.bucket) }
          : undefined,
    }
  },
  component: DashboardPage,
})

// Autopilot: a screener.in screen -> an engine strategy -> a daily summary (autopilot/Autopilot.tsx).
const autopilotRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/autopilot',
  component: AutopilotList,
})
const autopilotNewRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/autopilot/new',
  component: () => <AutopilotSetup />,
})
const autopilotDetailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/autopilot/$autopilotId',
  validateSearch: (search): { tab?: AutopilotTab; day?: string; run?: string } => ({
    tab: AUTOPILOT_TABS.includes(search.tab as AutopilotTab) ? (search.tab as AutopilotTab) : undefined,
    day: typeof search.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(search.day) ? search.day : undefined,
    // Tune tab: a tuning run's id, or "new" for the form
    run: typeof search.run === 'string' && search.run ? search.run : undefined,
  }),
  component: function AutopilotDetailPage() {
    const { autopilotId } = autopilotDetailRoute.useParams()
    const { tab, day, run } = autopilotDetailRoute.useSearch()
    return (
      <AutopilotDetail
        key={autopilotId}
        autopilotId={Number(autopilotId)}
        tab={tab ?? 'today'}
        day={day}
        tuneRun={run}
      />
    )
  },
})
const autopilotEditRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/autopilot/$autopilotId/edit',
  validateSearch: (search): { section?: SetupSection; json?: boolean } => ({
    section: SETUP_SECTIONS.some((s) => s.id === search.section)
      ? (search.section as SetupSection)
      : undefined,
    json: search.json === true || undefined,
  }),
  component: function AutopilotEditPage() {
    const { autopilotId } = autopilotEditRoute.useParams()
    const { section, json } = autopilotEditRoute.useSearch()
    return (
      <AutopilotSetup
        key={autopilotId}
        autopilotId={Number(autopilotId)}
        section={section}
        startJson={json}
      />
    )
  },
})

const routeTree = rootRoute.addChildren([
  indexRoute,
  chartRoute,
  riskRoute,
  leadersRoute,
  optionsRoute,
  microcapsRoute,
  earningsRoute,
  settingsRoute,
  stockRoute,
  legacyStockRoute,
  eventsRoute,
  topNewsRoute,
  holdingsRoute,
  shareholdingRoute,
  backtestingRoute,
  paperRoute,
  paperPositionRoute,
  paperTradeRoute,
  agentRoute,
  legacyWorkflowsRoute,
  legacyWorkflowRoute,
  workflowsRoute.addChildren([
    workflowsIndexRoute,
    workflowNewRoute,
    workflowRoute.addChildren([
      workflowOverviewRoute,
      workflowEditorRoute,
      workflowRunsRoute,
      workflowRunRoute,
      workflowDataRoute,
      workflowNotificationsRoute,
    ]),
  ]),
  alertsRoute,
  scansRoute,
  scanRoute,
  liveRoute,
  livePositionRoute,
  simulationRoute,
  financeRoute,
  engineRoute,
  simulatorRoute,
  algosRoute,
  phoneRoute,
  mobileRoute,
  mobileTabRoute,
  engineRunRoute,
  engineAutotuneRoute,
  autopilotRoute,
  autopilotNewRoute,
  autopilotDetailRoute,
  autopilotEditRoute,
  autoBacktestDetailRoute,
  barReplayRoute,
  dashboardsRoute,
  dashboardRoute,
])

// A phone opens on the phone app (/m). Only the first page of a visit: from there every page is a tap away,
// and a link to a particular page (an alert's, say) still opens that page. The Android app opens /algos.
if (isPhone() && ['/', '/algos', '/phone'].includes(location.pathname))
  history.replaceState(null, '', '/m/now')

export const router = createRouter({ routeTree, defaultErrorComponent: PageError })

// Registers this router's shape with the library's own types, which is what makes `<Link to>`,
// `useSearch({ from })` and `navigate({ search })` check against the real route tree instead of
// accepting any string. It only reaches files that have been converted - a .jsx page is not
// type-checked, so nothing breaks while the rest of the app is still JavaScript.
declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
