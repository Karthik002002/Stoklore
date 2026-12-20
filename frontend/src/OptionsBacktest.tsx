// /options?tab=backtest - the end-of-day options strategy backtester (app/core/options_backtest.py):
// one trade per expiry cycle, entered N days before expiry with legs picked as strikes from the ATM,
// exits on stop / target / days held / expiry, checked on daily closes. The form is kept per browser.
import { Fragment, useEffect, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { PlayIcon, PlusIcon, Trash2Icon } from 'lucide-react'
import {
  Button,
  EmptyState,
  Panel,
  PanelBody,
  PanelHeader,
  PanelTitle,
  Spinner,
  Stat,
  StatStrip,
} from '@/design-system'
import { fmt, formatDate } from '@/lib/format'
import { cn } from '@/lib/utils'
import { LineChart } from './OptionsPage'
import { useSources } from './OptionsSources'
import type {
  BacktestLeg,
  OptionBacktestRequest,
  OptionBacktestResult,
  OptionBacktestTrade,
  OptionUnderlying,
} from '@/services/api'
import { runOptionBacktest } from '@/services/api'

const STORE = 'optionsBacktest.form'
const inr = (v: number | null | undefined) => (v == null ? '—' : `${v < 0 ? '−' : ''}₹${fmt(Math.abs(v), 0)}`)
const tone = (v: number | null | undefined) =>
  v == null ? undefined : v > 0 ? 'up' : v < 0 ? 'down' : undefined

type Form = Omit<OptionBacktestRequest, 'underlying'>

const S = (side: 'buy' | 'sell', type: 'CE' | 'PE', offset: number): BacktestLeg => ({
  side,
  type,
  offset,
  lots: 1,
})
const TEMPLATES: { id: string; label: string; legs: BacktestLeg[] }[] = [
  { id: 'short_straddle', label: 'Short straddle', legs: [S('sell', 'CE', 0), S('sell', 'PE', 0)] },
  { id: 'short_strangle', label: 'Short strangle', legs: [S('sell', 'CE', 2), S('sell', 'PE', -2)] },
  {
    id: 'iron_condor',
    label: 'Iron condor',
    legs: [S('sell', 'CE', 2), S('buy', 'CE', 4), S('sell', 'PE', -2), S('buy', 'PE', -4)],
  },
  {
    id: 'iron_fly',
    label: 'Iron butterfly',
    legs: [S('sell', 'CE', 0), S('buy', 'CE', 3), S('sell', 'PE', 0), S('buy', 'PE', -3)],
  },
  { id: 'long_straddle', label: 'Long straddle', legs: [S('buy', 'CE', 0), S('buy', 'PE', 0)] },
  { id: 'bull_call', label: 'Bull call spread', legs: [S('buy', 'CE', 0), S('sell', 'CE', 2)] },
  { id: 'bear_put', label: 'Bear put spread', legs: [S('buy', 'PE', 0), S('sell', 'PE', -2)] },
]

const DEFAULT: Form = {
  source: 'rissin',
  expiry: 'weekly',
  entry_dte: 2,
  legs: TEMPLATES[0].legs,
  target_pct: null,
  stop_pct: null,
  max_days: null,
  slippage_pct: 0.5,
  cost_per_order: 20,
  min_volume: 1,
  lot: 75,
}

/** The saved form, else the defaults with the chain's current lot size. */
function load(lot?: number | null): Form {
  try {
    const saved = localStorage.getItem(STORE)
    if (saved) return { ...DEFAULT, ...JSON.parse(saved) }
  } catch {
    // unreadable storage: start from the defaults
  }
  return lot ? { ...DEFAULT, lot } : DEFAULT
}

const input = 'h-7 rounded-md border border-input bg-background px-1.5 text-xs tabular'

function Num({
  label,
  value,
  onChange,
  hint,
  blank,
  step = 1,
  w = 'w-16',
}: {
  label: string
  value: number | null | undefined
  onChange: (v: number | null) => void
  hint?: string
  blank?: boolean
  step?: number
  w?: string
}) {
  return (
    <label className="flex flex-col gap-0.5 text-2xs text-muted-foreground" title={hint}>
      {label}
      <input
        type="number"
        step={step}
        className={cn(input, w)}
        value={value ?? ''}
        placeholder={blank ? 'off' : undefined}
        onChange={(e) => onChange(e.target.value === '' ? (blank ? null : 0) : Number(e.target.value))}
      />
    </label>
  )
}

export default function OptionsBacktest({ u, lot }: { u: OptionUnderlying; lot?: number | null }) {
  const [f, setF] = useState<Form>(() => load(lot))
  const set = (patch: Partial<Form>) => setF((p) => ({ ...p, ...patch }))
  useEffect(() => {
    try {
      localStorage.setItem(STORE, JSON.stringify(f))
    } catch {
      // private window: the form just isn't remembered
    }
  }, [f])
  const setLeg = (i: number, patch: Partial<BacktestLeg>) =>
    set({ legs: f.legs.map((l, j) => (j === i ? { ...l, ...patch } : l)) })
  const run = useMutation({ mutationFn: () => runOptionBacktest({ ...f, underlying: u }) })
  const sources = useSources().data?.filter((x) => x.enabled) ?? []
  const r = run.data

  return (
    <div className="mt-3 space-y-3">
      <Panel>
        <PanelHeader>
          <PanelTitle hint="one trade per expiry · strikes counted from the ATM on the entry day">
            Strategy
          </PanelTitle>
        </PanelHeader>
        <PanelBody className="space-y-3 text-xs">
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-0.5 text-2xs text-muted-foreground">
              Data
              <select
                className={input}
                value={f.source}
                onChange={(e) => set({ source: e.target.value as Form['source'] })}
              >
                <option value="rissin">Open dataset (Settings › Options)</option>
                <option value="bhavcopy">Exchange files (last ~6 weeks)</option>
                {sources.map((x) => (
                  <option key={x.id} value={`custom:${x.id}`}>
                    {x.name}
                  </option>
                ))}
              </select>
            </label>
            <Link
              to="/settings"
              search={{ tab: 'options' }}
              title="Download the built-in history or add a dataset by link, in Settings › Options"
              className="pb-1.5 text-2xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
            >
              Manage datasets
            </Link>
            <label className="flex flex-col gap-0.5 text-2xs text-muted-foreground">
              From
              <input
                type="date"
                className={input}
                value={f.start ?? ''}
                onChange={(e) => set({ start: e.target.value || undefined })}
              />
            </label>
            <label className="flex flex-col gap-0.5 text-2xs text-muted-foreground">
              To
              <input
                type="date"
                className={input}
                value={f.end ?? ''}
                onChange={(e) => set({ end: e.target.value || undefined })}
              />
            </label>
            <label className="flex flex-col gap-0.5 text-2xs text-muted-foreground">
              Expiry
              <select
                className={input}
                value={f.expiry}
                onChange={(e) => set({ expiry: e.target.value as Form['expiry'] })}
              >
                <option value="weekly">Every expiry</option>
                <option value="monthly">Monthly (last of the month)</option>
              </select>
            </label>
            <Num
              label="Enter, days before"
              value={f.entry_dte}
              onChange={(v) => set({ entry_dte: Math.max(0, Math.min(60, v ?? 0)) })}
              hint="calendar days before expiry; the first trading day on or after that"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-1">
              <span className="mr-1 text-2xs text-muted-foreground">Legs</span>
              {TEMPLATES.map((t) => (
                <Button key={t.id} size="xs" variant="outline" onClick={() => set({ legs: t.legs })}>
                  {t.label}
                </Button>
              ))}
            </div>
            {f.legs.map((l, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setLeg(i, { side: l.side === 'buy' ? 'sell' : 'buy' })}
                  className={cn(
                    'w-12 rounded-md border px-1.5 py-1 text-xs font-medium',
                    l.side === 'buy' ? 'border-up/40 text-up' : 'border-down/40 text-down',
                  )}
                >
                  {l.side === 'buy' ? 'Buy' : 'Sell'}
                </button>
                <select
                  className={input}
                  value={l.type}
                  onChange={(e) => setLeg(i, { type: e.target.value as BacktestLeg['type'] })}
                >
                  <option value="CE">Call</option>
                  <option value="PE">Put</option>
                </select>
                <label className="flex items-center gap-1 text-2xs text-muted-foreground">
                  ATM
                  <input
                    type="number"
                    className={cn(input, 'w-14')}
                    value={l.offset}
                    onChange={(e) =>
                      setLeg(i, { offset: Math.max(-40, Math.min(40, Number(e.target.value) || 0)) })
                    }
                  />
                  strikes
                </label>
                <label className="flex items-center gap-1 text-2xs text-muted-foreground">
                  ×
                  <input
                    type="number"
                    min={1}
                    className={cn(input, 'w-12')}
                    value={l.lots}
                    onChange={(e) =>
                      setLeg(i, { lots: Math.max(1, Math.min(50, Number(e.target.value) || 1)) })
                    }
                  />
                  lots
                </label>
                <Button
                  size="xs"
                  variant="ghost"
                  aria-label="Remove leg"
                  disabled={f.legs.length < 2}
                  onClick={() => set({ legs: f.legs.filter((_, j) => j !== i) })}
                >
                  <Trash2Icon className="size-3.5" />
                </Button>
              </div>
            ))}
            {f.legs.length < 8 && (
              <Button
                size="xs"
                variant="ghost"
                onClick={() => set({ legs: [...f.legs, S('sell', 'CE', 0)] })}
              >
                <PlusIcon className="size-3.5" /> Leg
              </Button>
            )}
          </div>

          <div className="flex flex-wrap items-end gap-3">
            <Num
              label="Target % of premium"
              value={f.target_pct}
              blank
              onChange={(v) => set({ target_pct: v && v > 0 ? v : null })}
            />
            <Num
              label="Stop % of premium"
              value={f.stop_pct}
              blank
              onChange={(v) => set({ stop_pct: v && v > 0 ? v : null })}
            />
            <Num
              label="Max days held"
              value={f.max_days}
              blank
              onChange={(v) => set({ max_days: v && v > 0 ? Math.min(60, v) : null })}
            />
            <Num
              label="Slippage %"
              value={f.slippage_pct}
              step={0.1}
              onChange={(v) => set({ slippage_pct: Math.max(0, Math.min(10, v ?? 0)) })}
              hint="worse fill on every entry and early exit, % of the price"
            />
            <Num
              label="₹ per order"
              value={f.cost_per_order}
              onChange={(v) => set({ cost_per_order: Math.max(0, v ?? 0) })}
              hint="brokerage and charges per leg per order; settlement at expiry is free"
            />
            <Num
              label="Lot size"
              value={f.lot}
              onChange={(v) => set({ lot: Math.max(1, v ?? 1) })}
              hint="applied to every year - the dataset has no historical lot sizes"
            />
            <Num
              label="Min volume"
              value={f.min_volume}
              onChange={(v) => set({ min_volume: Math.max(0, v ?? 0) })}
              hint="skip a cycle when a leg traded fewer contracts than this on the entry day"
            />
            <Button size="sm" onClick={() => run.mutate()} disabled={run.isPending}>
              {run.isPending ? <Spinner className="size-3.5" /> : <PlayIcon className="size-3.5" />} Run
            </Button>
          </div>
        </PanelBody>
      </Panel>

      {run.error && <p className="text-sm text-down">{run.error.message}</p>}
      {!r && !run.isPending && !run.error && (
        <EmptyState
          bordered
          title="Pick a strategy and run it"
          description="Download history in Settings › Options first. Results are at daily resolution: a stop hit during the day and recovered by the close isn't seen."
        />
      )}
      {r && <Results r={r} lot={f.lot} />}
    </div>
  )
}

