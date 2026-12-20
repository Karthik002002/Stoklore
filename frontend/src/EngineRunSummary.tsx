// The run page's Performance block, five ways (design/web-engine/run-summary.html): Overview, Scorecard,
// Grades, Checklist and Radar, plus All figures (the full grid). One set of bad / good cut-offs drives
// every scored view, and under MIN_TRADES the ratios that need a sample are withheld, not graded.
import { useState } from 'react'
import type { RunAnalytics } from '@/lib/engine'
import { fmt } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { EngineRun } from '@/services/api'
import { pnlClass } from './engineUi'

export const MIN_TRADES = 30
export const SUMMARY_VIEWS = [
  ['overview', 'Overview'],
  ['scorecard', 'Scorecard'],
  ['grades', 'Grades'],
  ['checklist', 'Checklist'],
  ['radar', 'Radar'],
  ['all', 'All figures'],
] as const
export type SummaryView = (typeof SUMMARY_VIEWS)[number][0]
const VIEW_KEY = 'engineRun.summaryView'

/** −₹32.01 / +₹1,240 - sign before the rupee, a real minus. */
export const money = (v: number | null | undefined, d = 0) =>
  v == null ? '—' : `${v < 0 ? '−' : v > 0 ? '+' : ''}₹${fmt(Math.abs(v), d)}`
const rs = (v: number | null | undefined, d = 0) => (v == null ? '—' : `₹${fmt(Math.abs(v), d)}`)
const n = (v: number | null | undefined, d = 2) =>
  v == null ? '—' : `${v < 0 ? '−' : ''}${fmt(Math.abs(v), d)}`
const pc = (v: number | null | undefined, d = 1) => (v == null ? '—' : `${n(v, d)}%`)

type Metric = {
  label: string
  v: number | null | undefined
  text: string
  bad: number
  good: number
  gate?: boolean
  why: string
}

/** The scored figures. Cut-offs are rough intraday rules of thumb; each says what it means. */
export function metrics(run: EngineRun, a: RunAnalytics): Metric[] {
  const s = run.summary
  return [
    {
      label: 'Profit factor',
      v: s.profit_factor,
      text: n(s.profit_factor),
      bad: 1,
      good: 1.5,
      why: 'gross wins ÷ gross losses; 1 = break-even',
    },
    {
      label: 'Expectancy / trade',
      v: s.expectancy,
      text: money(s.expectancy, 2),
      bad: 0,
      good: a.capital * 0.002,
      why: 'average result of one trade after costs',
    },
    {
      label: 'Win rate',
      v: s.win_rate,
      text: pc(s.win_rate, 0),
      bad: 35,
      good: 55,
      why: 'only means something next to the payoff ratio',
    },
    {
      label: 'Payoff ratio',
      v: a.payoff,
      text: n(a.payoff),
      bad: 0.8,
      good: 1.5,
      why: 'average win ÷ average loss',
    },
    {
      label: 'Max drawdown',
      v: a.maxDdPct,
      text: pc(a.maxDdPct),
      bad: 20,
      good: 8,
      why: 'worst fall from a peak, % of capital',
    },
    {
      label: 'Sharpe',
      v: s.sharpe,
      text: n(s.sharpe),
      bad: 0.3,
      good: 1,
      gate: true,
      why: 'daily returns ÷ their volatility, annualised',
    },
    {
      label: 'SQN',
      v: a.sqn,
      text: n(a.sqn),
      bad: 1,
      good: 2.5,
      gate: true,
      why: 'how consistently the edge shows up per trade',
    },
    {
      label: 'Costs vs gross',
      v: a.costDragPct,
      text: pc(a.costDragPct, 0),
      bad: 50,
      good: 20,
      why: 'share of gross profit paid away in costs',
    },
  ]
}

/** 0..1 along a track where `bad` sits at 0.25 and `good` at 0.75 (works for lower-is-better too). */
export const position = (m: Metric) =>
  m.v == null || m.good === m.bad
    ? 0.5
    : Math.max(0, Math.min(1, 0.25 + ((m.v - m.bad) / (m.good - m.bad)) * 0.5))
