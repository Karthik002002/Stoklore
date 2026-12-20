// Pieces of the /engine UI shared by Engine.tsx, the run page (EngineRunPage.tsx) and the Jobs tab
// (EngineJobs.tsx): panels, stats, exports, and the run charts that read the engine's own reports.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { HistogramSeries, createChart } from 'lightweight-charts'
import type { UTCTimestamp } from 'lightweight-charts'
import { DownloadIcon, InfoIcon } from 'lucide-react'
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Spinner,
  Popover,
  PopoverContent,
  PopoverTrigger,
  useChartColors,
} from '@/design-system'
import {
  coverageNotes,
  focusRange,
  intervalSeconds,
  historyText,
  holdText,
  istTime,
  markerRange,
  tradeMarkers,
} from '@/lib/engine'
import type { RunTrade } from '@/lib/engine'
import { toast } from 'sonner'
import {
  copyText,
  downloadCsv,
  downloadJson,
  downloadMd,
  downloadTsv,
  downloadXlsx,
  mdSheets,
  tsvText,
} from '@/lib/exportFile'
import type { SheetData } from '@/lib/exportFile'
import { fmt, inr } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { Help } from '@/lib/engineHelp'
import { getIntradayBars } from '@/services/api'
import TradingChart, { intradayLoaders } from '@/features/bar-replay/TradingChart'
import type { ChartMarker, ChartPath } from '@/features/bar-replay/ReplayChart'
import type { ReplayBar } from '@/features/bar-replay/store'
import type { EngineCoverage, EngineHistory, EngineRun, EngineRunRow, EngineSkipped } from '@/services/api'
import { ascending } from '@/lib/chartData'

//: How many markers (two per trade) the executions chart frames when it opens - see ExecutionsChart.
export const OPENING_MARKERS = 40
/** The opening view is at least this many bars wide, however short the trades it covers. */
const OPENING_BARS = 120

/** sessionStorage: a backtest request the Backtests form fills itself in from on its next mount -
 *  the run page's "Re-run & edit". Read once, then removed. */
export const PREFILL_KEY = 'engine.prefill'

export const pnlClass = (v: number) => (v > 0 ? 'text-success' : v < 0 ? 'text-destructive' : '')

/** The params that tell runs apart: the ones the sweep varied, or all but cost for a single run. */
export const paramText = (r: EngineRunRow) =>
  Object.entries(r.params)
    .filter(([k]) => (r.varied?.length ? r.varied.includes(k) : k !== 'cost_bps'))
    .map(([k, v]) => `${k}=${v}`)
    .join(' ')

export const runName = (r: EngineRunRow) =>
  r.source === 'backtest'
    ? `${r.label ?? r.strategy} ${paramText(r)}`
    : `${r.strategy} ${r.source} ${r.id.slice(-10)}` // live ids end in the date: <strategy>-<source>-YYYY-MM-DD

export function Panel({
  title,
  actions,
  children,
}: {
  title: string
  actions?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <section className="space-y-2">
      <div className="flex min-h-8 flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-medium text-muted-foreground">{title}</h2>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      <div className="rounded-md border border-border bg-card p-3">{children}</div>
    </section>
  )
}

/** Excel, JSON and Markdown get every sheet; CSV and TSV hold one table, so they get `csvSheet`
 *  (the main one). Sheets are built on click, not on every render - a sweep can have thousands of rows. */
