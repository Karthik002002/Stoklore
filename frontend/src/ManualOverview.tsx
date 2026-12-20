import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AreaSeries, HistogramSeries, createChart } from 'lightweight-charts'
import { ChevronLeftIcon, ChevronRightIcon, Trash2Icon, WalletIcon } from 'lucide-react'
import { toast } from 'sonner'
import { DateField, TextField } from '@/components/form'
import {
  Button,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  Panel,
  PanelBody,
  PanelHeader,
  PanelTitle,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Stat,
  StatStrip,
  useChartColors,
} from '@/design-system'
import type { z } from 'zod'
import { balanceAdjustmentSchema } from '@/lib/schemas'
import { fmt, formatDate, inr } from '@/lib/format'
import {
  dayOfWeek,
  expectedR,
  expectedRBucket,
  isLikelyRevenge,
  lossExceededStop,
  lossStreaks,
  NSE_SESSIONS,
  recoveryFactor,
  riskStatus,
  sessionFor,
  sortinoRatio,
  sqnRating,
  systemQualityNumber,
  tradePnl,
  underwaterSeries,
  winStreaks,
} from '@/lib/manualTrades'
import {
  ACHIEVABLE_WIN_RATE,
  breakevenWinRate,
  compoundingDivergence,
  drawdownProbabilities,
  expectancyGrid,
  expectancyR,
  GRID_WIN_RATES,
  riskPaths,
  streakSurvival,
  SWEET_SPOT,
} from '@/lib/tradeMath'
import { holdingComparison, holdingPeriodRows, tradeGapRows } from '@/lib/tradeStats'
import { accountFor, accountHasCosts, accountsById, tradeNetPnl } from '@/lib/tradeCosts'
import {
  createBalanceAdjustment,
  deleteBalanceAdjustment,
  getBalanceAdjustments,
  getManualBacktestSettings,
  getTradeAccounts,
} from '@/services/api'
import type { Trade } from '@/lib/types'
import type { BalanceAdjustment } from '@/services/api'
import { GoalsSummary } from './ManualGoals'
import { ascending } from '@/lib/chartData'

/** One day's trading, as the calendar shades it. */
type DayTally = { pnl: number; wins: number; losses: number }
/** One row of a "P&L by X" breakdown. */
type BreakdownRow = { label: string; metricValue: number; count: number; winRate: number }
/** One row of the concentration lists: how much of the total sits on one name. */
type ConcentrationRow = { label: string; amount: number; count: number; pctOfTotal: number }
/** One setup's R spread. */
type RSpreadRow = { label: string; count: number; min: number; median: number; max: number }

const WEEKDAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT']
const DAY_ORDER = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const SESSION_ORDER = [...NSE_SESSIONS.map((s) => s.name), 'After hours']
const R_BUCKET_ORDER = ['-3+', '-2', '-1', '0', '1', '2', '3+']

function StatCard({
  label,
  value,
  valueClassName,
  sub,
}: {
  label: string
  value: React.ReactNode
  valueClassName?: string
  sub?: React.ReactNode
}) {
  // the value keeps its caller's colour class (text-up / text-down / ...)
  return <Stat label={label} value={<span className={valueClassName}>{value}</span>} hint={sub} />
}

// SVG/DOM charts on this page take CSS variables directly, so they follow the theme as-is.
const SVG = {
  up: 'var(--up)',
  down: 'var(--down)',
  text: 'var(--muted-foreground)',
  grid: 'color-mix(in oklab, var(--muted-foreground) 15%, transparent)',
}

function MiniChart({ data, kind }: { data: { time: string; value: number }[]; kind?: string }) {
  const COLORS = useChartColors()
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!data.length || !containerRef.current) return
    const chart = createChart(containerRef.current, {
      autoSize: true,
      layout: { background: { color: 'transparent' }, textColor: COLORS.mutedText, attributionLogo: false },
      grid: { vertLines: { visible: false }, horzLines: { color: COLORS.grid } },
      timeScale: { borderVisible: false },
      rightPriceScale: { borderVisible: false },
      localization: { priceFormatter: (p: number) => inr(p) },
    })
    if (kind === 'histogram') {
      chart.addSeries(HistogramSeries, { priceLineVisible: false }).setData(
        ascending(
          data.map((d) => ({
            time: d.time,
            value: d.value,
            color: d.value >= 0 ? COLORS.up : COLORS.down,
          })),
        ),
      )
    } else {
      const rising = (data.at(-1)?.value ?? 0) >= data[0].value
      const color = rising ? COLORS.up : COLORS.down
      chart
        .addSeries(AreaSeries, {
          lineColor: color,
          lineWidth: 2,
          topColor: COLORS.alpha(rising ? COLORS.up : COLORS.down, 0.25),
          bottomColor: 'rgba(0, 0, 0, 0)',
        })
        .setData(ascending(data))
    }
    chart.timeScale().fitContent()
    return () => chart.remove()
  }, [data, kind, COLORS])

  return (
    <div className="relative h-56">
      <div ref={containerRef} className="absolute inset-0" />
      {data.length === 0 && (
        <div className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">
          No closed trades yet.
        </div>
      )}
    </div>
  )
}

const currentMonth = () => {
  const d = new Date()
  return new Date(d.getFullYear(), d.getMonth(), 1)
}
const monthOf = (dayStr: string) => {
  const [y, m] = dayStr.split('-').map(Number)
  return new Date(y, m - 1, 1)
}

