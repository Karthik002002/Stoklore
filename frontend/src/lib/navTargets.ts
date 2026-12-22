import type { LinkProps } from '@tanstack/react-router'
import {
  ActivityIcon,
  SmartphoneIcon,
  BellIcon,
  BotIcon,
  CandlestickChartIcon,
  ChartLineIcon,
  ChartNoAxesCombinedIcon,
  CpuIcon,
  FlaskConicalIcon,
  LayoutDashboardIcon,
  LayoutGridIcon,
  NewspaperIcon,
  PlaneIcon,
  ScanEyeIcon,
  SettingsIcon,
  ShieldIcon,
  TargetIcon,
  TrendingUpIcon,
  TrophyIcon,
  SigmaIcon,
  GemIcon,
  CalendarClockIcon,
  UsersIcon,
  WalletIcon,
  WorkflowIcon,
  ZapIcon,
} from 'lucide-react'

// Every top-level route in router.jsx that can be reached without a parameter. The ones that
// can't (/stock/:exchange/:symbol, /paper/:symbol, /paper/trade/:id, /live/:symbol,
// /backtest/auto/:scriptId) are reached
// from their own pages, or here by typing @SYMBOL.
export const PAGES: { icon: typeof LayoutDashboardIcon; label: string; to: LinkProps['to'] }[] = [
  { icon: LayoutDashboardIcon, label: 'Stocks', to: '/' },
  { icon: ChartLineIcon, label: 'Chart', to: '/chart' },
  { icon: TrophyIcon, label: 'Leaders', to: '/leaders' },
  { icon: SigmaIcon, label: 'Options', to: '/options' },
  { icon: GemIcon, label: 'Microcaps', to: '/microcaps' },
  { icon: CalendarClockIcon, label: 'Earnings', to: '/earnings' },
  { icon: SettingsIcon, label: 'Settings', to: '/settings' },
  { icon: NewspaperIcon, label: 'Events', to: '/events' },
  { icon: TrendingUpIcon, label: 'Top news', to: '/top-news' },
  { icon: WalletIcon, label: 'Holdings', to: '/holdings' },
  { icon: UsersIcon, label: 'Shareholding', to: '/shareholding' },
  { icon: FlaskConicalIcon, label: 'Backtesting', to: '/backtesting' },
  { icon: CandlestickChartIcon, label: 'Paper Trading', to: '/paper' },
  { icon: ZapIcon, label: 'Live Trading', to: '/live' },
  { icon: ShieldIcon, label: 'Book risk', to: '/risk' },
  { icon: CpuIcon, label: 'Algo engine', to: '/engine' },
  { icon: SmartphoneIcon, label: 'Algos', to: '/algos' },
  { icon: SmartphoneIcon, label: 'Phone app', to: '/m' },
  { icon: ActivityIcon, label: 'Simulator', to: '/simulator' },
  { icon: PlaneIcon, label: 'Autopilot', to: '/autopilot' },
  { icon: ChartNoAxesCombinedIcon, label: 'Trade Simulation', to: '/simulation' },
  { icon: TargetIcon, label: 'Net worth & goals', to: '/finance' },
  { icon: BellIcon, label: 'Alerts', to: '/alerts' },
  { icon: ScanEyeIcon, label: 'Scans', to: '/scans' },
  { icon: BotIcon, label: 'Agent', to: '/agent' },
  { icon: WorkflowIcon, label: 'Workflows', to: '/workflows' },
  { icon: LayoutGridIcon, label: 'Dashboards', to: '/dashboards' },
]

// Matches ManualBacktesting's real `view` tabs (router.jsx's backtestingRoute) - the old 'tab'
// param here pointed at the disabled Auto/Manual switcher and did nothing.
export const BACKTEST_TABS = [
  { label: 'Backtesting > Overview', view: 'overview' },
  { label: 'Backtesting > Trades', view: 'trades' },
  { label: 'Backtesting > Statistics', view: 'statistics' },
  { label: 'Backtesting > Goals', view: 'goals' },
  { label: 'Backtesting > Reviews', view: 'reviews' },
]

export const WORKFLOW_PAGES: { label: string; to: LinkProps['to'] }[] = [
  { label: 'Workflows > New workflow', to: '/workflows/new' },
  { label: 'Autopilot > New Autopilot', to: '/autopilot/new' },
]

export const HOME_TABS = [
  { label: 'Home > Stocks', tab: 'home' },
  { label: 'Home > My board', tab: 'board' },
]

// Holdings' Dhan trading views (router.tsx HOLDINGS_VIEWS); Holdings itself is in PAGES.
export const HOLDINGS_TABS = [
  { label: 'Holdings > Positions (Dhan)', view: 'positions' },
  { label: 'Holdings > Orders (Dhan)', view: 'orders' },
  { label: 'Holdings > Trade (Dhan)', view: 'trade' },
] as const

export const PAPER_TABS = [
  { label: 'Paper Trading > Overview', view: 'overview' },
  { label: 'Paper Trading > Holdings', view: 'holdings' },
  { label: 'Paper Trading > Trades', view: 'trades' },
]