const withheld = (m: Metric, thin: boolean) => m.v == null || (!!m.gate && thin)
export const grade = (m: Metric, thin: boolean) => {
  if (withheld(m, thin)) return null
  const p = position(m)
  return p >= 0.75 ? 'A' : p >= 0.6 ? 'B' : p >= 0.45 ? 'C' : p >= 0.3 ? 'D' : 'F'
}
/** Pass mark: 60% of the way from bad to good. */
export const passes = (m: Metric, thin: boolean) => (withheld(m, thin) ? null : position(m) >= 0.55)
export function overall(ms: Metric[], thin: boolean) {
  if (thin) return null
  const pts = { A: 4, B: 3, C: 2, D: 1, F: 0 }
  const gs = ms.map((m) => grade(m, thin)).filter((g) => g != null)
  if (!gs.length) return null
  const avg = gs.reduce((t, g) => t + pts[g], 0) / gs.length
  return avg >= 3.5 ? 'A' : avg >= 2.6 ? 'B' : avg >= 1.8 ? 'C' : avg >= 1 ? 'D' : 'F'
}

const GRADE_CLS: Record<string, string> = {
  A: 'bg-success/20 text-success',
  B: 'bg-success/10 text-success',
  C: 'bg-warning/15 text-warning',
  D: 'bg-destructive/15 text-destructive',
  F: 'bg-destructive/15 text-destructive',
}
function Grade({ g, big }: { g: string | null; big?: boolean }) {
  return (
    <span
      className={cn(
        'inline-grid shrink-0 place-items-center font-bold',
        big ? 'size-14 rounded-xl text-3xl' : 'size-7 rounded-md text-sm',
        g ? GRADE_CLS[g] : 'bg-muted text-muted-foreground',
      )}
    >
      {g ?? (big ? '?' : '–')}
    </span>
  )
}

function Spark({ equity, height }: { equity: [number, number][]; height: number }) {
  if (equity.length < 2) return null
  const step = Math.ceil(equity.length / 300)
  const pts = equity.filter((_, i) => i % step === 0 || i === equity.length - 1).map(([, v]) => v)
  const lo = Math.min(0, ...pts),
    hi = Math.max(0, ...pts),
    span = hi - lo || 1
  const y = (v: number) => height - 2 - ((v - lo) / span) * (height - 4)
  const xy = pts.map((v, i) => `${(i / (pts.length - 1)) * 100},${y(v)}`)
  const col = pts.at(-1)! >= 0 ? 'var(--color-success)' : 'var(--color-destructive)'
  return (
    <svg viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" className="block w-full" style={{ height }}>
      <line
        x1="0"
        x2="100"
        y1={y(0)}
        y2={y(0)}
        stroke="var(--color-border)"
        strokeDasharray="3 3"
        vectorEffect="non-scaling-stroke"
      />
      <path d={`M0,${y(0)} L${xy.join(' L')} L100,${y(0)} Z`} fill={col} fillOpacity={0.12} />
      <polyline
        points={xy.join(' ')}
        fill="none"
        stroke={col}
        strokeWidth={1.6}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  )
}

function sentence(run: EngineRun, a: RunAnalytics, thin: boolean) {
  const s = run.summary
  const days = `${s.days} session${s.days === 1 ? '' : 's'}`
  return thin
    ? `${s.trades} trade${s.trades === 1 ? '' : 's'} in ${days} - too few to judge the strategy; ratios that need more trades are withheld.`
    : `${s.trades} trades over ${days}, ${fmt(s.win_rate ?? 0, 0)}% won, wins ${n(a.payoff)}× the size of losses. Worst stretch gave back ${rs(s.max_dd)} (${pc(a.maxDdPct)}).`
}

function Verdict({
  run,
  a,
  thin,
  children,
}: {
  run: EngineRun
  a: RunAnalytics
  thin: boolean
  children?: React.ReactNode
}) {
  return (
    <div className="flex flex-wrap items-center gap-4 rounded-lg border border-border bg-card p-4">
      {children}
      <div>
        <p className={cn('text-2xl font-semibold tabular-nums', pnlClass(run.summary.net))}>
          {money(run.summary.net, thin ? 2 : 0)}
        </p>
        <p className="mt-1 max-w-xl text-sm text-muted-foreground">{sentence(run, a, thin)}</p>
      </div>
      <div className="min-w-48 flex-1">
        <Spark equity={run.equity} height={56} />
      </div>
    </div>
  )
}