export function ExportMenu({
  name,
  sheets,
  csvSheet = 0,
}: {
  name: string
  sheets: () => SheetData[]
  csvSheet?: number
}) {
  const file = name.replace(/[^\w.-]+/g, '_')
  const main = () => {
    const all = sheets()
    const one = all[csvSheet]
    return { one, file: `${file}-${(one.sheet ?? 'data').toLowerCase().replace(/\W+/g, '_')}` }
  }
  const copy = (text: string, what: string) =>
    copyText(text).then(
      () => toast.success(`Copied ${what}`),
      () => toast.error('Copy failed - download it instead'),
    )
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button size="sm" variant="outline" />}>
        <DownloadIcon /> Export
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Download</DropdownMenuLabel>
          <DropdownMenuItem onClick={() => downloadXlsx(sheets(), file)}>
            Excel (.xlsx) - all sheets
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => downloadJson(sheets(), file)}>JSON - all sheets</DropdownMenuItem>
          <DropdownMenuItem onClick={() => downloadMd(mdSheets(sheets()), file)}>
            Markdown - all sheets
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => {
              const m = main()
              downloadCsv(m.one, m.file)
            }}
          >
            CSV - the main table
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => {
              const m = main()
              downloadTsv(m.one, m.file)
            }}
          >
            TSV - the main table
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel>Copy</DropdownMenuLabel>
          <DropdownMenuItem onClick={() => copy(tsvText(main().one), 'for Google Sheets or Excel')}>
            For a spreadsheet (paste in Sheets / Excel)
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => copy(mdSheets(sheets()), 'as Markdown')}>
            As Markdown
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** The ⓘ beside a field: hover (or click/tap) for what it does, which way to turn it, an example. */
export function InfoTip({ help }: { help: Help }) {
  return (
    <Popover>
      <PopoverTrigger
        openOnHover
        delay={150}
        aria-label={`About ${help.title}`}
        className="inline-flex text-muted-foreground/70 hover:text-foreground"
      >
        <InfoIcon className="size-3" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 space-y-1.5 text-xs">
        <p className="font-medium">{help.title}</p>
        <p className="text-muted-foreground">{help.what}</p>
        {help.effect && <p>{help.effect}</p>}
        {help.example && (
          <p className="text-muted-foreground">
            e.g. <span className="font-mono text-foreground">{help.example}</span>
          </p>
        )}
      </PopoverContent>
    </Popover>
  )
}

export function Field({ label, help, children }: { label: string; help?: Help; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="flex items-center gap-1 text-xs text-muted-foreground">
        {label}
        {help && <InfoTip help={help} />}
      </span>
      {children}
    </label>
  )
}

export function Stat({
  label,
  value,
  className,
}: {
  label: string
  value: React.ReactNode
  className?: string
}) {
  return (
    <div className="rounded-md border border-border p-3">
      <p className={cn('text-lg font-semibold tabular-nums', className)}>{value}</p>
      <p className="mt-0.5 text-xs text-muted-foreground">{label}</p>
    </div>
  )
}

export function HistoryLine({
  history,
  coverage,
  skipped,
}: {
  history?: EngineHistory | number | null
  coverage?: EngineCoverage
  skipped?: EngineSkipped
}) {
  const notes = typeof history === 'number' ? [] : coverageNotes(history, coverage)
  return (
    <p className="text-xs text-muted-foreground">
      History: <span className="text-foreground">{historyText(history)}</span>
      {notes.length > 0 && <span> · {notes.join(' · ')}</span>}
      {skipped?.length ? (
        <span className="text-destructive">
          {' '}
          · skipped {skipped.map((x) => `${x.symbol} (${x.reason})`).join(', ')}
        </span>
      ) : null}
    </p>
  )
}

export function DailyBars({ daily }: { daily: [number, number][] }) {
  const COLORS = useChartColors()
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!ref.current || !daily.length) return
    const chart = createChart(ref.current, {
      autoSize: true,
      layout: {
        background: { color: 'transparent' },
        textColor: COLORS.mutedText,
        attributionLogo: false,
      },
      grid: {
        vertLines: { visible: false },
        horzLines: { color: COLORS.grid },
      },
      timeScale: { borderVisible: false },
      rightPriceScale: { borderVisible: false },
      localization: { priceFormatter: (p: number) => inr(p) },
    })
    chart.addSeries(HistogramSeries, { priceLineVisible: false }).setData(
      ascending(
        daily.map(([t, v]) => ({
          time: t as UTCTimestamp,
          value: v,
          color: v >= 0 ? COLORS.up : COLORS.down,
        })),
      ),
    )
    chart.timeScale().fitContent()
    return () => chart.remove()
  }, [daily, COLORS])
  return <div ref={ref} className="h-44" />
}

/** The run's own bars, with its executions marked on them.
 *
 *  The candles come from the same source the engine backtested against (`minute_data`, at the run's
 *  own interval), so an arrow sits on the exact bar that filled - no resampling in between to argue
 *  with. Entry prices in the trade list are that bar's open, which is what makes this worth looking
 *  at: you can see what the strategy saw. */