// Mirrors Engine.tsx's tabs (`tab` in router.tsx's engineRoute).
export const ENGINE_TABS = [
  { label: 'Algo engine > Backtests', tab: 'backtest' },
  { label: 'Algo engine > Auto-tune', tab: 'autotune' },
  { label: 'Algo engine > Jobs', tab: 'jobs' },
  { label: 'Algo engine > Python playground', tab: 'playground' },
]

// Mirrors OptionsPage's tabs (router.tsx's optionsRoute `tab`).
export const OPTIONS_TABS = [
  { label: 'Options > Chain', tab: 'chain' },
  { label: 'Options > OI analysis', tab: 'oi' },
  { label: 'Options > Volatility', tab: 'vol' },
  { label: 'Options > Strategy builder', tab: 'builder' },
  { label: 'Options > Backtest', tab: 'backtest' },
] as const

export const SIMULATION_MODES = [
  { label: 'Trade Simulation > Single account', mode: 'single' },
  { label: 'Trade Simulation > Multiple accounts', mode: 'multiple' },
]

// Mirrors FinancePage's tabs (router.tsx's financeRoute `view`).
export const FINANCE_TABS = [
  { label: 'Net worth & goals > Net worth', view: 'networth' },
  { label: 'Net worth & goals > Goals', view: 'goals' },
  { label: 'Net worth & goals > Focus', view: 'focus' },
  { label: 'Net worth & goals > Projection', view: 'projection' },
] as const

// Mirrors Settings.jsx's TabsTab list exactly.
export const SETTINGS_TABS = [
  { label: 'Settings > Appearance', tab: 'appearance' },
  { label: 'Settings > Account', tab: 'account' },
  { label: 'Settings > Model', tab: 'model' },
  { label: 'Settings > LiteLLM', tab: 'litellm' },
  { label: 'Settings > OmniRoute', tab: 'omniroute' },
  { label: 'Settings > Cogencis', tab: 'cogencis' },
  { label: 'Settings > Telegram', tab: 'telegram' },
  { label: 'Settings > Screener', tab: 'screener' },
  { label: 'Settings > Classifier', tab: 'classifier' },
  { label: 'Settings > Broker', tab: 'broker' },
  { label: 'Settings > Watch rules', tab: 'rules' },
  { label: 'Settings > Collect data', tab: 'data' },
  { label: 'Settings > Manage stocks', tab: 'stocks' },
  { label: 'Settings > Activity', tab: 'activity' },
  { label: 'Settings > Shortcuts', tab: 'shortcuts' },
  { label: 'Settings > Backtesting', tab: 'backtesting' },
  { label: 'Settings > Trade accounts', tab: 'accounts' },
  { label: 'Settings > Paper accounts', tab: 'paper-accounts' },
  { label: 'Settings > Algo engine', tab: 'engine' },
  { label: 'Settings > Chart templates', tab: 'chart-templates' },
  { label: 'Settings > Options', tab: 'options' },
  { label: 'Settings > Option datasets', tab: 'options' },
]

// KEEP THIS FILE IN SYNC. It is the app's own index of itself: a new route, page tab or
// settings tab that isn't listed above simply cannot be found here, and the palette is where
// people look first. Adding or renaming one of those is not done until this file lists it.

// --- One flat list of everywhere you can go -----------------------------------------------------

/** A destination, as both the command palette and voice capture use it. */
export type NavTarget = { label: string; to: LinkProps['to']; search?: Record<string, unknown> }

/** Every table above, flattened. Voice matches a spoken phrase against these labels
 *  (lib/voiceCommands.ts); the palette renders them grouped, with icons. */
export const NAV_TARGETS: NavTarget[] = [
  ...PAGES.map((p) => ({ label: p.label, to: p.to })),
  { label: 'Bar Replay', to: '/backtest/replay' as LinkProps['to'] },
  ...BACKTEST_TABS.map((t) => ({
    label: t.label,
    to: '/backtesting' as LinkProps['to'],
    search: { view: t.view },
  })),
  ...WORKFLOW_PAGES.map((t) => ({ label: t.label, to: t.to })),
  ...HOME_TABS.map((t) => ({ label: t.label, to: '/' as LinkProps['to'], search: { tab: t.tab } })),
  ...PAPER_TABS.map((t) => ({ label: t.label, to: '/paper' as LinkProps['to'], search: { view: t.view } })),
  ...HOLDINGS_TABS.map((t) => ({
    label: t.label,
    to: '/holdings' as LinkProps['to'],
    search: { broker: 'dhan', view: t.view },
  })),
  ...ENGINE_TABS.map((t) => ({ label: t.label, to: '/engine' as LinkProps['to'], search: { tab: t.tab } })),
  ...SIMULATION_MODES.map((m) => ({
    label: m.label,
    to: '/simulation' as LinkProps['to'],
    search: { mode: m.mode },
  })),
  ...FINANCE_TABS.map((t) => ({
    label: t.label,
    to: '/finance' as LinkProps['to'],
    search: { view: t.view },
  })),
  ...OPTIONS_TABS.map((t) => ({ label: t.label, to: '/options' as LinkProps['to'], search: { tab: t.tab } })),
  ...SETTINGS_TABS.map((t) => ({
    label: t.label,
    to: '/settings' as LinkProps['to'],
    search: { tab: t.tab },
  })),
]