function CalendarHeatmap({
  dailyByDay,
  latestDay,
}: {
  dailyByDay: Map<string, DayTally>
  latestDay: string | null
}) {
  const [cursor, setCursor] = useState(() => (latestDay ? monthOf(latestDay) : currentMonth()))
  // Trades load async, so `latestDay` is often still null on first render (defaulting to the
  // current month above) - once it arrives, jump to it once so the calendar doesn't open on an
  // empty current month while all the data sits in some other month. Guarded so it never fights
  // the Today/prev/next buttons after that first jump.
  const autoJumped = useRef(false)
  useEffect(() => {
    if (!autoJumped.current && latestDay) {
      setCursor(monthOf(latestDay))
      autoJumped.current = true
    }
  }, [latestDay])
  const today = new Date()

  const year = cursor.getFullYear()
  const month = cursor.getMonth()
  const firstWeekday = new Date(year, month, 1).getDay()
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  const cells = [...Array(firstWeekday).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => i + 1)]
  const dayKey = (day: number) =>
    `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  const isToday = (day: number) =>
    day === today.getDate() && month === today.getMonth() && year === today.getFullYear()

  return (
    <div className="rounded-md border border-border bg-card p-3">
      <div className="mb-3 flex items-center justify-between">
        <Button
          size="sm"
          variant="outline"
          onClick={() => setCursor(new Date(today.getFullYear(), today.getMonth(), 1))}
        >
          Today
        </Button>
        <h3 className="text-sm font-semibold">
          {cursor.toLocaleString('en-US', { month: 'long', year: 'numeric' })}
        </h3>
        <div className="flex gap-1">
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Previous month"
            onClick={() => setCursor(new Date(year, month - 1, 1))}
          >
            <ChevronLeftIcon className="size-4" />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Next month"
            onClick={() => setCursor(new Date(year, month + 1, 1))}
          >
            <ChevronRightIcon className="size-4" />
          </Button>
        </div>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-[12px] text-muted-foreground">
        {WEEKDAYS.map((d) => (
          <div key={d} className="py-1">
            {d}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {cells.map((day, i) => {
          if (day == null) return <div key={`empty-${i}`} />
          const entry = dailyByDay.get(dayKey(day))
          const up = entry && entry.pnl >= 0
          return (
            <div
              key={day}
              className={`flex min-h-14 flex-col items-start justify-between rounded-lg p-1.5 text-xs ${
                entry ? (up ? 'bg-success/10' : 'bg-destructive/10') : 'bg-muted/30'
              } ${isToday(day) ? 'ring-1 ring-primary' : ''}`}
            >
              <span className="text-muted-foreground">{day}</span>
              {entry && (
                <span className={`self-end font-medium tabular-nums ${up ? 'text-up' : 'text-down'}`}>
                  {inr(entry.pnl)}
                </span>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

// Groups closed trades by an arbitrary key (setup / day-of-week / session) and reduces each
// group to avg P&L + win rate - the one shape every "which of these is actually working" chart
// in this file needs (see docs/manual-backtesting-improvement-plan.md #1 and #5).
function computeBreakdownRows(trades: Trade[], keyFn: (t: Trade) => string | null | undefined) {
  const groups = new Map<string, Trade[]>()
  trades.forEach((t) => {
    const key = keyFn(t) || 'Untagged'
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)?.push(t)
  })
  return [...groups.entries()].map(([label, group]) => {
    const groupPnls = group.map((t) => tradePnl(t) ?? 0)
    const avgPnl = Math.round((groupPnls.reduce((s, p) => s + p, 0) / group.length) * 100) / 100
    const winRate = Math.round((groupPnls.filter((p) => p > 0).length / group.length) * 1000) / 10
    return { label, count: group.length, metricValue: avgPnl, winRate }
  })
}

function sortByOrder<T extends { label: string }>(rows: T[], order: string[]) {
  return [...rows].sort((a, b) => order.indexOf(a.label) - order.indexOf(b.label))
}

function BreakdownCard({ title, rows }: { title: string; rows: BreakdownRow[] }) {
  const maxAbs = Math.max(...rows.map((r) => Math.abs(r.metricValue)), 0.01)
  return (
    <Panel>
      <PanelHeader>
        <PanelTitle>{title}</PanelTitle>
      </PanelHeader>
      <PanelBody className="p-3">
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">No closed trades yet.</p>
        ) : (
          <div className="space-y-3">
            {rows.map((r) => (
              <div key={r.label} className="space-y-1">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium">{r.label}</span>
                  <span className="text-xs text-muted-foreground">
                    {r.count} trade{r.count === 1 ? '' : 's'} · {r.winRate}% WR
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
                    <div
                      className={`h-full rounded-full ${r.metricValue >= 0 ? 'bg-up' : 'bg-down'}`}
                      style={{ width: `${(Math.abs(r.metricValue) / maxAbs) * 100}%` }}
                    />
                  </div>
                  <span
                    className={`w-20 shrink-0 text-right text-xs tabular-nums ${r.metricValue >= 0 ? 'text-up' : 'text-down'}`}
                  >
                    {inr(r.metricValue)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </PanelBody>
    </Panel>
  )
}

function RDistributionCard({ rows }: { rows: { bucket: string; count: number }[] }) {
  const maxCount = Math.max(...rows.map((r) => r.count), 1)
  return (
    <Panel>
      <PanelHeader>
        <PanelTitle>R-multiple distribution</PanelTitle>
      </PanelHeader>
      <PanelBody className="p-3">
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Set an "Ideal risk ₹" when logging a trade to see this.
          </p>
        ) : (
          <div className="space-y-2">
            {rows.map((r) => (
              <div key={r.bucket} className="flex items-center gap-2">
                <span className="w-10 shrink-0 text-xs font-medium tabular-nums">{r.bucket}R</span>
                <div className="h-4 flex-1 overflow-hidden rounded bg-muted">
                  <div
                    className={`h-full ${r.bucket.startsWith('-') ? 'bg-down' : 'bg-up'}`}
                    style={{ width: `${(r.count / maxCount) * 100}%` }}
                  />
                </div>
                <span className="w-6 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
                  {r.count}
                </span>
              </div>
            ))}
          </div>
        )}
      </PanelBody>
    </Panel>
  )
}

// --- Concentration: where losses actually bleed from, and how much of the profit rides on a --
// --- handful of outlier winners - both matter more than a plain avg-P&L-per-group breakdown ---

// Groups trades (losers-only, or winners-only) by an arbitrary key and reduces each group to its
// share of the group's total ₹ - the "which setup/symbol/session actually drives this" view, as
// opposed to BreakdownCard's avg-P&L-per-group (which mixes winners and losers together).
function computeConcentration(trades: Trade[], keyFn: (t: Trade) => string | null | undefined) {
  const total = trades.reduce((s, t) => s + Math.abs(tradePnl(t) ?? 0), 0)
  const groups = new Map<string, Trade[]>()
  trades.forEach((t) => {
    const key = keyFn(t) || 'Untagged'
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)?.push(t)
  })
  return [...groups.entries()]
    .map(([label, group]) => {
      const amount = Math.round(group.reduce((s, t) => s + Math.abs(tradePnl(t) ?? 0), 0) * 100) / 100
      return {
        label,
        count: group.length,
        amount,
        pctOfTotal: total > 0 ? Math.round((amount / total) * 1000) / 10 : 0,
      }
    })
    .sort((a, b) => b.amount - a.amount)
}

// Tags aren't mutually exclusive (a trade can carry several), so this flattens across every
// losing trade's tag list rather than grouping by one key per trade.
function computeTagLossFrequency(losingTrades: Trade[]) {
  const totalLoss = losingTrades.reduce((s, t) => s + Math.abs(tradePnl(t) ?? 0), 0)
  const byTag = new Map<string, { count: number; amount: number }>()
  losingTrades.forEach((t) => {
    const lossAbs = Math.abs(tradePnl(t) ?? 0)
    ;(t.tags ?? []).forEach((tag) => {
      const entry = byTag.get(tag) ?? { count: 0, amount: 0 }
      entry.count += 1
      entry.amount += lossAbs
      byTag.set(tag, entry)
    })
  })
  return [...byTag.entries()]
    .map(([label, { count, amount }]) => ({
      label,
      count,
      amount: Math.round(amount * 100) / 100,
      pctOfTotal: totalLoss > 0 ? Math.round((amount / totalLoss) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 8)
}

function ConcentrationList({ rows, tone }: { rows: ConcentrationRow[]; tone?: 'up' | 'down' }) {
  if (rows.length === 0) return <p className="text-sm text-muted-foreground">No trades yet.</p>
  const maxAmount = Math.max(...rows.map((r) => r.amount), 0.01)
  const barClass = tone === 'up' ? 'bg-up' : 'bg-down'
  const textClass = tone === 'up' ? 'text-up' : 'text-down'
  return (
    <div className="space-y-3">
      {rows.map((r) => (
        <div key={r.label} className="space-y-1">
          <div className="flex items-center justify-between text-sm">
            <span className="font-medium">{r.label}</span>
            <span className="text-xs text-muted-foreground">
              {r.count} trade{r.count === 1 ? '' : 's'} · {r.pctOfTotal}% of{' '}
              {tone === 'up' ? 'profit' : 'loss'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
              <div
                className={`h-full rounded-full ${barClass}`}
                style={{ width: `${(r.amount / maxAmount) * 100}%` }}
              />
            </div>
            <span className={`w-20 shrink-0 text-right text-xs tabular-nums ${textClass}`}>
              {inr(r.amount)}
            </span>
          </div>
        </div>
      ))}
    </div>
  )
}

const CONCENTRATION_DIMENSIONS: Record<
  string,
  { label: string; keyFn: (t: Trade) => string | null | undefined }
> = {
  setup: { label: 'Setup', keyFn: (t) => t.setup },
  symbol: { label: 'Symbol', keyFn: (t) => t.symbol },
  session: { label: 'Session', keyFn: sessionFor },
  day: { label: 'Day of week', keyFn: dayOfWeek },
  emotion: { label: 'Emotion', keyFn: (t) => t.emotion },
}

function ConcentrationCard({
  title,
  trades,
  tone,
}: {
  title: string
  trades: Trade[]
  tone?: 'up' | 'down'
}) {
  const [dimension, setDimension] = useState<keyof typeof CONCENTRATION_DIMENSIONS>('setup')
  const rows = useMemo(
    () => computeConcentration(trades, CONCENTRATION_DIMENSIONS[dimension].keyFn).slice(0, 8),
    [trades, dimension],
  )
  return (
    <Panel>
      <PanelHeader>
        <PanelTitle>{title}</PanelTitle>
        <span className="flex-1" />
        <Select value={dimension} onValueChange={(v) => setDimension(String(v))}>
          <SelectTrigger size="sm" className="w-36">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(CONCENTRATION_DIMENSIONS).map(([key, d]) => (
              <SelectItem key={key} value={key}>
                {d.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </PanelHeader>
      <PanelBody className="p-3">
        <ConcentrationList rows={rows} tone={tone} />
      </PanelBody>
    </Panel>
  )
}

function TagLossCard({ losingTrades }: { losingTrades: Trade[] }) {
  const rows = useMemo(() => computeTagLossFrequency(losingTrades), [losingTrades])
  return (
    <Panel>
      <PanelHeader>
        <PanelTitle>Most common tags in losing trades</PanelTitle>
      </PanelHeader>
      <PanelBody className="p-3">
        <ConcentrationList rows={rows} tone="down" />
      </PanelBody>
    </Panel>
  )
}

// --- R-multiple spread by setup: min/median/max, not just an average - a setup that's "good on
// average" but wildly inconsistent looks very different from one that's reliably okay. ----------
function computeRSpreadBySetup(riskTrades: Trade[]) {
  const groups = new Map<string, number[]>()
  riskTrades.forEach((t) => {
    const r = expectedR(t)
    if (r == null) return
    const key = t.setup || 'Untagged'
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)?.push(r)
  })
  return [...groups.entries()]
    .map(([label, rs]) => {
      const sorted = [...rs].sort((a, b) => a - b)
      const mid = Math.floor(sorted.length / 2)
      const median =
        sorted.length % 2 ? sorted[mid] : Math.round(((sorted[mid - 1] + sorted[mid]) / 2) * 100) / 100
      return { label, count: rs.length, min: sorted[0], median, max: sorted.at(-1) ?? sorted[0] }
    })
    .sort((a, b) => b.median - a.median)
}

function RSpreadCard({ rows }: { rows: RSpreadRow[] }) {
  const clamp = (r: number) => Math.max(-3, Math.min(3, r))
  const pos = (r: number) => ((clamp(r) + 3) / 6) * 100
  return (
    <Panel>
      <PanelHeader>
        <PanelTitle>R-multiple spread by setup</PanelTitle>
      </PanelHeader>
      <PanelBody className="p-3">
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">Set an "Ideal risk ₹" to see this.</p>
        ) : (
          <div className="space-y-3">
            {rows.map((r) => (
              <div key={r.label} className="space-y-1">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium">{r.label}</span>
                  <span className="text-xs text-muted-foreground">
                    {r.count} trade{r.count === 1 ? '' : 's'} · median {r.median}R
                  </span>
                </div>
                <div className="relative h-2 rounded-full bg-muted">
                  <div className="absolute inset-y-0 left-1/2 w-px bg-border" />
                  <div
                    className="absolute inset-y-0 rounded-full bg-primary/30"
                    style={{ left: `${pos(r.min)}%`, width: `${Math.max(pos(r.max) - pos(r.min), 1)}%` }}
                  />
                  <div
                    className="absolute top-1/2 size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary"
                    style={{ left: `${pos(r.median)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </PanelBody>
    </Panel>
  )
}