export function ExecutionsChart({
  run,
  focus,
  chartClassName,
}: {
  run: EngineRun
  focus: RunTrade | null
  /** the chart box's size (TradingChart's default: 420px tall) */
  chartClassName?: string
}) {
  const COLORS = useChartColors()
  // open on a stock that traded: the first in the list may have nothing to show
  const [symbol, setSymbol] = useState(run.trades[0]?.[0] ?? run.symbols[0] ?? '')
  // the run's own dates: a backtest on an old range would otherwise get today's newest bars, and
  // its arrows would land on candles that were never loaded
  const period = {
    start: istTime(run.summary.from).slice(0, 10),
    end: istTime(run.summary.to).slice(0, 10),
  }
  const {
    data: bars,
    isLoading,
    error,
  } = useQuery({
    queryKey: ['intradayBars', symbol, run.interval, period.start, period.end],
    queryFn: () => getIntradayBars(symbol, run.interval, period),
    enabled: !!symbol,
    staleTime: 5 * 60_000,
  })

  // A clicked trade switches the symbol tab to its own, if it isn't showing already.
  useEffect(() => {
    if (focus) setSymbol(focus[0])
  }, [focus])

  // Bare arrows: the numbers live in the hover card, where they don't collide with the candles.
  const markers = useMemo(
    () => tradeMarkers(run.trades, symbol, COLORS).map((m) => ({ ...m, text: '' })),
    [run.trades, symbol, COLORS],
  )
  const mine = useMemo(() => run.trades.filter((t) => t[0] === symbol).slice(-300), [run.trades, symbol])
  const total = useMemo(() => run.trades.filter((t) => t[0] === symbol).length, [run.trades, symbol])
  const paths = useMemo<ChartPath[]>(
    () =>
      mine.map((t, i) => ({
        id: `${i}`,
        from: { time: t[1], price: t[4] },
        to: { time: t[2], price: t[5] },
        color: t[6] >= 0 ? COLORS.up : COLORS.down,
      })),
    [mine, COLORS],
  )
  // ‹ n / N ›: steps through this stock's trades; a clicked trade in the log sets it too.
  const [step, setStep] = useState<number | null>(null)
  useEffect(() => setStep(null), [symbol, run.id])
  useEffect(() => {
    if (focus && focus[0] === symbol) setStep(mine.indexOf(focus))
  }, [focus, symbol, mine])
  const daily = run.interval.endsWith('D')
  // keep the picked chip in view - sideways only, never scrolling the page
  const chipsRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const row = chipsRef.current
    const chip = step == null ? null : (row?.children[step] as HTMLElement | undefined)
    if (!row || !chip) return
    if (
      chip.offsetLeft < row.scrollLeft ||
      chip.offsetLeft + chip.offsetWidth > row.scrollLeft + row.clientWidth
    )
      row.scrollLeft = chip.offsetLeft - row.clientWidth / 2 + chip.offsetWidth / 2
  }, [step])
  const stepTo = (d: number) =>
    setStep((s) => (mine.length ? ((s ?? (d > 0 ? -1 : mine.length)) + d + mine.length) % mine.length : null))
  const hoverCard = (time: ReplayBar['time']) => {
    const t = [...mine].reverse().find((x) => x[1] <= (time as number) && (time as number) <= x[2])
    if (!t) return null
    const [sym, en, ex, qty, enPx, exPx, pnl] = t
    return (
      <>
        <div className="mb-1.5 flex justify-between font-semibold">
          <span>
            {sym} · {qty > 0 ? 'long' : 'short'}
          </span>
          <span className={cn('tabular-nums', pnl >= 0 ? 'text-success' : 'text-destructive')}>
            {pnl >= 0 ? '+' : '−'}₹{fmt(Math.abs(pnl))}
          </span>
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 tabular-nums">
          <dt className="text-muted-foreground">Entry</dt>
          <dd className="text-right">
            {istTime(en).slice(11, 16)} · ₹{fmt(enPx)}
          </dd>
          <dt className="text-muted-foreground">Exit</dt>
          <dd className="text-right">
            {istTime(ex).slice(11, 16)} · ₹{fmt(exPx)}
          </dd>
          <dt className="text-muted-foreground">Qty</dt>
          <dd className="text-right">{Math.abs(qty)}</dd>
          <dt className="text-muted-foreground">Held</dt>
          <dd className="text-right">{holdText((ex - en) / 60)}</dd>
          <dt className="text-muted-foreground">Return</dt>
          <dd className="text-right">{fmt((exPx / enPx - 1) * 100 * Math.sign(qty) || 0)}%</dd>
        </dl>
      </>
    )
  }
  // A clicked trade wins: zoom tight on its own entry/exit. Otherwise open on the LAST few trades,
  // not on all of them - 300 trades can span months of 5m bars, and at that zoom every arrow is a
  // smear. The rest are still there to pan and zoom out to.
  const win = useMemo(
    () =>
      step != null && mine[step]
        ? focusRange(mine[step][1], mine[step][2], run.interval)
        : markerRange(markers.slice(-OPENING_MARKERS), 0.05, intervalSeconds(run.interval) * OPENING_BARS),
    [step, mine, markers, run.interval],
  )
  // Bar times are already IST-shifted (see minute_data.py) and the chart renders UTC, so the axis
  // reads as market-local time. The endpoint sends no `date`; ReplayChart only reads it for string times.
  const rows = (bars?.bars ?? []) as unknown as ReplayBar[]
  const loaders = useMemo(() => intradayLoaders(symbol, run.interval), [symbol, run.interval])

  if (!run.symbols.length) return null
  const toolbar = (
    <>
      <p className="text-xs text-muted-foreground">
        Executions on {run.interval} candles
        {total > mine.length ? ` (latest ${mine.length} of ${total} trades)` : ''}
      </p>
      {run.symbols.length > 1 && (
        <div className="flex gap-1">
          {run.symbols.map((sym) => (
            <Button
              key={sym}
              size="sm"
              variant={sym === symbol ? 'secondary' : 'ghost'}
              onClick={() => setSymbol(sym)}
            >
              {sym}
            </Button>
          ))}
        </div>
      )}
      {mine.length > 0 && (
        <div className="flex h-7 items-center rounded-md border border-border">
          <Button
            size="icon-sm"
            variant="ghost"
            className="h-6.5"
            aria-label="Previous trade"
            onClick={() => stepTo(-1)}
          >
            ‹
          </Button>
          <span className="min-w-16 px-1 text-center text-xs tabular-nums">
            {step == null ? '–' : step + 1} / {mine.length}
          </span>
          <Button
            size="icon-sm"
            variant="ghost"
            className="h-6.5"
            aria-label="Next trade"
            onClick={() => stepTo(1)}
          >
            ›
          </Button>
        </div>
      )}
    </>
  )
  if (error)
    return (
      <p className="rounded-md border border-border p-4 text-sm text-destructive">
        {error instanceof Error ? error.message : 'Could not load bars'}
      </p>
    )
  if (isLoading || !bars)
    return (
      <div className="flex h-96 items-center justify-center gap-2 rounded-md border border-border text-sm text-muted-foreground">
        <Spinner className="size-4" /> Loading {symbol} {run.interval} bars — the first fetch of a symbol
        takes a few seconds
      </div>
    )
  return (
    <TradingChart
      bars={rows}
      symbol={symbol}
      mode="run"
      chartClassName={chartClassName}
      placeholder={
        rows.length === 0 ? (
          <p className="flex h-full items-center justify-center px-4 text-center text-sm text-muted-foreground">
            No {run.interval} bars for {symbol}{' '}
            {period.start === period.end ? `on ${period.start}` : `from ${period.start} to ${period.end}`}.
          </p>
        ) : undefined
      }
      markers={markers as ChartMarker[]}
      paths={paths}
      hoverCard={hoverCard}
      window={win}
      resetKey={`${run.id}-${symbol}-${run.interval}`}
      header={toolbar}
      // scroll left for the bars before the run; a paper/live session also gets today's new bars
      loadOlder={loaders.loadOlder}
      loadNewer={run.source === 'backtest' ? undefined : loaders.loadNewer}
      footer={
        mine.length > 0 && (
          // one chip per trade on this stock: click pans the chart to it, same as the stepper
          <div ref={chipsRef} className="flex gap-2 overflow-x-auto overscroll-x-contain pt-2 pb-1">
            {mine.map((t, i) => {
              const [, en, ex, , , , pnl] = t
              const at = (s: number) => istTime(s).slice(daily ? 5 : 11, daily ? 10 : 16)
              return (
                <button
                  key={i}
                  type="button"
                  onClick={() => setStep(i)}
                  className={cn(
                    'flex shrink-0 items-center gap-2 rounded-md border px-2.5 py-1 font-mono text-xs tabular-nums transition-transform duration-150 ease-out active:scale-[0.97]',
                    i === step ? 'border-foreground' : 'border-border hover:bg-muted',
                  )}
                >
                  <i className={cn('size-1.5 rounded-full', pnl >= 0 ? 'bg-success' : 'bg-destructive')} />
                  {at(en)}→{at(ex)}
                  <span className={pnl >= 0 ? 'text-success' : 'text-destructive'}>
                    {pnl >= 0 ? '+' : '−'}₹{fmt(Math.abs(pnl))}
                  </span>
                </button>
              )
            })}
          </div>
        )
      }
    />
  )
}