function Results({ r, lot }: { r: OptionBacktestResult; lot: number }) {
  const s = r.summary
  const skipped = Object.entries(r.skipped).filter(([, n]) => n)
  const years = Object.entries(s.by_year)
  return (
    <>
      <StatStrip bordered>
        <Stat
          label="Trades"
          value={String(s.trades)}
          hint={
            skipped.length
              ? `skipped: ${skipped.map(([k, n]) => `${n} ${k.replace('_', ' ')}`).join(', ')}`
              : `${formatDate(r.start)} – ${formatDate(r.end)}`
          }
        />
        <Stat label="Win rate" value={s.win_rate == null ? '—' : `${fmt(s.win_rate, 1)}%`} />
        <Stat
          label="Net P&L"
          value={inr(s.total)}
          tone={tone(s.total)}
          hint={`after ${inr(s.costs)} costs`}
        />
        <Stat label="Expectancy" value={inr(s.expectancy)} tone={tone(s.expectancy)} hint="per trade" />
        <Stat label="Avg win / loss" value={`${inr(s.avg_win)} / ${inr(s.avg_loss)}`} />
        <Stat label="Max drawdown" value={inr(s.max_drawdown)} tone="down" />
        <Stat label="Best / worst" value={`${inr(s.best)} / ${inr(s.worst)}`} />
      </StatStrip>
      <p className="text-2xs text-muted-foreground">
        Daily resolution: stops and targets are checked on closing prices. ₹ at a lot of {lot} in every year.{' '}
        {r.days} trading days in {r.seconds}s
        {r.warnings ? ` · ${r.warnings} missing prices carried forward` : ''}.
      </p>
      {s.equity.length > 1 && (
        <Panel>
          <PanelHeader>
            <PanelTitle hint="cumulative net P&L by exit date">Equity</PanelTitle>
          </PanelHeader>
          <PanelBody>
            <LineChart
              labels={s.equity.map((p) => p.date.slice(2, 7))}
              series={[
                { name: 'Equity', color: 'var(--primary)', values: s.equity.map((p) => p.equity) },
                {
                  name: 'Drawdown',
                  color: 'var(--down)',
                  values: s.equity.map((p) => p.drawdown),
                  dashed: true,
                },
              ]}
              yFmt={(v) => `${fmt(v / 1000, 0)}k`}
            />
          </PanelBody>
        </Panel>
      )}
      {years.length > 1 && (
        <div className="flex flex-wrap gap-1.5 text-xs">
          {years.map(([y, v]) => (
            <span key={y} className="rounded-md border border-border px-2 py-1 tabular">
              {y} <span className={v > 0 ? 'text-up' : v < 0 ? 'text-down' : ''}>{inr(v)}</span>
            </span>
          ))}
        </div>
      )}
      {r.trades.length > 0 && <Trades trades={r.trades} />}
    </>
  )
}