function Overview({ run, a, thin }: { run: EngineRun; a: RunAnalytics; thin: boolean }) {
  const s = run.summary
  type Row = [string, string, string?, boolean?, string?]
  const groups: [string, Row[]][] = [
    [
      'Return',
      [
        ['Return', pc(a.returnPct), pnlClass(a.returnPct ?? 0)],
        ['CAGR', pc(a.cagr), pnlClass(a.cagr ?? 0), true, 'needs a year of history to mean much'],
        ['Expectancy / trade', money(s.expectancy, 2), pnlClass(s.expectancy ?? 0)],
        ['Return / drawdown', n(s.ret_dd), pnlClass(s.ret_dd ?? 0)],
        ['Costs', `${rs(s.costs, 2)}${a.costDragPct != null ? ` · ${pc(a.costDragPct, 0)} of gross` : ''}`],
      ],
    ],
    [
      'Risk',
      [
        ['Max drawdown', `${rs(s.max_dd)} · ${pc(a.maxDdPct)}`],
        ['Sharpe', n(s.sharpe), '', true, 'daily P&L, annualised'],
        ['Sortino', n(a.sortino), '', true, 'Sharpe on downside days only'],
        ['Calmar', n(a.calmar), '', true, 'CAGR / max drawdown %'],
        ['Ulcer index', n(a.ulcer), '', true, 'depth and length of drawdowns, in %'],
      ],
    ],
    [
      'Trades',
      [
        ['Win rate', pc(s.win_rate, 0)],
        ['Avg win / loss', `${rs(a.avgWin)} / ${rs(a.avgLoss)}`],
        ['Largest win / loss', `${rs(a.largestWin)} / ${rs(a.largestLoss)}`],
        ['Payoff ratio', n(a.payoff)],
        ['Streaks win / loss', `${a.winStreak} / ${a.lossStreak}`],
      ],
    ],
    [
      'Activity',
      [
        ['Trades / month', n(a.tradesPerMonth, 1), '', true, 'projected from the sessions in the run'],
        ['Exposure', pc(a.exposurePct), '', false, 'time with any position open'],
        ['Hold avg / median', `${fmt(s.avg_hold_min ?? 0, 0)}m / ${fmt(a.medianHoldMin, 0)}m`],
        ['SQN', n(a.sqn), '', true, 'Van Tharp: √n × mean / sd of net trades'],
        ['Kelly', pc(a.kelly), '', true, 'the edge-optimal stake - wild on a small sample'],
      ],
    ],
  ]
  return (
    <div className="space-y-4">
      <div className="grid overflow-hidden rounded-lg border border-border bg-card lg:grid-cols-[1.1fr_1.6fr]">
        <div className="p-5 lg:border-r lg:border-border">
          <p className={cn('text-4xl font-semibold tabular-nums leading-none', pnlClass(s.net))}>
            {money(s.net, thin ? 2 : 0)}
          </p>
          <p className="mt-2 text-sm text-muted-foreground">
            <span className={cn('tabular-nums', pnlClass(a.returnPct ?? 0))}>{pc(a.returnPct)}</span> on{' '}
            {rs(a.capital)} · {sentence(run, a, thin)}
          </p>
          <div className="mt-4 grid grid-cols-4 border-t border-border pt-3">
            {[
              [pc(s.win_rate, 0), 'win rate'],
              [n(s.profit_factor), 'profit factor'],
              [rs(s.max_dd), 'max drawdown'],
              [fmt(s.trades, 0), 'trades'],
            ].map(([v, l]) => (
              <div key={l}>
                <p className="text-base font-medium tabular-nums">{v}</p>
                <p className="text-[11px] text-muted-foreground">{l}</p>
              </div>
            ))}
          </div>
        </div>
        <div className="flex flex-col p-4">
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>Equity</span>
            <span className="tabular-nums">{money(s.net)}</span>
          </div>
          <div className="mt-auto pt-2">
            <Spark equity={run.equity} height={130} />
          </div>
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {groups.map(([title, rows]) => (
          <div key={title} className="rounded-lg border border-border px-3.5 pb-1.5 pt-2.5">
            <p className="mb-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
              {title}
            </p>
            <dl className="grid grid-cols-[1fr_auto] text-[13px]">
              {rows.map(([k, v, cls, gate, tip]) => {
                const na = gate && thin
                return (
                  <div key={k} className="contents">
                    <dt
                      className="border-t border-border/60 py-1.5 text-muted-foreground first:border-t-0"
                      title={tip}
                    >
                      {k}
                    </dt>
                    <dd
                      className={cn(
                        'border-t border-border/60 py-1.5 text-right tabular-nums',
                        na ? 'text-muted-foreground/60' : cls,
                      )}
                      title={na ? `needs ≥ ${MIN_TRADES} trades` : undefined}
                    >
                      {na ? '—' : v}
                    </dd>
                  </div>
                )
              })}
            </dl>
          </div>
        ))}
      </div>
    </div>
  )
}

