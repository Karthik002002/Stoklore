// The slim chart for every page except Bar Replay: ReplayChart (crosshair + OHLCV legend, order lines,
// alerts, right-click menu, pane resizing) plus one toolbar - Live and the ▦ menu (ChartMenu). What it
// draws depends on `mode`: a run or a closed trade is a record (arrows, entry→exit lines; a run also
// takes a template's indicators), a position is a live decision (a template's indicators, editable levels). Every layer
// has an on/off switch in the ▦ menu (tradeChartStore). Drawing, measure and chart settings stay in
// Bar Replay.
//
// Streaming (the Live toggle): with `loadOlder`, scrolling or zooming out to the left edge fetches the
// bars before the oldest one and prepends them; with `loadNewer`, the newest bars are polled and
// merged in. Both go through setData on the live chart - no rebuild, the view stays put.
import { focusManager } from '@tanstack/react-query'
import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import type { ComponentProps, ReactNode } from 'react'
import { RadioIcon } from 'lucide-react'
import { Button, Spinner } from '@/design-system'
import { useChartAlerts } from '@/lib/useChartAlerts'
import { cn } from '@/lib/utils'
import { getIntradayBars } from '@/services/api'
import ChartMenu from './ChartMenu'
import { CHART_TIMEFRAMES } from './ChartControls'
import ReplayChart from './ReplayChart'
import type { ReplayChartHandle } from './ReplayChart'
import { useBarReplayStore } from './store'
import type { ReplayBar, ReplayView } from './store'
import { useTradeChartView } from './tradeChartStore'
import type { ChartMode } from './tradeChartStore'

type ChartProps = ComponentProps<typeof ReplayChart>
type Props = Omit<
  ChartProps,
  | 'bars'
  | 'orders'
  | 'indicators'
  | 'settings'
  | 'view'
  | 'drawings'
  | 'onDrawingsChange'
  | 'drawTool'
  | 'onDrawToolChange'
  | 'selectedDrawingId'
  | 'onSelectDrawing'
  | 'resetKey'
> & {
  bars: ReplayBar[]
  /** run / trade = a record (a run also draws a template's indicators); position = a template's indicators and live levels. */
  mode: ChartMode
  orders?: ChartProps['orders']
  /** Shown in the chart's top-right corner while the crosshair is on a bar it returns content for. */
  hoverCard?: (time: ReplayBar['time']) => ReactNode | null
  /** Teardown key: a new symbol / timeframe rebuilds the chart instead of updating it. */
  resetKey: string
  /** Price alerts for this stock on the chart (same rows as the Alerts page). */
  symbol?: string
  /** Open on - and later pan to - these bar times. Changing it pans; it never rebuilds. */
  window?: { from: number; to: number } | null
  /** Bars before `first` (any amount, oldest first); [] = no more history. */
  loadOlder?: (first: ReplayBar) => Promise<ReplayBar[]>
  /** The newest bars from `last` on (the last one may be the same, still-forming bar). */
  loadNewer?: (last: ReplayBar) => Promise<ReplayBar[]>
  pollMs?: number
  /** Toolbar row: `header` sits left of the chart controls, `headerEnd` right of them. */
  header?: ReactNode
  headerEnd?: ReactNode
  headerClassName?: string
  /** Outer box, and the chart's own (sized, relative) box. */
  className?: string
  chartClassName?: string
  /** Shown in the chart box instead of the chart (loading, no data). */
  placeholder?: ReactNode
  /** Beside the chart box, below the toolbar (a side panel). */
  aside?: ReactNode
  /** Below the chart box, inside the same frame (a run's trade chips). */
  footer?: ReactNode
}

const NONE: never[] = []
const STREAM_KEY = 'chart.stream'
/** How close to the left edge (in bars) scrolling has to get before older history is fetched. */
const EDGE_BARS = 15

/** Bars from `head`, then `body` from where `head` ends, then `tail` replacing anything it overlaps. */
export function mergeBars(head: ReplayBar[], body: ReplayBar[], tail: ReplayBar[]) {
  const first = body[0]?.time
  let out = first == null ? head : [...head.filter((b) => b.time < first), ...body]
  if (tail.length) out = [...out.filter((b) => b.time < tail[0].time), ...tail]
  // The chart throws on any bar not strictly after the one before it; never hand it one.
  const sorted: ReplayBar[] = []
  for (const b of out) if (!sorted.length || b.time > sorted[sorted.length - 1].time) sorted.push(b)
  return sorted
}

// --- intraday loaders, for any chart on GET /api/prices/{symbol}/intraday --------------------------