const REASON: Record<OptionBacktestTrade['reason'], string> = {
  expiry: 'Expiry',
  stop: 'Stop',
  target: 'Target',
  days: 'Days held',
}

function Trades({ trades }: { trades: OptionBacktestTrade[] }) {
  const [open, setOpen] = useState<number | null>(null)
  return (
    <Panel>
      <PanelHeader>
        <PanelTitle hint="click a row for its legs">Trades</PanelTitle>
      </PanelHeader>
      <PanelBody className="max-h-[480px] overflow-auto p-0">
        <table className="w-full text-xs tabular">
          <thead className="sticky top-0 bg-background text-2xs text-muted-foreground">
            <tr className="[&>th]:px-2 [&>th]:py-1 [&>th]:text-right [&>th:first-child]:text-left">
              <th>Entry</th>
              <th>Expiry</th>
              <th>Exit</th>
              <th>Index</th>
              <th>Premium</th>
              <th>Points</th>
              <th>Worst</th>
              <th>Net ₹</th>
            </tr>
          </thead>
          <tbody>
            {[...trades].reverse().map((t, i) => (
              <Fragment key={t.entry_date + t.expiry}>
                <tr
                  onClick={() => setOpen(open === i ? null : i)}
                  className="cursor-pointer border-t border-border hover:bg-muted/50 [&>td]:px-2 [&>td]:py-1 [&>td]:text-right [&>td:first-child]:text-left"
                >
                  <td>{formatDate(t.entry_date)}</td>
                  <td>{formatDate(t.expiry)}</td>
                  <td>
                    {REASON[t.reason]}
                    {t.reason !== 'expiry' && (
                      <span className="text-muted-foreground"> {formatDate(t.exit_date)}</span>
                    )}
                  </td>
                  <td>{fmt(t.underlying, 0)}</td>
                  <td>{fmt(t.premium, 2)}</td>
                  <td className={t.points > 0 ? 'text-up' : t.points < 0 ? 'text-down' : ''}>
                    {fmt(t.points, 2)}
                  </td>
                  <td className="text-muted-foreground">{inr(t.mae)}</td>
                  <td className={t.pnl > 0 ? 'text-up' : t.pnl < 0 ? 'text-down' : ''}>{inr(t.pnl)}</td>
                </tr>
                {open === i && (
                  <tr className="bg-muted/30">
                    <td colSpan={8} className="px-2 py-1.5 text-2xs text-muted-foreground">
                      {t.legs.map((l, j) => (
                        <span key={j} className="mr-4">
                          <span className={l.side === 'buy' ? 'text-up' : 'text-down'}>
                            {l.side === 'buy' ? 'Buy' : 'Sell'}
                          </span>{' '}
                          {l.lots}× {fmt(l.strike, 0)} {l.type} @ {fmt(l.entry, 2)} → {fmt(l.exit, 2)}
                        </span>
                      ))}
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </PanelBody>
    </Panel>
  )
}