function Scorecard({ ms, thin }: { ms: Metric[]; thin: boolean }) {
  return (
    <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
      {ms.map((m) => {
        const na = withheld(m, thin)
        return (
          <div key={m.label} className="rounded-lg border border-border bg-card px-3.5 py-3" title={m.why}>
            <div className="flex justify-between gap-2 text-xs text-muted-foreground">
              <span>{m.label}</span>
              <span>{m.bad > m.good ? `good ≤ ${m.good}` : `good ≥ ${fmt(m.good, 2)}`}</span>
            </div>
            <p className="mb-2 mt-1 text-lg font-medium tabular-nums">
              {na ? <span className="text-muted-foreground">—</span> : m.text}
            </p>
            <div className="relative h-1.5 rounded-full bg-gradient-to-r from-destructive/50 via-muted-foreground/25 to-success/50">
              {!na && (
                <i
                  className="absolute -top-[3px] h-3 w-[3px] -translate-x-1/2 rounded-sm bg-foreground"
                  style={{ left: `${Math.max(2, Math.min(98, position(m) * 100))}%` }}
                />
              )}
            </div>
            {na && <p className="mt-1.5 text-[11px] text-muted-foreground">needs ≥ {MIN_TRADES} trades</p>}
          </div>
        )
      })}
    </div>
  )
}

function Grades({ ms, thin }: { ms: Metric[]; thin: boolean }) {
  return (
    <div className="grid gap-x-7 sm:grid-cols-2">
      {ms.map((m) => {
        const g = grade(m, thin)
        return (
          <div
            key={m.label}
            className="grid grid-cols-[28px_1fr_auto] items-center gap-3 border-b border-border py-2.5"
          >
            <Grade g={g} />
            <div>
              <p className="text-sm font-medium">{m.label}</p>
              <p className="text-xs text-muted-foreground">{g ? m.why : `needs ≥ ${MIN_TRADES} trades`}</p>
            </div>
            <span className="text-sm tabular-nums">{g ? m.text : '—'}</span>
          </div>
        )
      })}
    </div>
  )
}