// --- Monthly P&L grid: a year x month tearsheet-style table, complementing the daily calendar --
const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function MonthlyReturnsGrid({ monthlyByMonth }: { monthlyByMonth: Map<string, number> }) {
  const years = [...new Set([...monthlyByMonth.keys()].map((m) => m.slice(0, 4)))].sort()
  if (years.length === 0) return <p className="text-sm text-muted-foreground">No closed trades yet.</p>
  return (
    <div className="overflow-x-auto">
      <div className="grid min-w-[640px] grid-cols-[3rem_repeat(12,1fr)_4.5rem] gap-1 text-xs">
        <div />
        {MONTH_LABELS.map((m) => (
          <div key={m} className="text-center text-muted-foreground">
            {m}
          </div>
        ))}
        <div className="text-center text-muted-foreground">Total</div>
        {years.map((year) => {
          let yearTotal = 0
          const cells = MONTH_LABELS.map((_, i) => {
            const key = `${year}-${String(i + 1).padStart(2, '0')}`
            const pnl = monthlyByMonth.get(key)
            if (pnl != null) yearTotal += pnl
            return (
              <div
                key={key}
                className={`rounded p-1.5 text-center tabular-nums ${
                  pnl == null
                    ? 'bg-muted/30 text-muted-foreground'
                    : pnl >= 0
                      ? 'bg-success/10 text-up'
                      : 'bg-destructive/10 text-down'
                }`}
              >
                {pnl == null ? '—' : inr(pnl)}
              </div>
            )
          })
          return (
            <Fragment key={year}>
              <div className="flex items-center font-medium">{year}</div>
              {cells}
              <div
                className={`flex items-center justify-center font-medium tabular-nums ${
                  yearTotal >= 0 ? 'text-up' : 'text-down'
                }`}
              >
                {inr(yearTotal)}
              </div>
            </Fragment>
          )
        })}
      </div>
    </div>
  )
}

// --- Risk & expectancy modelling -------------------------------------------------------------
// These six views are forward-looking (what your numbers *imply*), not more reductions of trades
// already taken - the math lives in lib/tradeMath.js. They're drawn as inline SVG rather than
// through MiniChart/lightweight-charts on purpose: every axis here is a trade count or an R
// multiple, and lightweight-charts' x-axis is a date scale, so feeding it trade indices means
// fighting it for no gain.

const PLOT = { w: 420, h: 200, padL: 34, padR: 8, padT: 10, padB: 22 }

/** One line on a Plot. */
type PlotSeries = { label?: string; color?: string; dashed?: boolean; points: { x: number; value: number }[] }

// One small multi-series line plot. `bands` shade an x-range (the losing streak, the sweet spot),
// `markers` drop a labeled dot (where the user's own numbers actually sit).
function Plot({
  series,
  bands = [],
  markers = [],
  xTicks,
  yTicks,
  formatY = (v) => String(v),
  footer,
}: {
  series: PlotSeries[]
  /** Shaded x-ranges: the losing streak, the sweet spot. */
  bands?: { from: number; to: number; color: string; label?: string }[]
  /** A labelled dot - where the user's own numbers actually sit. */
  markers?: { x: number; value: number; label: string; color?: string }[]
  xTicks?: number[]
  yTicks?: number[]
  formatY?: (v: number) => string
  footer?: React.ReactNode
}) {
  const all = series.flatMap((s) => s.points)
  if (all.length === 0) return <p className="text-sm text-muted-foreground">Not enough data yet.</p>

  const xs = all.map((p) => p.x)
  const ys = all.map((p) => p.value)
  const x0 = Math.min(...xs)
  const x1 = Math.max(...xs)
  const y0 = Math.min(...ys, ...(yTicks ?? []))
  const y1 = Math.max(...ys, ...(yTicks ?? []))
  const sx = (x: number) => PLOT.padL + ((x - x0) / (x1 - x0 || 1)) * (PLOT.w - PLOT.padL - PLOT.padR)
  const sy = (y: number) =>
    PLOT.h - PLOT.padB - ((y - y0) / (y1 - y0 || 1)) * (PLOT.h - PLOT.padT - PLOT.padB)

  return (
    <div>
      <svg viewBox={`0 0 ${PLOT.w} ${PLOT.h}`} className="h-52 w-full" role="img">
        {bands.map((b) => (
          <rect
            key={`${b.from}-${b.to}`}
            x={sx(b.from)}
            y={PLOT.padT}
            width={Math.max(sx(b.to) - sx(b.from), 1)}
            height={PLOT.h - PLOT.padT - PLOT.padB}
            fill={b.color}
          />
        ))}
        {(yTicks ?? []).map((t) => (
          <g key={t}>
            <line
              x1={PLOT.padL}
              x2={PLOT.w - PLOT.padR}
              y1={sy(t)}
              y2={sy(t)}
              stroke={SVG.grid}
              strokeDasharray={t === 0 || t === 100 ? '3 3' : undefined}
            />
            <text x={4} y={sy(t) + 3} fontSize="8" fill={SVG.text}>
              {formatY(t)}
            </text>
          </g>
        ))}
        {(xTicks ?? []).map((t) => (
          <text key={t} x={sx(t)} y={PLOT.h - 6} fontSize="8" fill={SVG.text} textAnchor="middle">
            {t}
          </text>
        ))}
        {series.map((s) => (
          <polyline
            key={s.label}
            fill="none"
            stroke={s.color}
            strokeWidth="1.75"
            strokeDasharray={s.dashed ? '5 3' : undefined}
            points={s.points.map((p) => `${sx(p.x)},${sy(p.value)}`).join(' ')}
          />
        ))}
        {markers.map((m) => (
          <g key={m.label}>
            <circle cx={sx(m.x)} cy={sy(m.value)} r="3.5" fill={m.color} />
            <text
              x={sx(m.x)}
              y={sy(m.value) - 6}
              fontSize="8"
              fill={m.color}
              textAnchor="middle"
              fontWeight="600"
            >
              {m.label}
            </text>
          </g>
        ))}
      </svg>
      {footer}
    </div>
  )
}