/** Calendar days of older history one fetch asks for, per bar size - roughly 2-4k bars each. */
const CHUNK_DAYS: Record<string, number> = {
  '1m': 10,
  '5m': 40,
  '15m': 120,
  '1H': 365,
  '4H': 1000,
  '1D': 3650,
}
const day = (b: ReplayBar) =>
  typeof b.time === 'number' ? new Date(b.time * 1000).toISOString().slice(0, 10) : String(b.time)
const addDays = (iso: string, n: number) =>
  new Date(Date.parse(iso) + n * 86_400_000).toISOString().slice(0, 10)
export const isIntraday = (tf: string) =>
  !!CHART_TIMEFRAMES.find((t) => t.value === tf)?.intraday || tf.endsWith('m')

export const intradayLoaders = (symbol: string, interval: string) => ({
  loadOlder: async (first: ReplayBar) => {
    const end = addDays(day(first), -1)
    const r = await getIntradayBars(symbol, interval, {
      start: addDays(end, -(CHUNK_DAYS[interval] ?? 60)),
      end,
    })
    return (r.bars as unknown as ReplayBar[]).filter((b) => b.time < first.time)
  },
  loadNewer: async (last: ReplayBar) => {
    const r = await getIntradayBars(symbol, interval, { start: day(last) })
    return (r.bars as unknown as ReplayBar[]).filter((b) => b.time >= last.time)
  },
})