function Checklist({ run, ms, thin }: { run: EngineRun; ms: Metric[]; thin: boolean }) {
  const bar = (m: Metric) => m.bad + (m.good - m.bad) * 0.6
  const checks = [
    {
      label: 'Enough trades to judge',
      text: fmt(run.summary.trades, 0),
      need: `≥ ${MIN_TRADES}`,
      ok: !thin as boolean | null,
      why: `below ${MIN_TRADES} trades every ratio is mostly luck`,
    },
    ...ms.map((m) => ({
      label: m.label,
      text: m.text,
      need: `${m.bad > m.good ? '≤' : '≥'} ${fmt(bar(m), 2)}`,
      ok: passes(m, thin),
      why: m.why,
    })),
  ]
  const judged = checks.filter((c) => c.ok !== null)
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-4">
        <div>
          <p className="whitespace-nowrap text-2xl font-semibold tabular-nums">
            {judged.filter((c) => c.ok).length} / {judged.length}
          </p>
          <p className="text-xs text-muted-foreground">checks passed</p>
        </div>
        <div className="flex gap-1">
          {checks.map((c) => (
            <i
              key={c.label}
              className={cn(
                'h-2 w-6 rounded-sm',
                c.ok === null ? 'bg-muted' : c.ok ? 'bg-success' : 'bg-destructive',
              )}
            />
          ))}
        </div>
      </div>
      <ul className="overflow-hidden rounded-lg border border-border">
        {checks.map((c) => (
          <li
            key={c.label}
            className="grid grid-cols-[22px_1fr_auto_72px] items-center gap-3 border-t border-border px-3.5 py-2.5 first:border-t-0"
          >
            <span
              className={cn(
                'grid size-5 place-items-center rounded-full text-xs font-bold',
                c.ok === null
                  ? 'bg-muted text-muted-foreground'
                  : c.ok
                    ? 'bg-success/20 text-success'
                    : 'bg-destructive/15 text-destructive',
              )}
            >
              {c.ok === null ? '–' : c.ok ? '✓' : '✕'}
            </span>
            <div>
              <p className="text-sm">{c.label}</p>
              <p className="text-xs text-muted-foreground">
                {c.ok === null ? `needs ≥ ${MIN_TRADES} trades` : c.why}
              </p>
            </div>
            <span className="text-sm tabular-nums">{c.ok === null ? '—' : c.text}</span>
            <span className="text-right text-xs tabular-nums text-muted-foreground">{c.need}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function Radar({ run, ms, thin }: { run: EngineRun; ms: Metric[]; thin: boolean }) {
  const N = ms.length,
    C = 170,
    R = 125
  const pt = (i: number, f: number) => {
    const t = -Math.PI / 2 + (i / N) * Math.PI * 2
    return [C + Math.cos(t) * R * f, C + Math.sin(t) * R * f]
  }
  const poly = (fs: number[]) => fs.map((f, i) => pt(i, f).join(',')).join(' ')
  const col = run.summary.net >= 0 ? 'var(--color-success)' : 'var(--color-destructive)'
  return (
    <div className="grid items-center gap-6 md:grid-cols-[340px_1fr]">
      <svg
        viewBox="0 0 340 340"
        className="w-full"
        role="img"
        aria-label="Scores against the good mark on every figure"
      >
        {[0.25, 0.5, 0.75, 1].map((f) => (
          <polygon key={f} points={poly(Array(N).fill(f))} fill="none" stroke="var(--color-border)" />
        ))}
        {ms.map((_, i) => (
          <line key={i} x1={C} y1={C} x2={pt(i, 1)[0]} y2={pt(i, 1)[1]} stroke="var(--color-border)" />
        ))}
        <polygon
          points={poly(Array(N).fill(0.75))}
          fill="none"
          stroke="var(--color-primary)"
          strokeDasharray="4 4"
        />
        <polygon
          points={poly(ms.map((m) => (withheld(m, thin) ? 0.04 : position(m))))}
          fill={col}
          fillOpacity={0.2}
          stroke={col}
          strokeWidth={1.6}
        />
        {ms.map((m, i) => {
          const [x, y] = pt(i, 1.17)
          return (
            <text
              key={m.label}
              x={x}
              y={y}
              fill="var(--color-muted-foreground)"
              fontSize="10.5"
              textAnchor="middle"
              dominantBaseline="middle"
            >
              {m.label.replace(' / trade', '').replace(' vs gross', '')}
            </text>
          )
        })}
      </svg>
      <div>
        <p className="mb-3 text-sm text-muted-foreground">
          Dashed ring = "good" on every axis; the further the shape reaches past it, the better.
        </p>
        {ms.map((m) => (
          <div
            key={m.label}
            className="grid grid-cols-[1fr_auto_22px] items-center gap-3 border-b border-border py-2 text-sm"
          >
            <span className="text-muted-foreground">{m.label}</span>
            <span className="tabular-nums">{withheld(m, thin) ? '—' : m.text}</span>
            <span className="scale-[0.8]">
              <Grade g={grade(m, thin)} />
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

export function RunSummary({ run, a, all }: { run: EngineRun; a: RunAnalytics; all: React.ReactNode }) {
  const [view, setView] = useState<SummaryView>(() => {
    const v = localStorage.getItem(VIEW_KEY)
    return SUMMARY_VIEWS.some(([k]) => k === v) ? (v as SummaryView) : 'overview'
  })
  const pick = (v: SummaryView) => {
    setView(v)
    localStorage.setItem(VIEW_KEY, v)
  }
  const thin = run.summary.trades < MIN_TRADES
  const ms = metrics(run, a)
  const o = overall(ms, thin)
  return (
    <div className="space-y-3">
      <div
        className="no-print flex w-fit flex-wrap rounded-md border border-border p-0.5"
        role="radiogroup"
        aria-label="Summary view"
      >
        {SUMMARY_VIEWS.map(([v, label]) => (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={view === v}
            onClick={() => pick(v)}
            className={cn(
              'h-7 rounded px-2.5 text-xs transition-[color,transform] duration-150 active:scale-[0.97]',
              view === v
                ? 'bg-muted font-medium text-foreground'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {label}
          </button>
        ))}
      </div>
      {view === 'overview' && <Overview run={run} a={a} thin={thin} />}
      {view === 'all' && all}
      {view !== 'overview' && view !== 'all' && (
        <div className="space-y-3">
          {view === 'grades' ? (
            <Verdict run={run} a={a} thin={thin}>
              <Grade g={o} big />
            </Verdict>
          ) : (
            view !== 'radar' && <Verdict run={run} a={a} thin={thin} />
          )}
          {view === 'scorecard' && <Scorecard ms={ms} thin={thin} />}
          {view === 'grades' && <Grades ms={ms} thin={thin} />}
          {view === 'checklist' && <Checklist run={run} ms={ms} thin={thin} />}
          {view === 'radar' && <Radar run={run} ms={ms} thin={thin} />}
        </div>
      )}
    </div>
  )
}