function Legend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {items.map((i) => (
        <span key={i.label} className="flex items-center gap-1.5">
          <span className="h-0.5 w-4 rounded-full" style={{ background: i.color }} />
          {i.label}
        </span>
      ))}
    </div>
  )
}

function ModelCard({
  title,
  hint,
  children,
}: {
  title: string
  hint?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <Panel>
      <PanelHeader>
        <PanelTitle>{title}</PanelTitle>
      </PanelHeader>
      <PanelBody className="p-3">
        {hint && <p className="mt-0.5 mb-2 text-xs text-muted-foreground">{hint}</p>}
        {children}
      </PanelBody>
    </Panel>
  )
}

// `1` Expectancy heatmap - win rate x payoff, shaded by expectancy in R, with the user's own
// cell ringed. CSS grid, same approach as MonthlyReturnsGrid, no charting library involved.
function ExpectancyGridCard({ winRate, payoff }: { winRate: number; payoff: number }) {
  const rows = useMemo(() => expectancyGrid(), [])
  const maxAbs = 4
  const userCol = GRID_WIN_RATES.reduce(
    (best, w, i) => (Math.abs(w - winRate) < Math.abs(GRID_WIN_RATES[best] - winRate) ? i : best),
    0,
  )
  return (
    <ModelCard
      title="Expectancy by win rate × payoff"
      hint="Expectancy in R per trade. Anything at or below 0 loses money no matter how it feels — your own numbers are ringed."
    >
      <div className="overflow-x-auto">
        <div className="min-w-[380px]">
          <div className="grid grid-cols-[2.5rem_repeat(8,1fr)] gap-0.5 text-[11px]">
            <div />
            {GRID_WIN_RATES.map((w) => (
              <div key={w} className="text-center text-muted-foreground">
                {Math.round(w * 100)}%
              </div>
            ))}
            {[...rows].reverse().map((row) => {
              const isUserRow =
                Math.abs(row.payoff - payoff) === Math.min(...rows.map((r) => Math.abs(r.payoff - payoff)))
              return (
                <Fragment key={row.payoff}>
                  <div className="flex items-center justify-end pr-1 text-muted-foreground">
                    {row.payoff}R
                  </div>
                  {row.cells.map((c, i) => (
                    <div
                      key={c.winRate}
                      title={`${Math.round(c.winRate * 100)}% win rate at ${row.payoff}R → ${c.value}R per trade`}
                      className={`rounded py-1.5 text-center tabular-nums ${
                        isUserRow && i === userCol ? 'ring-2 ring-primary ring-offset-1 ring-offset-card' : ''
                      }`}
                      style={{
                        background:
                          c.value >= 0
                            ? `color-mix(in srgb, var(--color-up) ${Math.min((c.value / maxAbs) * 100, 90)}%, transparent)`
                            : `color-mix(in srgb, var(--color-down) ${Math.min((Math.abs(c.value) / 1) * 60, 90)}%, transparent)`,
                      }}
                    >
                      {c.value > 0 ? '+' : ''}
                      {c.value}
                    </div>
                  ))}
                </Fragment>
              )
            })}
          </div>
        </div>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        At {Math.round(payoff * 100) / 100}R you need to win more than{' '}
        <span className="font-medium text-foreground">
          {Math.round(breakevenWinRate(payoff) * 1000) / 10}%
        </span>{' '}
        just to break even.
      </p>
    </ModelCard>
  )
}

// `2` Worst case, run forward: your own longest losing streak happening again from here.
function StreakSurvivalCard({
  winRate,
  payoff,
  riskPct,
  streakLen,
}: {
  winRate: number
  payoff: number
  riskPct: number
  streakLen: number
}) {
  const sim = useMemo(
    () => streakSurvival({ winRate, payoff, riskPct, streakLen, trades: 75 }),
    [winRate, payoff, riskPct, streakLen],
  )
  return (
    <ModelCard
      title="Surviving your longest losing streak"
      hint={`${streakLen} losses back to back at ${riskPct}% risk, then trading on at your own expectancy.`}
    >
      <Plot
        series={[{ label: 'Account', points: sim.points, color: SVG.text }]}
        bands={[
          { from: 0, to: streakLen, color: 'color-mix(in oklab, var(--down) 12%, transparent)' },
          { from: streakLen, to: 75, color: 'color-mix(in oklab, var(--up) 10%, transparent)' },
        ]}
        xTicks={[0, 15, 30, 45, 60, 75]}
        yTicks={[Math.floor(sim.trough / 10) * 10, 100, Math.ceil((sim.points.at(-1)?.value ?? 0) / 10) * 10]}
        formatY={(v) => `${v}%`}
      />
      <p className="mt-1 text-xs text-muted-foreground">
        Bottoms out at <span className="font-medium text-down">{Math.round(sim.trough * 10) / 10}%</span> of
        the account.{' '}
        {sim.recoveredAt
          ? `Back to breakeven ${sim.recoveredAt - streakLen} trades after the streak ends.`
          : 'At this expectancy it never gets back to breakeven — the edge, not the streak, is the problem.'}
      </p>
    </ModelCard>
  )
}

// `3` One trade sequence, three position sizes.
const RISK_LEVELS = [0.5, 1, 2]
const RISK_COLORS = ['var(--up)', 'var(--chart-1)', 'var(--down)']

function RiskPathsCard({ winRate, payoff }: { winRate: number; payoff: number }) {
  const paths = useMemo(
    () => riskPaths({ winRate, payoff, riskPcts: RISK_LEVELS, trades: 100 }),
    [winRate, payoff],
  )
  return (
    <ModelCard
      title="Same trades, different position size"
      hint="One simulated sequence at your win rate and payoff, sized three ways — only the risk per trade differs."
    >
      <Plot
        series={paths.map((p, i) => ({
          label: `${p.riskPct}%`,
          points: p.points,
          color: RISK_COLORS[i],
          dashed: i === 1,
        }))}
        xTicks={[0, 20, 40, 60, 80, 100]}
        yTicks={[0, 100, 200, 300]}
        formatY={(v) => `${v}%`}
      />
      <Legend items={RISK_LEVELS.map((r, i) => ({ label: `${r}% risk`, color: RISK_COLORS[i] }))} />
    </ModelCard>
  )
}

// `4` Bigger targets get hit less often - an empirical rule of thumb, with the user's point on it.
function AchievableWinRateCard({ winRate, payoff }: { winRate: number; payoff: number }) {
  const points = ACHIEVABLE_WIN_RATE.map((p) => ({ x: p.payoff, value: p.winRate }))
  const breakeven = ACHIEVABLE_WIN_RATE.map((p) => ({
    x: p.payoff,
    value: Math.round(breakevenWinRate(p.payoff) * 1000) / 10,
  }))
  return (
    <ModelCard
      title="Achievable win rate vs target size"
      hint="Rule of thumb, not a computed fit: the further the target, the less often it's reached. Below the dashed line the payoff can't pay for the losers."
    >
      <Plot
        series={[
          { label: 'Typically achievable', points, color: SVG.text },
          { label: 'Breakeven', points: breakeven, color: SVG.down, dashed: true },
        ]}
        bands={[
          {
            from: SWEET_SPOT.from,
            to: SWEET_SPOT.to,
            color: 'color-mix(in oklab, var(--up) 12%, transparent)',
          },
        ]}
        markers={[
          {
            label: `you: ${Math.round(payoff * 10) / 10}R, ${Math.round(winRate * 1000) / 10}%`,
            x: Math.min(Math.max(payoff, 1), 10),
            value: Math.round(winRate * 1000) / 10,
            color: 'var(--chart-1)',
          },
        ]}
        xTicks={[1, 2, 3, 4, 5, 6, 8, 10]}
        yTicks={[0, 20, 40, 60, 80]}
        formatY={(v) => `${v}%`}
      />
      <Legend
        items={[
          { label: 'Typically achievable', color: SVG.text },
          { label: 'Breakeven win rate', color: SVG.down },
          { label: 'Sweet spot (3R–6R)', color: 'color-mix(in oklab, var(--up) 50%, transparent)' },
        ]}
      />
    </ModelCard>
  )
}