const TradingChart = forwardRef<ReplayChartHandle, Props>(function TradingChart(
  {
    bars: base,
    resetKey,
    symbol,
    window: win,
    mode,
    hoverCard,
    markers,
    paths,
    loadOlder,
    loadNewer,
    pollMs = 15_000,
    header,
    headerEnd,
    headerClassName = 'mb-1 flex flex-wrap items-center gap-2',
    className,
    chartClassName = 'h-[420px] rounded-md border border-border',
    placeholder,
    aside,
    footer,
    readOnly = true,
    orders = [],
    onViewChange,
    ...chartProps
  },
  ref,
) {
  const settings = useBarReplayStore((s) => s.settings)
  const chartView = useTradeChartView(mode)
  const on = chartView.on
  // alerts are about the market from now on - only where you're still in the stock
  const alerts = useChartAlerts(mode === 'position' ? symbol : null)
  // Hovering re-renders this on every crosshair move: hand the chart stable props, or it redoes its
  // series work each time.
  const volume = on('volume')
  const chartSettings = useMemo(() => ({ ...settings, volumeVisible: volume }), [settings, volume])
  const shownKey = JSON.stringify(chartView.shown)
  // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on content, not identity
  const shown = useMemo(() => chartView.shown, [shownKey])
  const [hover, setHover] = useState<ReplayBar['time'] | null>(null)
  const card = hover != null && hoverCard && on('card') ? hoverCard(hover) : null
  const chartRef = useRef<ReplayChartHandle>(null)
  useImperativeHandle(ref, () => chartRef.current!, [])

  // --- streamed bars: older ones prepended, newer ones merged over the tail --------------------
  const [stream, setStream] = useState(() => localStorage.getItem(STREAM_KEY) !== 'off')
  // Tagged with the stock they were fetched for: clearing them in an effect instead left one render
  // where the next stock was drawn, and framed, with this one's history in front of it.
  const [olderFor, setOlder] = useState<{ key: string; bars: ReplayBar[] }>({ key: resetKey, bars: NONE })
  const [newerFor, setNewer] = useState<{ key: string; bars: ReplayBar[] }>({ key: resetKey, bars: NONE })
  const older = olderFor.key === resetKey ? olderFor.bars : NONE
  const newer = newerFor.key === resetKey ? newerFor.bars : NONE
  const [loading, setLoading] = useState(false)
  const exhausted = useRef(false)
  const generation = useRef(0)
  useEffect(() => {
    generation.current += 1
    exhausted.current = false
  }, [resetKey])
  const bars = useMemo(() => mergeBars(older, base, newer), [older, base, newer])
  const barsRef = useRef(bars)
  barsRef.current = bars

  // A ref, not the `loading` state: the chart fires several range changes per scroll, all before a
  // re-render, and each saw loading=false - the same chunk was fetched twice and prepended twice.
  const inFlight = useRef(false)
  const fetchOlder = useCallback(async () => {
    const first = barsRef.current[0]
    if (!loadOlder || !first || inFlight.current || exhausted.current) return
    inFlight.current = true
    const gen = generation.current
    setLoading(true)
    try {
      const got = await loadOlder(first)
      if (gen !== generation.current) return // the stock changed while this was in flight
      const head = barsRef.current[0]?.time
      const fresh = head == null ? got : got.filter((b) => b.time < head)
      if (!fresh.length) exhausted.current = true
      else {
        setOlder((o) => ({ key: resetKey, bars: o.key === resetKey ? [...fresh, ...o.bars] : fresh }))
      }
    } catch {
      exhausted.current = true // ponytail: one failure stops history paging until the chart is rebuilt
    } finally {
      inFlight.current = false
      setLoading(false)
    }
  }, [loadOlder, resetKey])

  useEffect(() => {
    if (!stream || !loadNewer) return
    const id = setInterval(async () => {
      // asleep (IdleSleep) or in a hidden tab: the next poll fetches everything since `last`
      if (!focusManager.isFocused()) return
      const last = barsRef.current.at(-1)
      if (!last) return
      const gen = generation.current
      try {
        const got = await loadNewer(last)
        if (got.length && gen === generation.current)
          setNewer((n) => ({ key: resetKey, bars: mergeBars([], n.key === resetKey ? n.bars : [], got) }))
      } catch {
        // a missed poll is retried on the next tick
      }
    }, pollMs)
    return () => clearInterval(id)
  }, [stream, loadNewer, pollMs, resetKey])

  // A time window: applied at build through `view`, then by panning when it changes.
  const view = useMemo<ReplayView | undefined>(
    () => {
      const list = barsRef.current
      if (!win || !list.length) return undefined
      const idx = (t: number) => list.findIndex((b) => (b.time as number) >= t)
      const from = Math.max(0, idx(win.from))
      const to = idx(win.to)
      return {
        logicalRange: { from, to: to < 0 ? list.length - 1 : to },
        paneHeights: {},
        priceRanges: {},
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- rebuilt per stock, not per streamed bar
    [win, resetKey, base.length > 0],
  )
  const firstWin = useRef(true)
  useEffect(() => {
    if (firstWin.current) {
      firstWin.current = false
      return
    }
    if (win) chartRef.current?.showTimeRange(win.from, win.to)
  }, [win])

  const toggleStream = () => {
    setStream((s) => {
      localStorage.setItem(STREAM_KEY, s ? 'off' : 'on')
      return !s
    })
  }

  return (
    <div className={className}>
      <div className={headerClassName}>
        {header}
        <div className="ml-auto flex items-center gap-1">
          {(loadOlder || loadNewer) && (
            <Button
              size="sm"
              variant="ghost"
              className={cn('h-7 gap-1.5 px-2 text-xs', stream ? 'text-foreground' : 'text-muted-foreground')}
              aria-pressed={stream}
              onClick={toggleStream}
              title={
                stream
                  ? 'Streaming: older bars load as you scroll left' +
                    (loadNewer ? ', new bars arrive live' : '')
                  : 'Streaming off: the chart shows only what it loaded'
              }
            >
              {loading ? (
                <Spinner className="size-3.5" />
              ) : (
                <RadioIcon className={cn('size-3.5', stream && 'text-success')} />
              )}
              {stream ? 'Live' : 'Paused'}
            </Button>
          )}
          <ChartMenu mode={mode} />
        </div>
        {headerEnd}
      </div>
      <div className="flex min-h-0 flex-1">
        {/* ReplayChart is absolutely positioned inside its parent, so it needs a sized relative box. */}
        <div className={cn('relative min-h-0 flex-1 overflow-hidden', chartClassName)}>
          {placeholder ?? (
            <ReplayChart
              {...alerts}
              {...chartProps}
              ref={chartRef}
              bars={bars}
              // a run's trades are its markers, not order lines; trades and positions can hide levels
              orders={mode === 'run' || on('levels') ? orders : NONE}
              markers={on('arrows') ? markers : NONE}
              paths={on('path') ? paths : undefined}
              indicators={shown}
              settings={chartSettings}
              readOnly={mode !== 'position' || readOnly || !on('controls')}
              onHoverTime={hoverCard ? setHover : undefined}
              resetKey={resetKey}
              view={view}
              onViewChange={(v) => {
                onViewChange?.(v)
                if (stream && v.logicalRange && v.logicalRange.from < EDGE_BARS) void fetchOlder()
              }}
            />
          )}
          {card && !placeholder && (
            <div className="pointer-events-none absolute top-2 right-16 z-20 w-56 rounded-lg border border-border bg-card/95 p-2.5 text-xs shadow-lg backdrop-blur-sm">
              {card}
            </div>
          )}
        </div>
        {aside}
      </div>
      {footer}
    </div>
  )
})

export default TradingChart