// `5` The same percentage, won or lost repeatedly, does not cancel out.
function CompoundingCard({ gainPct, lossPct }: { gainPct: number; lossPct: number }) {
  const { gains, losses } = useMemo(
    () => compoundingDivergence({ gainPct, lossPct, trades: 100 }),
    [gainPct, lossPct],
  )
  return (
    <ModelCard
      title="Why drawdowns cost more than they look"
      hint={`Your average win (${Math.round(gainPct * 100) / 100}%) and average loss (${Math.round(lossPct * 100) / 100}%) of the account, compounded 100 times each.`}
    >
      <Plot
        series={[
          { label: 'Winning', points: gains, color: SVG.up },
          { label: 'Losing', points: losses, color: SVG.down },
        ]}
        xTicks={[0, 20, 40, 60, 80, 100]}
        yTicks={[-60, -30, 0, 30, 60]}
        formatY={(v) => `${v}%`}
      />
      <p className="mt-1 text-xs text-muted-foreground">
        Losses compound toward −100% but never past it; gains have no ceiling. That asymmetry is why
        protecting the downside beats chasing the upside.
      </p>
    </ModelCard>
  )
}

// `6` Risk of a 50% drawdown by position size - Monte Carlo, see tradeMath.js for why not a formula.
const DD_RISK_LEVELS = [0.5, 1, 2, 5]

function DrawdownRiskCard({ winRate, payoff }: { winRate: number; payoff: number }) {
  const rows = useMemo(
    () => drawdownProbabilities({ winRate, payoff, riskPcts: DD_RISK_LEVELS }),
    [winRate, payoff],
  )
  return (
    <ModelCard
      title="Chance of a 50% drawdown"
      hint="2,000 simulated runs of 500 trades each, at your win rate and payoff. A 50% drawdown needs a 100% gain to undo."
    >
      <div className="space-y-2">
        {rows.map((r) => (
          <div key={r.riskPct} className="flex items-center gap-2">
            <span className="w-12 shrink-0 text-xs font-medium tabular-nums">{r.riskPct}%</span>
            <div className="h-4 flex-1 overflow-hidden rounded bg-muted">
              <div
                className={`h-full ${r.probability >= 50 ? 'bg-down' : r.probability >= 15 ? 'bg-warning' : 'bg-up'}`}
                style={{ width: `${Math.max(r.probability, 1)}%` }}
              />
            </div>
            <span className="w-10 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
              {r.probability}%
            </span>
          </div>
        ))}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        Risk per trade → probability of ruin-level drawdown.
      </p>
    </ModelCard>
  )
}

function BalanceAdjusterDialog({
  open,
  onOpenChange,
  adjustments,
  accountId,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  adjustments: BalanceAdjustment[]
  accountId: number | null
}) {
  const queryClient = useQueryClient()
  const form = useForm({
    resolver: zodResolver(balanceAdjustmentSchema),
    defaultValues: { amount: '', type: 'add', reason: '', date: '' },
  })
  const type = form.watch('type')

  useEffect(() => {
    if (open) form.reset({ amount: '', type: 'add', reason: '', date: new Date().toISOString().slice(0, 10) })
  }, [open, form])

  const create = useMutation({
    mutationFn: (values: z.output<typeof balanceAdjustmentSchema>) =>
      createBalanceAdjustment({
        amount: values.amount,
        type: values.type,
        reason: values.reason,
        adjusted_at: values.date ? new Date(values.date).toISOString() : null,
        account_id: accountId ?? null,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['balanceAdjustments'] })
      toast.success('Balance adjustment added')
      // Type and date survive - logging several adjustments in a row shouldn't re-ask for both.
      form.reset({ ...form.getValues(), amount: '', reason: '' })
    },
    onError: (e) => toast.error(e.message),
  })

  const remove = useMutation({
    mutationFn: deleteBalanceAdjustment,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['balanceAdjustments'] }),
    onError: (e) => toast.error(e.message),
  })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Balance adjustments</DialogTitle>
        </DialogHeader>
        <form onSubmit={form.handleSubmit((values) => create.mutate(values))} className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <TextField form={form} name="amount" type="number" step="0.01" min="0" placeholder="Amount ₹" />
            <DateField form={form} name="date" label="Date" />
          </div>
          {/* Two buttons rather than a Select - it's a binary choice and the sign matters enough
              to be visible without opening anything. setValue keeps it inside the form state. */}
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              variant={type === 'add' ? 'default' : 'outline'}
              className="flex-1"
              onClick={() => form.setValue('type', 'add')}
            >
              Deposit / correction (+)
            </Button>
            <Button
              type="button"
              size="sm"
              variant={type === 'subtract' ? 'default' : 'outline'}
              className="flex-1"
              onClick={() => form.setValue('type', 'subtract')}
            >
              Withdrawal / fee (−)
            </Button>
          </div>
          <TextField form={form} name="reason" placeholder="Reason (optional)" />
          <Button type="submit" className="w-full" disabled={create.isPending}>
            Add adjustment
          </Button>
        </form>

        {/* Outside the <form>: it's a list of already-saved rows, and a <button> inside a form
            defaults to type="submit" - leaving these here would make every delete also submit. */}
        {adjustments.length > 0 && (
          <div className="max-h-48 space-y-1.5 overflow-y-auto border-t pt-3">
            {adjustments.map((a) => (
              <div key={a.id} className="flex items-center justify-between text-sm">
                <span>
                  <span className={a.type === 'add' ? 'text-up' : 'text-down'}>
                    {a.type === 'add' ? '+' : '−'}
                    {inr(a.amount)}
                  </span>{' '}
                  <span className="text-muted-foreground">
                    {a.reason || '—'} · {formatDate(a.adjusted_at)}
                  </span>
                </span>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label="Delete adjustment"
                  onClick={() => remove.mutate(a.id)}
                >
                  <Trash2Icon className="size-3.5" />
                </Button>
              </div>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

export default function ManualOverview({ trades, accountId }: { trades: Trade[]; accountId: number | null }) {
  const [adjusterOpen, setAdjusterOpen] = useState(false)
  const { data: backtestSettings } = useQuery({
    queryKey: ['manualBacktestSettings'],
    queryFn: getManualBacktestSettings,
  })
  const { data: allAdjustments = [] } = useQuery({
    queryKey: ['balanceAdjustments'],
    queryFn: getBalanceAdjustments,
  })
  const { data: accounts = [] } = useQuery({ queryKey: ['tradeAccounts'], queryFn: () => getTradeAccounts() })
  const tolerancePct = backtestSettings?.risk_deviation_tolerance_pct ?? 10

  // With an account selected the balance curve starts from that account's own wallet and only
  // counts its deposits/withdrawals; across all accounts it falls back to the global opening
  // balance in Settings > Backtesting, which is what this curve meant before accounts existed.
  const account = accounts.find((a) => a.id === accountId) ?? null
  const adjustments = useMemo(
    () => (accountId == null ? allAdjustments : allAdjustments.filter((a) => a.account_id === accountId)),
    [allAdjustments, accountId],
  )
  const openingBalance = account ? account.opening_balance : (backtestSettings?.opening_balance ?? 0)

  const closed = useMemo(() => trades.filter((t) => t.exit_price != null), [trades])

  // Timing: holding period and cadence. Both read market time (see tradeStats' clock note) rather
  // than traded_at, which for a replayed trade is the day it was journaled, not the day it happened.
  const holdingRows = useMemo(() => holdingPeriodRows(closed), [closed])
  const gapRows = useMemo(() => tradeGapRows(closed), [closed])
  const holding = useMemo(() => holdingComparison(closed), [closed])

  // Closed trades only, so every P&L is a real number - the null case is an open position.
  const pnls = useMemo(() => closed.map((t) => tradePnl(t) ?? 0), [closed])
  const totalPnl = Math.round(pnls.reduce((s, p) => s + p, 0) * 100) / 100
  // The same totals after this account's costs. Reported beside the gross ones rather than instead
  // of them: the gap between the two pairs is the cost of trading, and it only reads as a cost when
  // both numbers are on screen. Zero-cost accounts make the two identical, so the net cards only
  // appear once some account actually charges something.
  const byId = useMemo(() => accountsById(accounts), [accounts])
  const anyCosts = useMemo(() => accounts.some(accountHasCosts), [accounts])
  const netPnls = useMemo(() => closed.map((t) => tradeNetPnl(t, accountFor(t, byId)) ?? 0), [closed, byId])
  const totalNetPnl = Math.round(netPnls.reduce((s, p) => s + p, 0) * 100) / 100
  const totalCosts = Math.round((totalPnl - totalNetPnl) * 100) / 100
  const avgNetPnl = closed.length ? Math.round((totalNetPnl / closed.length) * 100) / 100 : 0
  const netWins = netPnls.filter((p) => p > 0)
  const netWinRate = closed.length ? Math.round((netWins.length / closed.length) * 1000) / 10 : 0
  const netGrossProfit = netWins.reduce((s, p) => s + p, 0)
  const netGrossLoss = Math.abs(netPnls.filter((p) => p < 0).reduce((s, p) => s + p, 0))
  const netProfitFactor = netGrossLoss > 0 ? Math.round((netGrossProfit / netGrossLoss) * 1000) / 1000 : null
  const wins = pnls.filter((p) => p > 0)
  const losses = pnls.filter((p) => p < 0)
  const winRate = closed.length ? Math.round((wins.length / closed.length) * 1000) / 10 : 0
  const grossProfit = wins.reduce((s, p) => s + p, 0)
  const grossLoss = Math.abs(losses.reduce((s, p) => s + p, 0))
  const profitFactor = grossLoss > 0 ? Math.round((grossProfit / grossLoss) * 1000) / 1000 : null
  const avgPnl = closed.length ? Math.round((totalPnl / closed.length) * 100) / 100 : 0
  const avgLoss = losses.length ? Math.round((grossLoss / losses.length) * 100) / 100 : 0

  // --- Loss analysis: streaks, stop discipline, revenge-trade heuristic ----------------------
  const losingTrades = useMemo(() => closed.filter((t) => (tradePnl(t) ?? 0) < 0), [closed])
  // `closed` comes from `trades` (API returns newest-first) - reverse gives chronological order,
  // which lossStreaks/isLikelyRevenge both need.
  const closedAsc = useMemo(() => [...closed].reverse(), [closed])
  const streaks = useMemo(() => lossStreaks(closedAsc), [closedAsc])

  const lossesWithStop = useMemo(
    () => losingTrades.filter((t) => lossExceededStop(t) != null),
    [losingTrades],
  )
  const stopBreachCount = lossesWithStop.filter((t) => lossExceededStop(t)).length

  const revengeTrades = useMemo(
    () => closedAsc.filter((t, i) => isLikelyRevenge(t, closedAsc[i - 1], tolerancePct)),
    [closedAsc, tolerancePct],
  )
  const revengeLoss = Math.abs(revengeTrades.reduce((s, t) => s + Math.min(tradePnl(t) ?? 0, 0), 0))
  const revengeLossPct = grossLoss > 0 ? Math.round((revengeLoss / grossLoss) * 1000) / 10 : 0

  // Keyed by traded_at's date (the journal has one date per trade, not separate entry/exit
  // timestamps) - every daily aggregation below buckets off that same day.
  const dailyByDay = useMemo(() => {
    const byDay = new Map<string, DayTally>()
    closed.forEach((t, i) => {
      const day = t.traded_at.slice(0, 10)
      const pnl = pnls[i]
      const entry = byDay.get(day) ?? { pnl: 0, wins: 0, losses: 0 }
      entry.pnl += pnl
      if (pnl > 0) entry.wins += 1
      else if (pnl < 0) entry.losses += 1
      byDay.set(day, entry)
    })
    return byDay
  }, [closed, pnls])

  const sortedDays = useMemo(
    () => [...dailyByDay.entries()].sort(([a], [b]) => (a < b ? -1 : 1)),
    [dailyByDay],
  )

  // ponytail: lightweight-charts' HistogramSeries only plots one value per day, so wins/losses
  // render as a single net (wins - losses) bar rather than true side-by-side grouped bars like
  // the reference screenshot. Swap to a grouped-bar-capable chart if the distinction matters.
  const winLossData = sortedDays.map(([day, e]) => ({ time: day, value: e.wins - e.losses }))
  const dailyPnlData = sortedDays.map(([day, e]) => ({ time: day, value: Math.round(e.pnl * 100) / 100 }))
  let cumulative = 0
  const totalPnlData = sortedDays.map(([day, e]) => {
    cumulative += e.pnl
    return { time: day, value: Math.round(cumulative * 100) / 100 }
  })

  // --- Risk discipline: planned (ideal_risk_amount) vs actual risk - see lib/manualTrades.js ---
  const riskTrades = useMemo(() => closed.filter((t) => t.ideal_risk_amount != null), [closed])
  const riskCounts = useMemo(() => {
    const counts = { good: 0, over: 0, under: 0 }
    riskTrades.forEach((t) => {
      const status = riskStatus(t, tolerancePct)
      if (status) counts[status] += 1
    })
    return counts
  }, [riskTrades, tolerancePct])
  const avgExpectedR = riskTrades.length
    ? Math.round((riskTrades.reduce((s, t) => s + (expectedR(t) ?? 0), 0) / riskTrades.length) * 100) / 100
    : null

  // Payoff asymmetry: are losers bigger (in R) than winners on average - "cutting winners short,
  // letting losers run" shows up here as |avgLosingR| > avgWinningR.
  const riskRs = riskTrades.map(expectedR).filter((r) => r != null)
  const winningRs = riskRs.filter((r) => r > 0)
  const losingRs = riskRs.filter((r) => r < 0)
  const avgWinningR = winningRs.length
    ? Math.round((winningRs.reduce((s, r) => s + r, 0) / winningRs.length) * 100) / 100
    : null
  const avgLosingR = losingRs.length
    ? Math.round((losingRs.reduce((s, r) => s + r, 0) / losingRs.length) * 100) / 100
    : null

  // --- Profit & edge: is the edge real, or a couple of outliers carrying the average ----------
  const winningTrades = useMemo(() => closed.filter((t) => (tradePnl(t) ?? 0) > 0), [closed])
  const winStreak = useMemo(() => winStreaks(closedAsc), [closedAsc])

  const sqn = systemQualityNumber(riskRs)
  const sqnLabel = sqnRating(sqn)
  const sortino = sortinoRatio(riskRs)

  // Underwater curve from the running peak of cumulative closed-trade P&L (independent of manual
  // balance adjustments, unlike balanceEquityData below) - see manualTrades.js's underwaterSeries.
  const underwater = useMemo(() => {
    let cumulative = 0
    const values = sortedDays.map(([, e]) => {
      cumulative += e.pnl
      return Math.round(cumulative * 100) / 100
    })
    return underwaterSeries(values)
  }, [sortedDays])
  const underwaterChartData = useMemo(
    () => sortedDays.map(([day], i) => ({ time: day, value: underwater.series[i] })),
    [sortedDays, underwater],
  )
  const recovery = recoveryFactor(totalPnl, underwater.maxDrawdown)

  const top3Profit = [...winningTrades]
    .sort((a, b) => (tradePnl(b) ?? 0) - (tradePnl(a) ?? 0))
    .slice(0, 3)
    .reduce((s, t) => s + (tradePnl(t) ?? 0), 0)
  const top3ProfitPct = grossProfit > 0 ? Math.round((top3Profit / grossProfit) * 1000) / 10 : 0

  const bestDayPnl = sortedDays.length ? Math.max(...sortedDays.map(([, e]) => e.pnl)) : 0
  const bestDayProfitPct = totalPnl > 0 ? Math.round((bestDayPnl / totalPnl) * 1000) / 10 : 0
  const profitableDaysPct = sortedDays.length
    ? Math.round((sortedDays.filter(([, e]) => e.pnl > 0).length / sortedDays.length) * 100)
    : null

  const bestTrade = closed.length
    ? closed.reduce((best, t) => ((tradePnl(t) ?? 0) > (tradePnl(best) ?? 0) ? t : best))
    : null
  const worstTrade = closed.length
    ? closed.reduce((worst, t) => ((tradePnl(t) ?? 0) < (tradePnl(worst) ?? 0) ? t : worst))
    : null

  const rSpreadRows = useMemo(() => computeRSpreadBySetup(riskTrades), [riskTrades])

  const monthlyByMonth = useMemo(() => {
    const byMonth = new Map<string, number>()
    closed.forEach((t, i) => {
      const month = t.traded_at.slice(0, 7)
      byMonth.set(month, (byMonth.get(month) ?? 0) + pnls[i])
    })
    return byMonth
  }, [closed, pnls])

  // --- R-multiple distribution histogram ----------------------------------------------------
  const rDistRows = useMemo(() => {
    const counts: Record<string, number> = {}
    riskTrades.forEach((t) => {
      const bucket = expectedRBucket(t)
      if (bucket) counts[bucket] = (counts[bucket] ?? 0) + 1
    })
    return R_BUCKET_ORDER.filter((b) => counts[b]).map((bucket) => ({ bucket, count: counts[bucket] }))
  }, [riskTrades])

  // --- Setup / day-of-week / session breakdowns ---------------------------------------------
  const setupRows = useMemo(
    () => computeBreakdownRows(closed, (t) => t.setup).sort((a, b) => b.metricValue - a.metricValue),
    [closed],
  )
  const dayRows = useMemo(() => sortByOrder(computeBreakdownRows(closed, dayOfWeek), DAY_ORDER), [closed])
  const sessionRows = useMemo(
    () => sortByOrder(computeBreakdownRows(closed, sessionFor), SESSION_ORDER),
    [closed],
  )

  // --- Equity curves: cumulative Expected-R (risk-tracked trades only) and account balance ---
  const expectedREquityData = useMemo(() => {
    const byDay = new Map()
    riskTrades.forEach((t) => {
      const day = t.traded_at.slice(0, 10)
      byDay.set(day, (byDay.get(day) ?? 0) + (expectedR(t) ?? 0))
    })
    let running = 0
    return [...byDay.entries()]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([day, r]) => {
        running += r
        return { time: day, value: Math.round(running * 100) / 100 }
      })
  }, [riskTrades])

  // --- Inputs for the forward-looking models (lib/tradeMath.js) -------------------------------
  // Everything below is derived from what the user actually did, with clamps so one degenerate
  // trade can't produce a nonsense curve. Payoff prefers R multiples (which account for the
  // planned risk) and falls back to the plain ₹ ratio when no trade carries an "Ideal risk ₹".
  const model = useMemo(() => {
    const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi)
    const avgWin = wins.length ? grossProfit / wins.length : 0
    const avgLossAbs = losses.length ? grossLoss / losses.length : 0

    const payoffFromR = avgWinningR != null && avgLosingR ? avgWinningR / Math.abs(avgLosingR) : null
    const payoffFromCash = avgLossAbs > 0 ? avgWin / avgLossAbs : null
    const payoff = clamp(payoffFromR ?? payoffFromCash ?? 2, 0.2, 10)

    // Risk per trade as a % of the account: the planned risk if it's being logged, otherwise what
    // an average loss actually costs.
    const plannedRisk = riskTrades.length
      ? riskTrades.reduce((s, t) => s + (t.ideal_risk_amount ?? 0), 0) / riskTrades.length
      : null
    const base = openingBalance > 0 ? openingBalance : null
    const riskPct = base ? clamp(((plannedRisk ?? avgLossAbs) / base) * 100, 0.1, 10) : 1

    return {
      winRate: clamp(winRate / 100, 0.01, 0.99),
      payoff: Math.round(payoff * 100) / 100,
      riskPct: Math.round(riskPct * 100) / 100,
      // A trader with no losing streak yet still needs to see what one would do - 5 is a floor,
      // not a claim about their history.
      streakLen: Math.max(streaks.longest, 5),
      gainPct: base ? clamp((avgWin / base) * 100, 0.01, 20) : 1,
      lossPct: base ? clamp((avgLossAbs / base) * 100, 0.01, 20) : 1,
    }
  }, [
    winRate,
    wins.length,
    losses.length,
    grossProfit,
    grossLoss,
    avgWinningR,
    avgLosingR,
    riskTrades,
    openingBalance,
    streaks.longest,
  ])

  const balanceEquityData = useMemo(() => {
    const byDay = new Map(sortedDays.map(([day, e]) => [day, e.pnl]))
    adjustments.forEach((a) => {
      const day = a.adjusted_at.slice(0, 10)
      const delta = a.type === 'add' ? a.amount : -a.amount
      byDay.set(day, (byDay.get(day) ?? 0) + delta)
    })
    let balance = openingBalance
    return [...byDay.entries()]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([day, delta]) => {
        balance += delta
        return { time: day, value: Math.round(balance * 100) / 100 }
      })
  }, [sortedDays, adjustments, openingBalance])

  return (
    <div className="space-y-4">
      {/* Renders nothing until goals exist, so this stays out of the way for anyone not using
          them (see the Goals tab). */}
      <GoalsSummary trades={trades} />

      <StatStrip bordered>
        <StatCard
          label="Total PnL (closed)"
          value={inr(totalPnl)}
          valueClassName={totalPnl >= 0 ? 'text-up' : 'text-down'}
        />
        <StatCard label="Win rate" value={`${winRate}%`} />
        <StatCard label="Profit factor" value={profitFactor == null ? '—' : fmt(profitFactor, 3)} />
        <StatCard
          label="Avg PnL / trade"
          value={inr(avgPnl)}
          valueClassName={avgPnl >= 0 ? 'text-up' : 'text-down'}
        />
      </StatStrip>

      {anyCosts && (
        <StatStrip bordered>
          <StatCard
            label="Net PnL (after costs)"
            value={inr(totalNetPnl)}
            valueClassName={totalNetPnl >= 0 ? 'text-up' : 'text-down'}
            sub={`${inr(totalCosts)} of slippage, brokerage and charges`}
          />
          <StatCard label="Net win rate" value={`${netWinRate}%`} />
          <StatCard
            label="Net profit factor"
            value={netProfitFactor == null ? '—' : fmt(netProfitFactor, 3)}
          />
          <StatCard
            label="Avg net / trade"
            value={inr(avgNetPnl)}
            valueClassName={avgNetPnl >= 0 ? 'text-up' : 'text-down'}
          />
        </StatStrip>
      )}

      {riskTrades.length > 0 ? (
        <StatStrip bordered>
          <StatCard label="Trades w/ planned risk" value={riskTrades.length} />
          <StatCard
            label="Avg Expected R"
            value={`${avgExpectedR}R`}
            valueClassName={(avgExpectedR ?? 0) >= 0 ? 'text-up' : 'text-down'}
          />
          <StatCard
            label="Good risk sizing"
            value={`${Math.round((riskCounts.good / riskTrades.length) * 100)}%`}
          />
          <StatCard label="Over / under-risked" value={`${riskCounts.over} / ${riskCounts.under}`} />
        </StatStrip>
      ) : (
        <p className="text-sm text-muted-foreground">
          Set an "Ideal risk ₹" when logging a trade to unlock risk-discipline metrics (Expected R, good vs.
          over/under-risked sizing).
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel>
          <PanelHeader>
            <PanelTitle>Daily Wins/Losses</PanelTitle>
          </PanelHeader>
          <PanelBody className="p-3">
            <MiniChart data={winLossData} kind="histogram" />
          </PanelBody>
        </Panel>
        <Panel>
          <PanelHeader>
            <PanelTitle>Total PnL</PanelTitle>
          </PanelHeader>
          <PanelBody className="p-3">
            <MiniChart data={totalPnlData} kind="area" />
          </PanelBody>
        </Panel>
        <Panel>
          <PanelHeader>
            <PanelTitle>Daily PnL</PanelTitle>
          </PanelHeader>
          <PanelBody className="p-3">
            <MiniChart data={dailyPnlData} kind="histogram" />
          </PanelBody>
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel>
          <PanelHeader>
            <PanelTitle>Expected-R Equity Curve</PanelTitle>
          </PanelHeader>
          <PanelBody className="p-3">
            <MiniChart data={expectedREquityData} kind="area" />
          </PanelBody>
        </Panel>
        <Panel>
          <PanelHeader>
            <PanelTitle>Account Balance</PanelTitle>
            <span className="flex-1" />
            <Button size="sm" variant="outline" onClick={() => setAdjusterOpen(true)}>
              <WalletIcon className="size-3.5" />
              Adjust
            </Button>
          </PanelHeader>
          <PanelBody className="p-3">
            <MiniChart data={balanceEquityData} kind="area" />
          </PanelBody>
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <RDistributionCard rows={rDistRows} />
        <BreakdownCard title="Avg P&L by setup" rows={setupRows} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <BreakdownCard title="Avg P&L by day of week" rows={dayRows} />
        <BreakdownCard title="Avg P&L by session" rows={sessionRows} />
      </div>

      <Panel>
        <PanelHeader>
          <PanelTitle>Timing</PanelTitle>
        </PanelHeader>
        <PanelBody className="space-y-3 p-3">
          <p className="text-2xs text-muted-foreground">
            How long positions are held, and how long you wait between them. The first pair asks whether you
            cut winners short; the second whether trading more often makes you money.
          </p>

          <StatStrip bordered>
            <StatCard
              label="Median hold · winners"
              value={holding.winMedian == null ? '—' : `${fmt(holding.winMedian, 1)} bars`}
            />
            <StatCard
              label="Median hold · losers"
              value={holding.lossMedian == null ? '—' : `${fmt(holding.lossMedian, 1)} bars`}
            />
            <StatCard
              label="Hold edge"
              value={
                holding.edge == null ? '—' : `${holding.edge > 0 ? '+' : ''}${fmt(holding.edge, 1)} bars`
              }
              valueClassName={holding.edge == null ? '' : holding.edge >= 0 ? 'text-up' : 'text-down'}
              sub={
                holding.edge == null
                  ? undefined
                  : holding.edge >= 0
                    ? 'Winners held longer — the healthy direction'
                    : 'Winners cut shorter than losers'
              }
            />
            <StatCard
              label="Trades measured"
              value={`${holding.covered}/${holding.total}`}
              sub={
                holding.covered < holding.total ? 'Rest have no context snapshot' : 'Whole journal covered'
              }
            />
          </StatStrip>

          <div className="grid gap-4 lg:grid-cols-2">
            <BreakdownCard title="Avg P&L by holding period" rows={holdingRows} />
            <BreakdownCard title="Avg P&L by gap since last trade" rows={gapRows} />
          </div>

          <p className="text-xs text-muted-foreground">
            Holding period is measured in bars, from each trade's stored context snapshot — the only clock
            that is valid for replayed trades, which are journaled at today's date but exit on their replayed
            one. The gap is measured between consecutive exits.
          </p>
        </PanelBody>
      </Panel>

      <Panel>
        <PanelHeader>
          <PanelTitle>Profit & edge</PanelTitle>
        </PanelHeader>
        <PanelBody className="space-y-3 p-3">
          <p className="text-2xs text-muted-foreground">
            Is the edge real, or a couple of outlier trades carrying the average? Risk-adjusted and
            concentration metrics, not just win rate.
          </p>

          <StatStrip bordered>
            <StatCard label="SQN" value={sqn == null ? '—' : fmt(sqn, 2)} sub={sqnLabel ?? undefined} />
            <StatCard label="Sortino (R-based)" value={sortino == null ? '—' : fmt(sortino, 2)} />
            <StatCard label="Recovery factor" value={recovery == null ? '—' : fmt(recovery, 2)} />
            <StatCard label="Max drawdown" value={inr(underwater.maxDrawdown)} valueClassName="text-down" />
          </StatStrip>

          <StatStrip bordered>
            <StatCard label="Longest winning streak" value={winStreak.longest} />
            <StatCard label="Top-3 trades % of profit" value={grossProfit > 0 ? `${top3ProfitPct}%` : '—'} />
            <StatCard
              label="Best day % of total profit"
              value={totalPnl > 0 ? `${bestDayProfitPct}%` : '—'}
            />
            <StatCard
              label="Profitable days"
              value={profitableDaysPct == null ? '—' : `${profitableDaysPct}%`}
            />
          </StatStrip>

          <StatStrip bordered>
            <StatCard
              label="Best trade"
              value={bestTrade ? inr(tradePnl(bestTrade)) : '—'}
              valueClassName="text-up"
              sub={bestTrade ? `${bestTrade.symbol} · ${formatDate(bestTrade.traded_at)}` : undefined}
            />
            <StatCard
              label="Worst trade"
              value={worstTrade ? inr(tradePnl(worstTrade)) : '—'}
              valueClassName="text-down"
              sub={worstTrade ? `${worstTrade.symbol} · ${formatDate(worstTrade.traded_at)}` : undefined}
            />
          </StatStrip>

          <Panel>
            <PanelHeader>
              <PanelTitle>Underwater (drawdown from peak)</PanelTitle>
            </PanelHeader>
            <PanelBody className="p-3">
              <MiniChart data={underwaterChartData} kind="histogram" />
            </PanelBody>
          </Panel>

          <div className="grid gap-4 lg:grid-cols-2">
            <ConcentrationCard title="Profit concentration" trades={winningTrades} tone="up" />
            <RSpreadCard rows={rSpreadRows} />
          </div>

          <Panel>
            <PanelHeader>
              <PanelTitle>Monthly P&L</PanelTitle>
            </PanelHeader>
            <PanelBody className="p-3">
              <MonthlyReturnsGrid monthlyByMonth={monthlyByMonth} />
            </PanelBody>
          </Panel>
        </PanelBody>
      </Panel>

      <Panel>
        <PanelHeader>
          <PanelTitle>Loss analysis</PanelTitle>
        </PanelHeader>
        <PanelBody className="space-y-3 p-3">
          <p className="text-2xs text-muted-foreground">
            Where losses actually concentrate - fixing what's here does more for the bottom line than chasing
            more winners.
          </p>

          <StatStrip bordered>
            <StatCard label="Losing trades" value={losingTrades.length} />
            <StatCard label="Avg loss" value={inr(avgLoss)} valueClassName="text-down" />
            <StatCard label="Longest losing streak" value={streaks.longest} />
            <StatCard
              label="Current streak"
              value={streaks.current}
              valueClassName={streaks.current > 0 ? 'text-down' : ''}
            />
          </StatStrip>

          <StatStrip bordered>
            <StatCard
              label="Stop not honored"
              value={lossesWithStop.length ? `${stopBreachCount}/${lossesWithStop.length}` : '—'}
            />
            <StatCard label="Likely revenge trades" value={revengeTrades.length} />
            <StatCard
              label="Loss from revenge trades"
              value={grossLoss > 0 ? `${revengeLossPct}%` : '—'}
              valueClassName="text-down"
            />
            <StatCard
              label="Avg losing R / winning R"
              value={avgLosingR != null && avgWinningR != null ? `${avgLosingR}R / ${avgWinningR}R` : '—'}
              valueClassName={
                avgLosingR != null && avgWinningR != null && Math.abs(avgLosingR) > avgWinningR
                  ? 'text-down'
                  : ''
              }
            />
          </StatStrip>

          <div className="grid gap-4 lg:grid-cols-2">
            <ConcentrationCard title="Loss concentration" trades={losingTrades} tone="down" />
            <TagLossCard losingTrades={losingTrades} />
          </div>
        </PanelBody>
      </Panel>

      <Panel>
        <PanelHeader>
          <PanelTitle>Risk &amp; expectancy</PanelTitle>
        </PanelHeader>
        <PanelBody className="space-y-3 p-3">
          <p className="text-2xs text-muted-foreground">
            The only forward-looking section here — everything above measures trades you already took, these
            ask what your numbers imply about the ones you haven't. Driven by your actual win rate ({winRate}
            %), payoff ({model.payoff}R) and risk per trade ({model.riskPct}%).
          </p>

          {closed.length < 5 ? (
            <p className="text-sm text-muted-foreground">
              Needs at least 5 closed trades — below that the win rate and payoff are too noisy to model
              anything useful from.
            </p>
          ) : (
            <>
              <StatStrip bordered>
                <StatCard
                  label="Expectancy / trade"
                  value={`${Math.round(expectancyR(model.winRate, model.payoff) * 100) / 100}R`}
                  valueClassName={expectancyR(model.winRate, model.payoff) >= 0 ? 'text-up' : 'text-down'}
                />
                <StatCard
                  label="Breakeven win rate"
                  value={`${Math.round(breakevenWinRate(model.payoff) * 1000) / 10}%`}
                  sub={`you: ${winRate}%`}
                />
                <StatCard label="Payoff ratio" value={`${model.payoff}R`} />
                <StatCard label="Risk / trade" value={`${model.riskPct}%`} />
              </StatStrip>

              <div className="grid gap-4 lg:grid-cols-2">
                <ExpectancyGridCard winRate={model.winRate} payoff={model.payoff} />
                <StreakSurvivalCard
                  winRate={model.winRate}
                  payoff={model.payoff}
                  riskPct={model.riskPct}
                  streakLen={model.streakLen}
                />
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <RiskPathsCard winRate={model.winRate} payoff={model.payoff} />
                <AchievableWinRateCard winRate={model.winRate} payoff={model.payoff} />
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <CompoundingCard gainPct={model.gainPct} lossPct={model.lossPct} />
                <DrawdownRiskCard winRate={model.winRate} payoff={model.payoff} />
              </div>
            </>
          )}
        </PanelBody>
      </Panel>

      <CalendarHeatmap dailyByDay={dailyByDay} latestDay={sortedDays.at(-1)?.[0] ?? null} />

      <BalanceAdjusterDialog
        open={adjusterOpen}
        onOpenChange={setAdjusterOpen}
        adjustments={adjustments}
        accountId={accountId}
      />
    </div>
  )
}
