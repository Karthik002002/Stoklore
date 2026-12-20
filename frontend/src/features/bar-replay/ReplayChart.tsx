import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import { currentChartColors, themeStore, toRgb, useChartColors } from '@/design-system'
import type * as React from 'react'
import type { ReactNode } from 'react'
import { BellIcon } from 'lucide-react'
import {
  BaselineSeries,
  CandlestickSeries,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  createChart,
  createSeriesMarkers,
} from 'lightweight-charts'
import type { IChartApi, ISeriesApi, IPriceLine, Time } from 'lightweight-charts'
import type { Point } from '@/lib/indicators'
import type {
  ChartSettings,
  Drawing,
  IndicatorConfig,
  ReplayBar,
  ReplayLeg,
  ReplayOrder,
  ReplayView,
} from './store'
import { compact, inr } from '@/lib/format'
import { INDICATOR_TYPES, indicatorLineColor } from '@/lib/indicators'
import { tradeReturnPct } from '@/lib/manualTrades'
import { measureRange } from '@/lib/replay'
import { CHART_ALERT_KINDS } from '@/lib/useChartAlerts'
import type { ChartAlert, ChartAlertKind } from '@/lib/useChartAlerts'
import { riskReward } from './orderEngine'
import { DEFAULT_CHART_SETTINGS } from './store'
import type { ChartFrame } from './store'
import { ascending } from '@/lib/chartData'

// Theme colors, read fresh on each access (currentChartColors is cached per theme). The chart
// re-applies its options when useChartColors() changes - see the options effect below.
const COLORS = {
  get up() {
    return currentChartColors().up
  },
  get down() {
    return currentChartColors().down
  },
  get text() {
    return currentChartColors().mutedText
  },
  get grid() {
    return currentChartColors().grid
  },
}

// Volume bars are tinted with the same up/down colors as the candles (settings.bodyUpColor/
// bodyDownColor), just faded - so a user who customizes candle colors gets matching volume
// without a second pair of color pickers, and the two always visually agree on which bars were
// "up" ones.
function fade(hex: string, alpha: number) {
  const n = parseInt(hex.slice(1), 16)
  const r = (n >> 16) & 255
  const g = (n >> 8) & 255
  const b = n & 255
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

// Volume lives in the price pane itself, as a separate price scale squashed into the bottom
// slice of it (TradingView's classic "volume behind the candles" look) rather than its own pane -
// so it never competes with an oscillator indicator for pane space. Only an oscillator (anything
// with `pane: 'separate'`, see lib/indicators.js) gets a pane of its own.
const VOLUME_PRICE_SCALE = 'volume'
// Oscillator panes start here and run downward, one per distinct oscillator type in use (see the
// indicator effect - types declare incompatible fixed ranges, so they can't share a price scale).
const FIRST_OSCILLATOR_PANE = 1
// Default heights, in lightweight-charts' relative stretch units: the price pane gets 3x whatever
// each oscillator pane gets. Only used until the user drags a separator, after which the persisted
// view wins (store.js's `paneHeights`).
const PRICE_PANE_STRETCH = 3
const OSCILLATOR_STRETCH = 1
// Key under which the candle pane's height is stored. Oscillator panes key on their indicator
// type, and no indicator type is called 'price', so the two can share one map.
const PRICE_PANE_KEY = 'price'

// Maps the user-configurable chart settings (see store.js) onto lightweight-charts'
// candlestick series options - shared by the initial creation and the reactive re-apply below.
// The replay's color settings ship with fixed green/red defaults (and persist them). A color still
// at that default follows the theme's up/down instead; one the user picked stays theirs.
const OLD_UP = '#22c55e'
const OLD_DOWN = '#ef4444'
const toHex = (color: string) =>
  `#${toRgb(color)
    .map((x) => x.toString(16).padStart(2, '0'))
    .join('')}`
function themed(color: string): string
function themed(color: string | undefined): string | undefined
function themed(color: string | undefined) {
  const c = color?.toLowerCase()
  if (c === OLD_UP) return toHex(themeStore.resolved().colors.up)
  if (c === OLD_DOWN) return toHex(themeStore.resolved().colors.down)
  return color
}

function candleOptionsFrom(settings: ChartSettings) {
  return {
    upColor: themed(settings.bodyUpColor),
    downColor: themed(settings.bodyDownColor),
    wickUpColor: themed(settings.wickUpColor),
    wickDownColor: themed(settings.wickDownColor),
    borderVisible: settings.borderVisible,
    borderUpColor: themed(settings.borderUpColor),
    borderDownColor: themed(settings.borderDownColor),
    priceLineVisible: settings.lastPriceLine !== false,
  }
}

// Where the band fill and level lines for an oscillator come from: the indicator's own levels,
// else RSI's global ones, else the registry's.
const levelsOf = (ind: IndicatorConfig, rsiLevels: number[]) =>
  ind.levels ?? (ind.type === 'rsi' ? rsiLevels : (INDICATOR_TYPES[ind.type]?.levels ?? []))

// How many of the most recent bars the chart shows on its first render (per symbol/timeframe/
// replay-start) - after that, zoom/pan is entirely user-controlled (see the chart's fitContent
// comment below).
const INITIAL_VISIBLE_BARS = 200

// How close (in px) a pointer-down needs to land next to an entry/stop-loss/target line to grab
// it for dragging - see the drag-to-adjust effect below.
const DRAG_HIT_PX = 6

/** What the chart can be asked to do from outside - BarReplay holds this through a ref. */
export type ReplayChartHandle = {
  /** A PNG of the chart as it stands, for the close dialog to attach to the journal entry. */
  captureScreenshot: () => Promise<Blob | null>
  /** Put the price scale back on autoscale, after a jump moved the bars out from under it. */
  autoscalePrice: () => void
  /** Pan/zoom to bar times `from`..`to` without rebuilding the chart (a clicked trade). */
  showTimeRange: (from: number, to: number) => void
}

/** Index of the first bar at or after `t`; bars are time-sorted (unix seconds or ISO days). */
export function barIndexAt(bars: { time: unknown }[], t: number | string) {
  let lo = 0
  let hi = bars.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if ((bars[mid].time as number | string) < t) lo = mid + 1
    else hi = mid
  }
  return lo
}

type ReplayChartProps = {
  bars: ReplayBar[]
  indicators: IndicatorConfig[]
  orders: ReplayOrder[]
  /** The order being composed in the ticket, drawn as dashed lines before it exists. Its own
   *  shape, not a ReplayOrder: it carries bare prices, since a half-typed ladder has no legs. */
  previewOrder?: PreviewOrder | null
  /** Symbol + timeframe: changing it tears the chart down instead of updating it. */
  resetKey?: string
  onAdjustOrder?: (
    orderId: string,
    field: 'entry' | 'stopLoss' | 'target',
    price: number,
    legId: string,
  ) => void
  onPlaceLevel?: (orderId: string, kind: 'stopLoss' | 'target', price: number) => void
  onRemoveLevel?: (orderId: string, kind: 'stopLoss' | 'target', legId: string) => void
  onAdjustLegQty?: (orderId: string, kind: 'stopLoss' | 'target', legId: string, qty: number) => void
  onRequestClose?: (order: ReplayOrder) => void
  onMoveToBreakeven?: (orderId: string) => void
  onCancelPending?: (orderId: string) => void
  /** Arrows on their own bars, the way a charting package marks a fill: an entry on the bar it
   *  was taken, an exit on the bar it was closed. A price line says WHERE something happened but
   *  never WHEN, which for a finished trade is half the story. */
  markers?: ChartMarker[]
  /** Extra content for the top-left stack, under the OHLCV legend - a host page's own overlay
   *  (the paper position panel). Clickable, unlike the rest of the stack. */
  topLeft?: ReactNode
  /** Draw the orders, but let nothing be changed through the chart: no dragging a level, no
   *  editing a leg's quantity, no right-click menu, and pills with no action buttons. What a
   *  FINISHED trade wants - it is a record, and every control on it would be a lie. */
  readOnly?: boolean
  drawings?: Drawing[]
  onDrawingsChange?: (drawings: Drawing[]) => void
  drawTool?: string | null
  onDrawToolChange?: (tool: string | null) => void
  selectedDrawingId?: string | null
  onSelectDrawing?: (id: string | null) => void
  view?: ReplayView
  onViewChange?: (view: Partial<ReplayView>) => void
  settings?: ChartSettings
  /** Price alerts armed on the charted symbol (lib/useChartAlerts): amber lines that drag to a new
   *  level, a pill with ✕ to delete, and "Add alert here" in the right-click menu. Independent of
   *  readOnly - an alert is about the market from now on, not about the trade being shown. */
  alerts?: ChartAlert[]
  /** Framing relative to the newest bar (store.ts ChartFrame), for charts that switch stocks: it
   *  opens every stock with the same candle width and the same gap before the price axis, and is
   *  reported back as the user zooms or pans. A saved `view.logicalRange` still wins over it. */
  frame?: ChartFrame | null
  onFrameChange?: (frame: ChartFrame) => void
  onAddAlert?: (price: number, kind: ChartAlertKind) => void
  onMoveAlert?: (id: number, price: number, which: 'price' | 'price2') => void
  onRemoveAlert?: (id: number) => void
  /** Right-click "Buy/Sell here": hands the side and price (null = market) to an order ticket. */
  onNewOrder?: (direction: 'long' | 'short', price: number | null) => void
  /** Dashed entry-to-exit lines (TradingChart's trades). */
  paths?: ChartPath[]
  /** The bar under the crosshair, or null when the pointer leaves - for a host's hover card. */
  onHoverTime?: (time: ReplayBar['time'] | null) => void
}

/** The framing a chart falls back to when nothing has been saved for it yet. */
const DEFAULT_VIEW_STATE: ReplayView = { logicalRange: null, paneHeights: {}, priceRanges: {} }

/** Which of an order's levels a drag is moving. 'entry' only exists while an order is pending. */
type DragField = 'entry' | 'stopLoss' | 'target'

/** A drag handle the pointer landed on. */
type DragHandle = { orderId: string; field: DragField; legId?: string }

/** One plotted line of an indicator. A single-line indicator stands in with a null key. */
type IndicatorLine = { key: string | null; label?: string; color?: string; lineStyle?: number }

/** The ticket's live preview: one entry price and the levels typed so far, no ids or quantities. */
type PreviewOrder = {
  direction: 'long' | 'short'
  entry: number
  stop_losses: number[]
  targets: number[]
}

/** A labelled arrow pinned to one bar. `time` matches a bar's own `time`, so it lands on that
 *  bar whatever the timeframe. */
export type ChartMarker = {
  time: ReplayBar['time']
  position: 'aboveBar' | 'belowBar'
  shape: 'arrowUp' | 'arrowDown'
  color: string
  /** Label beside the arrow. Optional: on a busy chart a bare arrow reads better than text over candles. */
  text?: string
  /** Arrow size, 1 = lightweight-charts' default. */
  size?: number
}

/** A line between two (time, price) points - a trade's entry to its exit. Read-only, drawn in the
 *  drawings layer so it follows pan and zoom; `time` matches a bar's own `time`. */
export type ChartPath = {
  id: string
  from: { time: ReplayBar['time']; price: number }
  to: { time: ReplayBar['time']; price: number }
  color: string
}

/** A pinned price window on a pane's scale, as lightweight-charts reports it. */
type PriceRange = { minValue: number; maxValue: number }

/** An anchor on the chart: a fractional bar index and a price, never pixels. */
type Anchor = { index: number; price: number }

/** The measure tool's two anchors, and whether the reading has been locked in place. */
type MeasureState = { a: Anchor; b: Anchor; locked?: boolean }

// --- drawings -----------------------------------------------------------------------------------
//
// Trendline / horizontal line / rectangle, drawn as one SVG layer over the canvas rather than as
// lightweight-charts series primitives: a primitive would need its own renderer class per shape and
// still couldn't be hit-tested or dragged without the same pointer code this file already runs for
// order lines. Every shape is stored as fractional bar index + price (never pixels), so pan, zoom,
// autoscale and new bars all keep it pinned to the price action it was drawn against.
export const DRAW_TOOLS: Record<string, { label: string; hint: string }> = {
  trendline: { label: 'Trend line', hint: 'Drag from one point to another' },
  hline: { label: 'Horizontal line', hint: 'Click a price' },
  rect: { label: 'Rectangle', hint: 'Drag out a zone' },
}
const DRAW_COLOR = '#38bdf8'
// Pointer slop for selecting an existing drawing, and the minimum drag that counts as a shape
// rather than a stray click.
const DRAW_HIT_PX = 6
const DRAW_MIN_PX = 4

// Distance from point p to segment ab, all in pixels. Used for both trendline hit-testing and each
// edge of a rectangle.
function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax
  const dy = by - ay
  const lenSq = dx * dx + dy * dy
  const t = lenSq ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq)) : 0
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

/** Re-places every drawn shape from its index/price anchors onto current pixels. React owns which
 *  elements exist (and their styling); this owns only where they sit, so the ~60x/s loop never
 *  touches React. Anchors ride in data-a/data-b as "index,price" strings. */
function paintDrawings(chart: IChartApi | null, series: ISeriesApi<any> | null, svg: SVGSVGElement | null) {
  if (!chart || !series || !svg) return
  const ts = chart.timeScale()
  const width = svg.clientWidth
  // every shape is in price-pane coordinates: one off the visible prices must not run into the
  // oscillator panes below
  svg.style.clipPath = `inset(0 0 ${Math.max(0, svg.clientHeight - chart.paneSize(0).height)}px 0)`
  const at = (attr: string | undefined) => {
    if (!attr) return null
    const [index, price] = attr.split(',').map(Number)
    const x = ts.logicalToCoordinate(index as never)
    const y = series.priceToCoordinate(price)
    return x == null || y == null ? null : { x, y }
  }
  for (const el of svg.querySelectorAll<SVGElement>('[data-a]')) {
    const a = at(el.dataset.a)
    const b = at(el.dataset.b)
    // A shape with a second anchor needs both; a horizontal line has only the first.
    if (!a || (el.dataset.b && !b)) {
      el.style.visibility = 'hidden'
      continue
    }
    el.style.visibility = 'visible'
    if (el.dataset.shape === 'hline') {
      el.setAttribute('x1', String(0))
      el.setAttribute('x2', String(width))
      el.setAttribute('y1', String(a.y))
      el.setAttribute('y2', String(a.y))
    } else if (el.dataset.shape === 'label') {
      // The measure readout, pinned above the middle of its own box and following it through pan,
      // zoom and autoscale like everything else here.
      el.setAttribute('transform', `translate(${(a.x + b!.x) / 2}, ${Math.min(a.y, b!.y)})`)
    } else if (el.dataset.shape === 'rect') {
      el.setAttribute('x', String(Math.min(a.x, b!.x)))
      el.setAttribute('y', String(Math.min(a.y, b!.y)))
      el.setAttribute('width', String(Math.abs(b!.x - a.x)))
      el.setAttribute('height', String(Math.abs(b!.y - a.y)))
    } else {
      el.setAttribute('x1', String(a.x))
      el.setAttribute('y1', String(a.y))
      el.setAttribute('x2', String(b!.x))
      el.setAttribute('y2', String(b!.y))
    }
  }
}

/** One drawing, positioned entirely by paintDrawings above - the geometry attributes here are just
 *  placeholders until the first frame runs. */
function DrawnShape({
  drawing,
  selected,
  dashed = false,
}: {
  /** A committed shape, or the one being dragged out - which has no id yet. */
  drawing: Drawing | Omit<Drawing, 'id'>
  selected?: boolean
  dashed?: boolean
}) {
  const [a, b] = drawing.points
  const anchors = {
    'data-shape': drawing.type === 'hline' ? 'hline' : drawing.type === 'rect' ? 'rect' : 'line',
    'data-a': `${a.index},${a.price}`,
    ...(b ? { 'data-b': `${b.index},${b.price}` } : {}),
  }
  const stroke = {
    stroke: DRAW_COLOR,
    strokeWidth: selected ? 2.5 : 1.5,
    strokeDasharray: dashed ? '4 3' : undefined,
    vectorEffect: 'non-scaling-stroke',
  }
  if (drawing.type === 'rect') {
    return (
      <rect {...anchors} {...stroke} fill={DRAW_COLOR} fillOpacity={0.1} x={0} y={0} width={0} height={0} />
    )
  }
  return <line {...anchors} {...stroke} x1={0} y1={0} x2={0} y2={0} />
}

/** The measure tool's zone and its readout. Both anchored in index/price like every other drawing,
 *  so the box stays on the price action it was drawn across while the chart pans and zooms.
 *
 *  The readout is a foreignObject rather than <text> lines: it is ordinary HTML in the app's own
 *  type and spacing, and it sizes itself to its content - three SVG <text> nodes would need their
 *  own width measured by hand to draw the pill behind them. */
function MeasureBox({ measure, bars }: { measure: MeasureState; bars: ReplayBar[] }) {
  const { a, b, locked } = measure
  const anchors = { 'data-a': `${a.index},${a.price}`, 'data-b': `${b.index},${b.price}` }
  const read = measureRange(bars, a, b)
  const tone = read.up ? COLORS.up : COLORS.down
  const sign = read.change >= 0 ? '+' : '−'
  const abs = Math.abs(read.change)

  return (
    <g>
      <rect
        {...anchors}
        data-shape="rect"
        x={0}
        y={0}
        width={0}
        height={0}
        fill={tone}
        fillOpacity={0.12}
        stroke={tone}
        strokeWidth={locked ? 1.5 : 1}
        strokeDasharray={locked ? undefined : '4 3'}
        vectorEffect="non-scaling-stroke"
      />
      {/* Height/width are the label's own box, generous on purpose: the pill inside is centred in
          it and sizes to its text, so nothing has to be measured to keep it symmetric. */}
      <g {...anchors} data-shape="label">
        <foreignObject x={-140} y={-78} width={280} height={72} style={{ overflow: 'visible' }}>
          <div className="flex justify-center">
            <div
              className="rounded-lg px-3 py-1.5 text-center text-[12px] leading-tight font-medium text-white tabular-nums shadow-md"
              style={{ backgroundColor: tone }}
            >
              <div>
                {sign}
                {price(abs)} {read.pct != null && `(${sign}${Math.abs(read.pct).toFixed(2)}%)`}
              </div>
              <div className="opacity-90">
                {read.bars} bar{read.bars === 1 ? '' : 's'}
                {read.elapsed ? `, ${read.elapsed}` : ''}
              </div>
              {read.volume != null && <div className="opacity-90">Vol {compact(read.volume)}</div>}
            </div>
          </div>
        </foreignObject>
      </g>
    </g>
  )
}

// What the pane at `index` is showing: the candles at 0, otherwise the oscillator type occupying
// that slot. This is the key persisted heights are stored under, and both the effect that applies
// them and the sampler that records them go through here so they can't disagree.
function paneKeyAt(index: number, oscillatorTypes: string[]) {
  if (index === 0) return PRICE_PANE_KEY
  return oscillatorTypes[index - FIRST_OSCILLATOR_PANE] ?? `pane${index}`
}

/** The price scale a pane is framed by, reached through its first series rather than
 *  pane.priceScale('right') - that throws when a pane has no right scale, and this runs on a timer
 *  over whatever panes happen to exist at the time. Pane 0's first series is the candles. */
function paneScale(pane: any, index: number, candleSeries: ISeriesApi<'Candlestick'> | null) {
  return index === 0 ? (candleSeries?.priceScale() ?? null) : (pane.getSeries()[0]?.priceScale() ?? null)
}

/** Two saved price ranges, compared. null means "this pane is on autoscale", which is a state worth
 *  storing as much as a pinned range is - restoring a range onto a scale the user left on auto
 *  would freeze it at yesterday's prices. */
function sameRange(a: PriceRange | null, b: PriceRange | null) {
  if (!a || !b) return !a && !b
  return a.minValue === b.minValue && a.maxValue === b.maxValue
}

// Series-map key for one line of one indicator. A single-line indicator passes lineKey = null and
// keys on its own id alone; a band keys on `id:upper`, `id:middle`, `id:lower`. Both the effect
// that creates the series and the one that feeds them go through here, so they can't disagree.
/** Line key of an oscillator's level band, alongside its real lines in the series map. */
const BAND_KEY = '__band'
const seriesKey = (indicatorKey: string, lineKey?: string | null) =>
  lineKey ? `${indicatorKey}:${lineKey}` : indicatorKey

// Signed percentage of `exit_price` away from entry, in the position's own direction (so a target
// reads + and a stop reads - for a short exactly as for a long). Shared by the price-line labels
// and the floating pills, which must never disagree about a level's distance.
function pctFromEntry(trade: Parameters<typeof tradeReturnPct>[0]) {
  const pct = tradeReturnPct(trade)
  if (pct == null) return '—'
  return `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%`
}

// Chart/series objects live in refs and persist across bar steps - only `resetKey` (symbol +
// timeframe) tears down and recreates the chart. Every other update (new bar revealed,
// indicator data) goes through .setData() on the existing series, so a user's zoom/pan survives
// stepping or playing forward instead of being wiped by fitContent() on every single bar.
const ReplayChart = forwardRef(function ReplayChart(
  {
    bars,
    indicators,
    orders,
    previewOrder,
    resetKey,
    onAdjustOrder,
    onPlaceLevel,
    onRemoveLevel,
    onAdjustLegQty,
    onRequestClose,
    onMoveToBreakeven,
    onCancelPending,
    markers = [],
    topLeft,
    readOnly = false,
    drawings = [],
    onDrawingsChange,
    // Which drawing tool is armed, and which saved shape is selected. Both are owned by BarReplay
    // because the picker for them lives in BottomBar (see its Draw popover), not on the chart.
    drawTool = null,
    onDrawToolChange,
    selectedDrawingId = null,
    onSelectDrawing,
    view,
    onViewChange,
    settings = DEFAULT_CHART_SETTINGS,
    alerts = [],
    frame,
    onFrameChange,
    onAddAlert,
    onMoveAlert,
    onRemoveAlert,
    onNewOrder,
    paths,
    onHoverTime,
  }: ReplayChartProps,
  ref: React.Ref<ReplayChartHandle>,
) {
  // subscribes to the theme so the options effect below re-applies colors when it changes
  const themeColors = useChartColors()
  const containerRef = useRef<HTMLDivElement | null>(null)
  const overlayRef = useRef<HTMLDivElement | null>(null)
  const drawLayerRef = useRef<SVGSVGElement | null>(null)
  const chartRef = useRef<IChartApi | null>(null)
  const candleSeriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null)
  const volumeSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null)
  const indicatorSeriesRef = useRef(new Map<string, ISeriesApi<'Line' | 'Baseline'>>())
  /** One price line per level, keyed `orderId:entry` or `orderId:stopLoss:legId`. */
  const orderLinesRef = useRef(new Map<string, IPriceLine>())
  const previewLinesRef = useRef<IPriceLine[]>([])
  /** One price line per alert level, keyed `alertId:price` or `alertId:price2` (a channel's bound). */
  const alertLinesRef = useRef(new Map<string, IPriceLine>())
  const hasFitRef = useRef(false)
  // Pane keys whose saved price scale has already been applied. Applied ONCE each: after that the
  // scale belongs to the user, and re-applying on a later render would snap their drag back.
  const restoredScalesRef = useRef(new Set())
  // Time of the bar under the crosshair, or null when the pointer is off the chart - drives the
  // OHLCV legend. Held as a ref too so the crosshair subscription can skip the setState on every
  // pixel of movement and only re-render when the pointer crosses into a different candle.
  const [hoverTime, setHoverTime] = useState<Time | null>(null)
  const hoverTimeRef = useRef<Time | null>(null)
  // Right-click context menu state: null when closed, { x, y, price } while open. See the
  // ContextMenu render at the bottom of this component.
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; price: number } | null>(null)
  // The shape currently being dragged out, before it's committed to the store. Local because
  // nothing outside the chart can act on half a rectangle.
  const [draft, setDraft] = useState<Omit<Drawing, 'id'> | null>(null)
  // TradingView's measure tool: { a, b, locked }, both anchors in {index, price}. Shift+click
  // drops `a`, the pointer drags `b` around, and the next click locks the reading so it can be
  // read (and stays put through pan/zoom) until the click after that dismisses it. Local and
  // never persisted - a measurement is a question you ask once, not a drawing you keep.
  const [measure, setMeasure] = useState<MeasureState | null>(null)
  const measureRef = useRef<MeasureState | null>(null)
  measureRef.current = measure
  const tool = drawTool
  const selectedId = selectedDrawingId
  // Through a ref, not called directly: the pointer listeners below are bound once per chart, so a
  // callback captured from the first render would go stale the moment BarReplay re-renders.
  const drawCbRef = useRef<{
    onDrawToolChange?: (tool: string | null) => void
    onSelectDrawing?: (id: string | null) => void
  }>({})
  drawCbRef.current = { onDrawToolChange, onSelectDrawing }
  const setTool = (next: string | null) => drawCbRef.current.onDrawToolChange?.(next)
  const setSelectedId = (next: string | null) => drawCbRef.current.onSelectDrawing?.(next)

  // Drag handlers close over ordersRef/onAdjustRef instead of orders/onAdjustOrder directly so
  // the pointer listeners only need attaching once per chart instance, not on every order change.
  const ordersRef = useRef(orders)
  ordersRef.current = orders
  const onAdjustRef = useRef(onAdjustOrder)
  onAdjustRef.current = onAdjustOrder
  // Same reason as ordersRef above: the pointer listeners are bound once per chart, so everything
  // the drawing branch reads has to come through a ref rather than a closed-over prop.
  const drawingsRef = useRef(drawings)
  drawingsRef.current = drawings
  // Read through a ref so toggling it never tears down and rebuilds the chart's pointer wiring.
  const readOnlyRef = useRef(readOnly)
  readOnlyRef.current = readOnly
  // Alerts through refs for the same reason as orders: the pointer wiring is bound once per chart.
  const alertsRef = useRef(alerts)
  alertsRef.current = alerts
  const alertCbRef = useRef({ onAddAlert, onMoveAlert })
  alertCbRef.current = { onAddAlert, onMoveAlert }
  const newOrderRef = useRef(onNewOrder)
  newOrderRef.current = onNewOrder
  const onDrawingsRef = useRef(onDrawingsChange)
  onDrawingsRef.current = onDrawingsChange
  const toolRef = useRef(tool)
  toolRef.current = tool
  // Read by the first-data effect and the sampler below, both of which must see the *current*
  // view without re-running (re-running the sampler would restart its interval on every render,
  // and re-running the data effect would re-frame the chart under the user mid-session).
  // Read ONCE, at mount. After that the chart itself is the authority on its own framing and this
  // ref is updated from the chart (see the sampler below), never from the prop again. Re-reading
  // it every render is what made panning stutter: each write went back through the store, the page
  // re-rendered, and a fresh `bars` array re-ran setData over every candle and every indicator on
  // every frame of the drag.
  const viewRef = useRef(view)
  // ...except when the host hands in a NEW view object (TradingChart opening another stock on a
  // given window): picked up at the next rebuild, so the framing pass uses it. A host that passes
  // one stable object (Bar Replay's initial view) never trips this.
  const viewPropRef = useRef(view)
  if (view !== viewPropRef.current) {
    viewPropRef.current = view
    viewRef.current = view
  }
  const barsRef = useRef(bars)
  barsRef.current = bars
  const onHoverTimeRef = useRef(onHoverTime)
  onHoverTimeRef.current = onHoverTime
  // The oldest bar's time as last drawn - when it moves earlier, history was prepended (see the data effect).
  const firstTimeRef = useRef<unknown>(null)
  // Which oscillator type sits in each pane below the price pane, in order. Written by the
  // indicator effect, read by the height sampler - a ref so the sampler's interval doesn't have to
  // be torn down and restarted every time the indicator list changes.
  const oscillatorTypesRef = useRef<string[]>([])
  const onViewChangeRef = useRef(onViewChange)
  onViewChangeRef.current = onViewChange
  // Read at framing time and by the range sampler - through refs, for the same reasons as viewRef.
  const frameRef = useRef(frame)
  frameRef.current = frame
  const onFrameChangeRef = useRef(onFrameChange)
  onFrameChangeRef.current = onFrameChange
  const barCountRef = useRef(bars.length)
  barCountRef.current = bars.length

  // Lets the caller (BarReplay, when a trade closes) grab a snapshot of exactly what's on the
  // chart right now - candles, indicators, RSI pane, order lines - to attach to the journaled
  // trade. `takeScreenshot` is lightweight-charts' own API (no html2canvas or similar needed);
  // canvas.toBlob is async, so this resolves a Blob (or null before the chart exists).
  useImperativeHandle(ref, () => ({
    showTimeRange: (from, to) => {
      const list = barsRef.current
      if (!list.length) return
      chartRef.current?.timeScale().setVisibleLogicalRange({
        from: barIndexAt(list, from),
        to: Math.min(barIndexAt(list, to), list.length - 1),
      })
    },
    captureScreenshot: () =>
      new Promise((resolve) => {
        const canvas = chartRef.current?.takeScreenshot()
        if (!canvas) {
          resolve(null)
          return
        }
        canvas.toBlob((blob) => resolve(blob), 'image/png')
      }),
    // Hands the CANDLE pane's price scale back to autoscale - and nothing else's. Called when the
    // replay is RELOCATED - a date jump, Shift+R, a restart - not on an ordinary bar step.
    //
    // A scale the user dragged or wheel-zoomed has autoScale off and stays exactly where they put
    // it. That is right while stepping through one stretch of chart and wrong the moment the data
    // underneath is replaced: 2013's candles at ₹120 rendered on a scale pinned to 2024's ₹1,400
    // are simply off-screen, and the fix looks like a broken chart rather than a pinned axis.
    // Called before the new bars are set, so setData's own autoscale pass does the fitting.
    autoscalePrice: () => {
      // The CANDLE pane only - the candle series' own scale IS the price pane's scale. An
      // oscillator's is a property of the indicator, not of the period on screen: RSI is 0..100 in
      // 2013 exactly as it is today, and a MACD pane sized by hand stays right through any jump.
      // Resetting those alongside the candles threw away a deliberate setting to fix a problem
      // they never had.
      const scale = candleSeriesRef.current?.priceScale()
      if (!scale) return
      scale.setAutoScale(true)
      // The SAVED range has to be cleared in the same breath. The restore effect below runs again
      // once the new bars land, and a stale range still sitting in `view` would pin the scale
      // straight back to where this call just released it (and would survive a reload besides).
      // null is how store.js spells "this pane is on autoscale" - and only the price key is
      // touched, so every oscillator pane keeps whatever it had saved.
      viewRef.current = {
        ...(viewRef.current ?? DEFAULT_VIEW_STATE),
        priceRanges: { ...viewRef.current?.priceRanges, [PRICE_PANE_KEY]: null },
      }
      onViewChangeRef.current?.({ priceRanges: viewRef.current?.priceRanges })
    },
  }))

  useEffect(() => {
    if (!containerRef.current) return
    const chart = createChart(containerRef.current, {
      autoSize: true,
      layout: { background: { color: 'transparent' }, textColor: COLORS.text, attributionLogo: false },
      grid: { vertLines: { visible: false }, horzLines: { color: COLORS.grid } },
      // timeVisible puts the clock on the axis for intraday timeframes; it's ignored for the
      // day-keyed ones, so it can stay on unconditionally. Bar times are pre-shifted to IST
      // (see minute_data.py) and the chart renders UTC, so this reads as market-local time.
      timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false },
      rightPriceScale: { borderVisible: false },
      // lightweight-charts defaults the crosshair to Magnet, which snaps its horizontal line (and
      // the price label) to the hovered bar's nearest OHLC. That makes the readout disagree with
      // the pointer - and with anything placed AT the pointer, like a drawing or a click-placed
      // level. Normal keeps the crosshair exactly where the mouse is.
      crosshair: { mode: CrosshairMode.Normal },
      localization: { priceFormatter: (p: number) => `₹${p.toFixed(2)}` },
    })
    chartRef.current = chart
    candleSeriesRef.current = chart.addSeries(CandlestickSeries, candleOptionsFrom(settings))
    // Overlaid on the price pane (pane 0), not a pane of its own - its own priceScaleId keeps it
    // independent of the candles' price scale, and scaleMargins squashes it into roughly the
    // bottom fifth of the pane so it sits behind the candles rather than fighting them for space.
    // priceFormat 'custom' is needed, not just 'volume' - the chart-level ₹ priceFormatter above
    // would otherwise stamp a ₹ in front of volume axis labels too (were the axis shown at all;
    // it isn't, see priceScale.visible below).
    volumeSeriesRef.current = chart.addSeries(HistogramSeries, {
      priceScaleId: VOLUME_PRICE_SCALE,
      priceFormat: { type: 'custom', formatter: compact, minMove: 1 },
      priceLineVisible: false,
      lastValueVisible: false,
    })
    chart.priceScale(VOLUME_PRICE_SCALE).applyOptions({
      scaleMargins: { top: 0.8, bottom: 0 },
      visible: false,
    })
    // A recreated chart (symbol or timeframe change) starts with no crosshair, and a hover time
    // from the previous symbol matches nothing in the new bars.
    hoverTimeRef.current = null
    setHoverTime(null)
    chart.subscribeCrosshairMove((param) => {
      const time = param.time ?? null
      if (time === hoverTimeRef.current) return
      hoverTimeRef.current = time
      setHoverTime(time)
      onHoverTimeRef.current?.(time as ReplayBar['time'] | null)
    })
    indicatorSeriesRef.current = new Map()
    orderLinesRef.current = new Map()
    previewLinesRef.current = []
    hasFitRef.current = false
    firstTimeRef.current = null
    restoredScalesRef.current = new Set()
    return () => {
      chart.remove()
      chartRef.current = null
      candleSeriesRef.current = null
      volumeSeriesRef.current = null
      indicatorSeriesRef.current = new Map()
      orderLinesRef.current = new Map()
      previewLinesRef.current = []
    }
    // Only reads `settings` at creation time - the reactive effect right below re-applies later
    // changes without needing to recreate (and reset the zoom/pan of) the whole chart.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey])

  // Re-applies candle colors when the user changes them in Settings, without recreating the
  // chart (which would wipe zoom/pan) - the creation effect above only sets them once, at mount.
  useEffect(() => {
    candleSeriesRef.current?.applyOptions(candleOptionsFrom(settings))
  }, [settings, themeColors])

  // The canvas: background, axis text, grid and the volume overlay. Same reasoning as the candle
  // colours - applied in place, so a live preview from the settings dialog never resets the zoom.
  useEffect(() => {
    const grid = settings.gridColor ?? COLORS.grid
    chartRef.current?.applyOptions({
      layout: {
        background: { color: settings.background ?? 'transparent' },
        textColor: settings.textColor ?? COLORS.text,
      },
      grid: {
        vertLines: { visible: !!settings.vertGridVisible, color: grid },
        horzLines: { visible: settings.horzGridVisible !== false, color: grid },
      },
    })
    volumeSeriesRef.current?.applyOptions({ visible: settings.volumeVisible !== false })
  }, [settings, resetKey, themeColors])

  // Blind replay: the time axis and the crosshair's date label go, so nothing on the chart says
  // when this is. resetKey is a dependency because a symbol/timeframe change recreates the chart.
  useEffect(() => {
    chartRef.current?.applyOptions({
      timeScale: { visible: !settings.blind },
      crosshair: { vertLine: { labelVisible: !settings.blind } },
    })
  }, [settings.blind, resetKey])

  // Drag-to-adjust: pointerdown near an entry/SL/target line grabs it (and pauses chart pan/zoom
  // so a vertical drag doesn't also scrub the timeline), pointermove repositions the line live
  // via applyOptions (cheap, no React re-render), pointerup commits the final price. Bound once
  // per chart instance (not per order-list change) via refs. Right-click (contextmenu) also
  // routes through here to pop the actions menu at the pointer.
  useEffect(() => {
    const container = containerRef.current
    const chart = chartRef.current
    if (!container || !chart) return

    // What the pointer is currently dragging: an order level, or a shape being drawn out.
    let drag: { orderId: string; field: DragField; legId?: string } | null = null
    let alertDrag: { id: number; which: 'price' | 'price2' } | null = null
    let drawStart: Anchor | null = null

    const priceAt = (clientY: number) => {
      const rect = container.getBoundingClientRect()
      return candleSeriesRef.current?.coordinateToPrice(clientY - rect.top) ?? null
    }
    const coordFor = (price: number) => candleSeriesRef.current?.priceToCoordinate(price) ?? null

    // The right-hand axis strip of whichever pane the cursor is over (price pane or any oscillator
    // pane below it), or null anywhere else. Everything in that strip belongs to the price scale -
    // drag- and wheel-zoom - not to the chart body. X comes from the container because a pane's own
    // element stops at the axis; Y comes from the pane element, which is exact (no separator drift).
    const axisAt = (e: any) => {
      // X first, and from the candle scale: the right axis is one column shared by every pane (that
      // is why their labels line up), and a press in the chart body must reach the line-drag below
      // without touching a pane API at all.
      const rect = container.getBoundingClientRect()
      const axisWidth = candleSeriesRef.current?.priceScale().width() ?? 0
      if (!axisWidth || e.clientX < rect.right - axisWidth) return null
      for (const pane of chart.panes()) {
        const el = pane.getHTMLElement()
        if (!el) continue
        const paneRect = el.getBoundingClientRect()
        if (e.clientY < paneRect.top || e.clientY > paneRect.bottom) continue
        // Pane 0's first series is the candles; the oscillator panes hold only their own lines.
        const series = pane.paneIndex() === 0 ? candleSeriesRef.current : pane.getSeries()[0]
        if (!series) continue
        return { scale: series.priceScale(), series, top: paneRect.top }
      }
      return null
    }

    // A position can have several stop-loss legs AND several target legs (both are ladders, see
    // orderEngine.js/store.js) - each leg on either side is its own draggable line. Pending
    // orders' entry price is draggable too (limit price still un-fired); a filled position's
    // entry line is history and stays fixed.
    const findHandle = (clientY: number): DragHandle | null => {
      if (readOnlyRef.current) return null
      const rect = container.getBoundingClientRect()
      const y = clientY - rect.top
      for (const order of ordersRef.current) {
        if (order.status === 'pending') {
          const coord = coordFor(order.entryPrice)
          if (coord != null && Math.abs(coord - y) <= DRAG_HIT_PX)
            return { orderId: order.id, field: 'entry' }
        }
        // a draft's legs move too: they are what the ticket will send
        if (order.status !== 'open' && !order.draft) continue
        const sides: [Exclude<DragField, 'entry'>, ReplayLeg[]][] = [
          ['stopLoss', order.stopLosses ?? []],
          ['target', order.targets ?? []],
        ]
        for (const [field, legs] of sides) {
          for (const leg of legs) {
            const coord = coordFor(leg.price)
            if (coord != null && Math.abs(coord - y) <= DRAG_HIT_PX)
              return { orderId: order.id, field, legId: leg.id }
          }
        }
      }
      return null
    }

    // An alert level under the pointer. Checked after the order levels: a stop you can be filled
    // at wins a press over an alert that only notifies.
    const findAlert = (clientY: number) => {
      if (!alertCbRef.current.onMoveAlert) return null
      const y = clientY - container.getBoundingClientRect().top
      for (const a of alertsRef.current)
        for (const which of ['price', 'price2'] as const) {
          const price = a[which]
          if (price == null) continue
          const coord = coordFor(price)
          if (coord != null && Math.abs(coord - y) <= DRAG_HIT_PX) return { id: a.id, which }
        }
      return null
    }

    // Where a pointer sits in chart terms: a fractional bar index and a price. Both survive pan,
    // zoom and autoscale, which is what makes a drawing stay on the price action it was drawn on.
    const anchorAt = (e: any) => {
      const rect = container.getBoundingClientRect()
      const x = e.clientX - rect.left
      const y = e.clientY - rect.top
      // Drawings belong to the candle pane only - an oscillator pane has its own scale, and a
      // trendline anchored to a price would land somewhere meaningless in it.
      if (y > chart.paneSize(0).height) return null
      const index = chart.timeScale().coordinateToLogical(x)
      const price = candleSeriesRef.current?.coordinateToPrice(y)
      return index == null || price == null ? null : { index, price }
    }

    // The topmost drawing within DRAW_HIT_PX of the pointer, newest first (last drawn sits on top,
    // same as it renders).
    const hitDrawing = (e: any) => {
      const rect = container.getBoundingClientRect()
      const px = e.clientX - rect.left
      const py = e.clientY - rect.top
      const ts = chart.timeScale()
      const series = candleSeriesRef.current
      if (!series) return null
      const at = (p: { index: number; price: number }) => {
        const x = ts.logicalToCoordinate(p.index as never)
        const y = series.priceToCoordinate(p.price)
        return x == null || y == null ? null : { x, y }
      }
      for (const d of [...drawingsRef.current].reverse()) {
        const a = at(d.points[0])
        if (!a) continue
        if (d.type === 'hline') {
          if (Math.abs(py - a.y) <= DRAW_HIT_PX) return d
          continue
        }
        const b = at(d.points[1])
        if (!b) continue
        if (d.type === 'trendline') {
          if (distToSegment(px, py, a.x, a.y, b.x, b.y) <= DRAW_HIT_PX) return d
          continue
        }
        // Rectangle: grabbed by its border, not its fill - a big rectangle would otherwise swallow
        // every click inside it, including the ones meant for the candles.
        const edges = [
          [a.x, a.y, b.x, a.y],
          [b.x, a.y, b.x, b.y],
          [b.x, b.y, a.x, b.y],
          [a.x, b.y, a.x, a.y],
        ]
        if (edges.some((seg) => distToSegment(px, py, seg[0], seg[1], seg[2], seg[3]) <= DRAW_HIT_PX))
          return d
      }
      return null
    }

    const onPointerDown = (e: any) => {
      // Right-click is handled by onContextMenu below - do NOT grab a drag for it, or moving
      // the mouse between right-click and menu selection scrubs a level around.
      if (e.button !== 0) return
      // findHandle matches on Y alone, so a press on the price axis that happens to line up with
      // an order level would grab that level instead of letting the axis drag-zoom the scale.
      if (axisAt(e)) return
      // The pills sit ON their own price line, so every click inside one is also inside the
      // drag hit-zone - without this, clicking a pill's ✕ or focusing its qty input would grab
      // the line and freeze the chart's pan/zoom underneath.
      if (overlayRef.current?.contains(e.target)) return
      // Measure tool (TradingView's Shift+click). Checked before order lines and drawings: Shift is
      // an explicit "I'm measuring, not trading", and the two anchors are usually dropped right on
      // top of the levels that would otherwise swallow the press.
      if (e.shiftKey && !toolRef.current) {
        const anchor = anchorAt(e)
        if (!anchor) return
        // Pan is off for the rubber-band phase only - the pointer moves with no button down, but a
        // stray drag would otherwise slide the chart out from under the anchor being placed.
        chart.applyOptions({ handleScroll: false, handleScale: false })
        setMeasure({ a: anchor, b: anchor, locked: false })
        return
      }
      if (measureRef.current) {
        // Second click locks the reading in place; the click after that dismisses it. Either way
        // the press is spent on the measurement and doesn't also select or move something.
        chart.applyOptions({ handleScroll: true, handleScale: true })
        setMeasure((m) => (m && !m.locked ? { ...m, locked: true } : null))
        return
      }
      const handle = findHandle(e.clientY)
      if (handle) {
        drag = handle
        chart.applyOptions({ handleScroll: false, handleScale: false })
        container.style.cursor = 'ns-resize'
        return
      }
      const alertHit = findAlert(e.clientY)
      if (alertHit) {
        alertDrag = alertHit
        chart.applyOptions({ handleScroll: false, handleScale: false })
        container.style.cursor = 'ns-resize'
        return
      }
      // An order line always wins the press (checked above): the levels you can actually get
      // filled at matter more than a sketch drawn near them.
      const armed = toolRef.current as Drawing['type'] | null
      if (armed) {
        const anchor = anchorAt(e)
        if (!anchor) return
        // A horizontal line needs no drag - one click is the whole shape.
        if (armed === 'hline') {
          commitDrawing({ type: 'hline', points: [anchor] })
          return
        }
        drawStart = anchor
        setDraft({ type: armed, points: [anchor, anchor] })
        return
      }
      setSelectedId(hitDrawing(e)?.id ?? null)
    }
    const commitDrawing = (shape: Omit<Drawing, 'id'>) => {
      const drawing: Drawing = { id: crypto.randomUUID(), ...shape }
      onDrawingsRef.current?.([...drawingsRef.current, drawing])
      setDraft(null)
      setSelectedId(drawing.id)
      // One shape per arming, like the old draw-zone tool: the common case is drawing one line and
      // going straight back to reading the chart.
      setTool(null)
    }
    const onPointerMove = (e: any) => {
      const measuring = measureRef.current
      if (measuring && !measuring.locked) {
        const anchor = anchorAt(e)
        if (anchor) setMeasure((m) => (m && !m.locked ? { ...m, b: anchor } : m))
        return
      }
      if (drawStart) {
        const anchor = anchorAt(e)
        if (anchor && drawStart) {
          const from = drawStart
          setDraft((d) => (d ? { ...d, points: [from, anchor] } : d))
        }
        return
      }
      if (alertDrag) {
        const price = priceAt(e.clientY)
        if (price != null)
          alertLinesRef.current.get(`${alertDrag.id}:${alertDrag.which}`)?.applyOptions({ price })
        return
      }
      if (!drag) return
      const price = priceAt(e.clientY)
      if (price == null) return
      // Entry-line drag on a pending order: no legId, key by role alone (see the line-drawing
      // effect below for the matching key format).
      const key =
        drag.field === 'entry' ? `${drag.orderId}:entry` : `${drag.orderId}:${drag.field}:${drag.legId}`
      orderLinesRef.current.get(key)?.applyOptions({ price })
    }
    const onPointerUp = (e: any) => {
      // Shift+DRAG is the same gesture with the button held: releasing after a real drag locks the
      // reading, exactly where a second click would have. A release that never moved is the first
      // half of the click-move-click form, so it leaves the band live and following the pointer.
      const measuring = measureRef.current
      if (measuring && !measuring.locked) {
        const ts = chart.timeScale()
        const rect = container.getBoundingClientRect()
        const x0 = ts.logicalToCoordinate(measuring.a.index as never) ?? 0
        const y0 = candleSeriesRef.current?.priceToCoordinate(measuring.a.price) ?? 0
        if (Math.hypot(e.clientX - rect.left - x0, e.clientY - rect.top - y0) >= DRAW_MIN_PX) {
          chart.applyOptions({ handleScroll: true, handleScale: true })
          setMeasure((m) => (m ? { ...m, locked: true } : m))
        }
        return
      }
      if (drawStart) {
        const start = drawStart
        const type = toolRef.current
        drawStart = null
        const anchor = anchorAt(e)
        const rect = container.getBoundingClientRect()
        const ts = chart.timeScale()
        const x0 = ts.logicalToCoordinate(start.index as never) ?? 0
        const y0 = candleSeriesRef.current?.priceToCoordinate(start.price) ?? 0
        // A click that never really moved is a mis-click, not a zero-size shape: drop it and leave
        // the tool armed so the next press still draws.
        const moved = Math.hypot(e.clientX - rect.left - x0, e.clientY - rect.top - y0) >= DRAW_MIN_PX
        if (anchor && moved && type) commitDrawing({ type: type as Drawing['type'], points: [start, anchor] })
        else setDraft(null)
        return
      }
      if (alertDrag) {
        const { id, which } = alertDrag
        const price = priceAt(e.clientY)
        alertDrag = null
        chart.applyOptions({ handleScroll: true, handleScale: true })
        container.style.cursor = ''
        if (price != null) alertCbRef.current.onMoveAlert?.(id, price, which)
        return
      }
      if (!drag) return
      const { orderId, field, legId } = drag
      const price = priceAt(e.clientY)
      drag = null
      chart.applyOptions({ handleScroll: true, handleScale: true })
      container.style.cursor = ''
      if (price != null) onAdjustRef.current?.(orderId, field, price, legId ?? '')
    }
    // Two-finger scroll (or wheel) over the price axis zooms it, the same way dragging the axis
    // already does - lightweight-charts only wires the drag, so a trackpad leaves the axis inert.
    // Capture phase + stopPropagation so the chart's own wheel handler doesn't also zoom time.
    const onWheel = (e: any) => {
      const axis = axisAt(e)
      if (!axis) return
      const range = axis.scale.getVisibleRange()
      if (!range) return
      e.preventDefault()
      e.stopPropagation()
      // Zoom about the value under the cursor, so the level being studied stays put.
      const pivot = axis.series?.coordinateToPrice(e.clientY - axis.top) ?? (range.from + range.to) / 2
      const k = Math.exp(e.deltaY * 0.002) // scroll down = zoom out
      const from = pivot - (pivot - range.from) * k
      const to = pivot + (range.to - pivot) * k
      if (Math.abs(to - from) < 1e-6) return
      axis.scale.setVisibleRange({ from, to })
    }
    const onContextMenu = (e: any) => {
      e.preventDefault()
      // The menu only ever offers actions - adding a level, moving a stop, cancelling. With
      // nothing to act on, opening it would be an empty box over a chart.
      // A finished trade offers nothing - except arming an alert, which is about the market now.
      if (readOnlyRef.current && !alertCbRef.current.onAddAlert && !newOrderRef.current) return
      const rect = container.getBoundingClientRect()
      const price = priceAt(e.clientY)
      if (price == null) return
      // Cursor-relative coords for the menu's absolute positioning inside the chart container.
      setCtxMenu({ x: e.clientX - rect.left, y: e.clientY - rect.top, price })
    }

    container.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
    container.addEventListener('contextmenu', onContextMenu)
    container.addEventListener('wheel', onWheel, { capture: true, passive: false })
    return () => {
      container.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      container.removeEventListener('contextmenu', onContextMenu)
      container.removeEventListener('wheel', onWheel, { capture: true })
    }
  }, [resetKey])

  // Everything about the oscillator levels that rebuilds the indicator series when it changes.
  const levelDeps = [
    settings.rsiLevels,
    settings.levelUpperColor,
    settings.levelLowerColor,
    settings.levelBandVisible,
    settings.levelBandColor,
  ]

  // Indicator SERIES objects only change when the indicator list itself changes - not on every
  // bar step, so their zoom-affecting add/remove doesn't fire during normal replay. Overlays
  // (EMA/SMA, the previous-day levels) draw on the price pane; oscillators (anything with
  // `pane: 'separate'`, see lib/indicators.js) get their own pane beneath it.
  //
  // One pane PER OSCILLATOR TYPE, not one shared pane: each type declares a fixed `range`, and
  // they don't match - RSI runs 0..100 while CLV and wick asymmetry run -1..1. Sharing a price
  // scale between those flattens the small-range ones into a line at the bottom. Two RSIs of
  // different periods do still share a pane, which is the point of keying by type.
  useEffect(() => {
    const chart = chartRef.current
    if (!chart) return
    indicatorSeriesRef.current.forEach((series) => chart.removeSeries(series))

    // Pane index is 1 + the type's position in this list; 0 stays the price pane. Mirrored into a
    // ref so the height sampler below can turn a pane index back into the type it's showing
    // without recomputing (or re-running on every indicator change).
    const oscillatorTypes = [
      ...new Set(indicators.filter((i) => INDICATOR_TYPES[i.type]?.pane === 'separate').map((i) => i.type)),
    ]
    oscillatorTypesRef.current = oscillatorTypes
    // Drop panes left behind by a removed oscillator, highest first so the surviving indices below
    // don't shift under us mid-loop.
    for (let p = chart.panes().length - 1; p > oscillatorTypes.length; p--) chart.removePane(p)

    const next = new Map()
    indicators.forEach((ind, i: number) => {
      const type = INDICATOR_TYPES[ind.type]
      const separatePane = type?.pane === 'separate'
      const paneIndex = separatePane ? FIRST_OSCILLATOR_PANE + oscillatorTypes.indexOf(ind.type) : 0
      // Multi-line types (bands, MACD, stochastic) declare their sub-series; single-line ones get
      // a synthetic one so this loop is the only code path. The map key carries the line, so the
      // data effect can address each series independently.
      const lines: IndicatorLine[] = type?.lines ?? [{ key: null }]
      const levels = separatePane ? levelsOf(ind, settings.rsiLevels) : []

      // The shaded band between the outermost levels (RSI's 30-70), drawn first so the lines sit
      // on top of it. A baseline series pinned at the upper level, filled down to the lower one.
      if (
        separatePane &&
        type.range &&
        levels.length >= 2 &&
        settings.levelBandVisible !== false &&
        !ind.hidden
      ) {
        const [minValue, maxValue] = type.range
        const band = chart.addSeries(
          BaselineSeries,
          {
            baseValue: { type: 'price', price: Math.min(...levels) },
            topFillColor1: fade(settings.levelBandColor ?? '#7e57c2', 0.12),
            topFillColor2: fade(settings.levelBandColor ?? '#7e57c2', 0.12),
            topLineColor: 'rgba(0, 0, 0, 0)',
            bottomLineColor: 'rgba(0, 0, 0, 0)',
            lineVisible: false,
            priceLineVisible: false,
            lastValueVisible: false,
            crosshairMarkerVisible: false,
            autoscaleInfoProvider: () => ({ priceRange: { minValue, maxValue } }),
          },
          paneIndex,
        )
        next.set(seriesKey(ind.key, BAND_KEY), band)
      }

      lines.forEach((line, lineIndex) => {
        const series = chart.addSeries(
          LineSeries,
          {
            color: indicatorLineColor(ind, i, line, lineIndex),
            lineWidth: (ind.lineWidth ?? 1) as never,
            lineStyle: (ind.lineStyle ?? line.lineStyle ?? type?.lineStyle ?? 0) as never,
            visible: !ind.hidden,
            crosshairMarkerVisible: false,
            // Only the first line of a group gets a value badge on the axis - three bands would
            // otherwise stack three overlapping labels on one another.
            lastValueVisible: separatePane && lineIndex === 0,
            priceLineVisible: false,
          },
          paneIndex,
        )

        // The scale and its reference lines belong to the PANE, so they're configured once per
        // indicator (on its first line), not once per line.
        if (separatePane && lineIndex === 0) {
          // A type with no `range` (MACD, ATR, relative volume) is left to autoscale: it reads in
          // price units or is otherwise unbounded, so no fixed band could fit every symbol.
          //
          // Where there IS a range, autoscaleInfoProvider alone pins the pane to it (the library's
          // documented recipe). Do NOT also set the price scale's `autoScale: false` - that
          // freezes the scale at whatever range it holds and disables the autoscaling this
          // provider feeds, so on a reload (series created while `bars` is still empty, see the
          // data effect's early return) the range never picks up the provider's values and the
          // line renders off-screen.
          if (type.range) {
            const [minValue, maxValue] = type.range
            series.applyOptions({
              autoscaleInfoProvider: () => ({ priceRange: { minValue, maxValue } }),
            })
          }
          // RSI's bands are user-configurable (store.js's rsiLevels); every other oscillator
          // carries its own in the registry. Colored by which half of its range they sit in - the
          // upper one reads as the "stretched" side, same convention as the classic 30/70 pair.
          // An unbounded type has no halves, so its levels stay neutral.
          const midpoint = type.range ? (type.range[0] + type.range[1]) / 2 : null
          levels.forEach((level) => {
            const color =
              midpoint == null || level === midpoint
                ? COLORS.text
                : level > midpoint
                  ? themed(settings.levelUpperColor ?? settings.bodyDownColor)
                  : themed(settings.levelLowerColor ?? settings.bodyUpColor)
            series.createPriceLine({
              price: level,
              color,
              lineWidth: 1,
              lineStyle: 2,
              title: String(level),
            })
          })
        }
        next.set(seriesKey(ind.key, line.key), series)
      })
    })
    indicatorSeriesRef.current = next
    // Pane heights come from the persisted view, keyed by what each pane SHOWS, so a
    // dragged-taller RSI pane survives a reload - and stays with RSI when the panes around it are
    // added or removed. A pane with no saved height falls back to the default, which is why
    // adding a third oscillator doesn't resize the two already on screen.
    const heights = view?.paneHeights ?? {}
    chart.panes().forEach((pane, index) => {
      const key = paneKeyAt(index, oscillatorTypes)
      const fallback = index === 0 ? PRICE_PANE_STRETCH : OSCILLATOR_STRETCH
      pane.setStretchFactor(heights[key] ?? fallback)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [indicators, resetKey, themeColors, ...levelDeps])

  // Data updates - runs on every bar step, but only ever calls .setData() on already-existing
  // series, never recreates the chart. The initial framing only fires once per resetKey (first
  // data after a symbol/timeframe change or fresh replay start), never on subsequent steps.
  //
  // A persisted zoom window wins if there is one, so a reload lands exactly where you left off.
  // Otherwise it shows the most recent INITIAL_VISIBLE_BARS bars rather than fitContent()'ing the
  // entire history (which, starting deep into a symbol's history, would zoom out to cram thousands
  // of candles into view instead of a readable recent window).
  useEffect(() => {
    const candles = candleSeriesRef.current
    if (!candles || bars.length === 0) return
    // Older bars prepended (streaming history in as the user scrolls left): every logical index moves
    // right by the number added, so the window is moved with them - otherwise the view jumps.
    const prevFirst = firstTimeRef.current
    const scale = chartRef.current?.timeScale()
    const before =
      hasFitRef.current && prevFirst != null && prevFirst !== bars[0].time
        ? scale?.getVisibleLogicalRange()
        : null
    const added = before ? barIndexAt(bars, prevFirst as number) : 0
    firstTimeRef.current = bars[0].time
    // b.time, not b.date: for daily timeframes the two are the same "YYYY-MM-DD" business day,
    // but intraday bars carry a unix timestamp there (b.date stays the calendar day, which is
    // what the date-jump pickers match on). See lib/replay.js.
    // The cast is the library boundary: a bar's `time` is a unix second or a "YYYY-MM-DD"
    // business day, both of which lightweight-charts accepts, but its `Time` is a branded type
    // that a plain number can't be widened into.
    candles.setData(
      ascending(bars).map((b) => ({
        time: b.time,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
      })) as never,
    )
    volumeSeriesRef.current?.setData(
      ascending(bars).map((b) => ({
        time: b.time,
        value: b.volume ?? 0,
        color:
          b.close >= b.open
            ? fade(themed(settings.bodyUpColor), 0.5)
            : fade(themed(settings.bodyDownColor), 0.5),
      })) as never,
    )
    // Full bars, not a {time, close} projection: the moving averages only read `close`, but the
    // candle-shape indicators need open/high/low, the volume ones need `volume`, and VWAP and the
    // previous-day levels need `date` to find the session boundaries.
    indicators.forEach((ind) => {
      const type = INDICATOR_TYPES[ind.type]
      if (!type) return
      // Multi-line types return an object keyed by line; single-line ones return a bare array.
      const computed = type.compute(bars, ind.period ?? 0)
      const lines: IndicatorLine[] = type.lines ?? [{ key: null }]
      const band = indicatorSeriesRef.current.get(seriesKey(ind.key, BAND_KEY))
      band?.setData(
        ascending(bars).map((b) => ({
          time: b.time,
          value: Math.max(...levelsOf(ind, settings.rsiLevels)),
        })) as never,
      )
      lines.forEach((line) => {
        const series = indicatorSeriesRef.current.get(seriesKey(ind.key, line.key))
        if (!series) return
        const data = line.key ? (computed as Record<string, Point[]>)[line.key] : (computed as Point[])
        series.setData(ascending(data ?? []) as never)
      })
    })
    // Attached after setData, so every marker lands on a bar that exists. The plugin replaces its
    // whole set on each call, which is what makes a range change an update rather than a leak.
    if (markers.length) createSeriesMarkers(candles, markers as never)
    if (before && added > 0)
      scale!.setVisibleLogicalRange({ from: before.from + added, to: before.to + added })

    if (!hasFitRef.current) {
      // Deferred a frame: with autoSize the chart measures its container asynchronously, so on a
      // cold mount (data already in cache, nothing to wait for) this runs while the chart is still
      // zero-width. Framing a zero-width chart sticks - the range is kept through the resize, and
      // the candles end up crushed into a sliver at the right edge. A frame later the width is real.
      const frame = requestAnimationFrame(() => {
        const scale = chartRef.current?.timeScale()
        if (!scale) return
        // Marked inside the frame, not right after scheduling it: `bars` is a fresh array on
        // every BarReplay render (allBars.slice), so this effect re-runs constantly, and its
        // cleanup cancels the pending frame. Flagging outside meant a re-render landing in the
        // same frame killed the only framing pass there would ever be - the chart then sat on
        // lightweight-charts' defaults (barSpacing 6, no right offset) and a reload lost the
        // saved window. Flagging inside means a cancelled pass is simply rescheduled.
        hasFitRef.current = true
        const saved = viewRef.current?.logicalRange
        const relative = frameRef.current
        if (saved) {
          scale.setVisibleLogicalRange(saved)
        } else if (relative) {
          // the last bar sits `gap` bars in from the right edge, `span` bars across - whatever stock
          const to = bars.length - 1 + relative.gap
          scale.setVisibleLogicalRange({ from: to - relative.span, to })
        } else if (bars.length > INITIAL_VISIBLE_BARS) {
          scale.setVisibleLogicalRange({ from: bars.length - INITIAL_VISIBLE_BARS, to: bars.length - 1 })
        } else {
          scale.fitContent()
        }
      })
      return () => cancelAnimationFrame(frame)
    }
    // Deps must stay a superset of the series-creating effect's: anything that makes that effect
    // tear down and rebuild the series (rsiLevels, resetKey) has to re-run this one too, or the
    // freshly created series sit there with no data until the next bar step.
  }, [
    bars,
    indicators,
    markers,
    resetKey,
    settings.bodyUpColor,
    settings.bodyDownColor,
    themeColors,
    ...levelDeps,
  ])

  // Restores each pane's saved price scale. Per pane rather than once for the whole chart: an
  // oscillator pane added mid-session (adding RSI after the chart is already up) doesn't exist when
  // the first-data framing runs, and would otherwise sit on autoscale until a reload.
  //
  // A saved `null` means "this pane was left on autoscale", which is restored as autoscale rather
  // than pinned to a stale range - the two states are stored apart for exactly this reason (see
  // store.js's priceRanges). Runs after the data effect above, so setData's own autoscale pass has
  // already happened and can't overwrite what this puts back.
  useEffect(() => {
    const chart = chartRef.current
    const saved = viewRef.current?.priceRanges
    if (!chart || !saved || bars.length === 0) return
    chart.panes().forEach((pane, index) => {
      const key = paneKeyAt(index, oscillatorTypesRef.current)
      if (restoredScalesRef.current.has(key) || !(key in saved)) return
      const priceScale = paneScale(pane, index, candleSeriesRef.current)
      if (!priceScale) return
      if (saved[key]) priceScale.setVisibleRange(saved[key])
      else priceScale.setAutoScale(true)
      restoredScalesRef.current.add(key)
    })
  }, [bars, indicators, resetKey])

  // Entry/SL/target lines for every order (pending limits get a dotted amber entry line, filled
  // positions get a dashed gray one). Keyed by `orderId:role` so the drag effect above can
  // reposition a single line without a full redraw.
  //
  // Every line is deliberately title-less: lightweight-charts draws a price line's title hard
  // against the price scale, where it collides with the axis labels and gets clipped. The floating
  // pills (PositionPills below) carry all the text instead, sitting 80% along the line where
  // there's room for it - so the line here is only the line.
  useEffect(() => {
    const candles = candleSeriesRef.current
    if (!candles) return
    orderLinesRef.current.forEach((line) => candles.removePriceLine(line))
    const next = new Map()
    orders.forEach((order: ReplayOrder) => {
      const pending = order.status === 'pending'
      next.set(
        `${order.id}:entry`,
        candles.createPriceLine({
          price: order.entryPrice,
          color: pending ? '#eab308' : '#9ca3af',
          lineWidth: 1,
          lineStyle: pending ? 3 : 2,
          title: '',
        }),
      )
      const slLegs = order.stopLosses ?? []
      slLegs.forEach((leg: ReplayLeg) => {
        next.set(
          `${order.id}:stopLoss:${leg.id}`,
          candles.createPriceLine({
            price: leg.price,
            color: COLORS.down,
            lineWidth: 1,
            // Pending orders' protective legs sit dotted (matching the dotted entry line) - they
            // aren't armed yet, they're just where they'll BE once the limit fills.
            lineStyle: pending ? 1 : 2,
            title: '',
          }),
        )
      })
      const targetLegs = order.targets ?? []
      targetLegs.forEach((leg: ReplayLeg) => {
        next.set(
          `${order.id}:target:${leg.id}`,
          candles.createPriceLine({
            price: leg.price,
            color: COLORS.up,
            lineWidth: 1,
            lineStyle: pending ? 1 : 2,
            title: '',
          }),
        )
      })
    })
    orderLinesRef.current = next
    // No longer redraws on every `bars` change: the lines are title-less now, so a new bar can't
    // change anything about them. The live return moved to the pills, which re-render on their own.
  }, [orders, resetKey])

  // Alert levels: amber, dotted when paused. Title-less like the order lines - the pill carries the
  // text. A channel alert draws both bounds, each draggable on its own.
  useEffect(() => {
    const candles = candleSeriesRef.current
    if (!candles) return
    alertLinesRef.current.forEach((line) => candles.removePriceLine(line))
    const next = new Map<string, IPriceLine>()
    for (const a of alerts)
      for (const which of ['price', 'price2'] as const) {
        const price = a[which]
        if (price == null) continue
        next.set(
          `${a.id}:${which}`,
          candles.createPriceLine({
            price,
            color: a.active ? ALERT_COLOR : '#9ca3af',
            lineWidth: 1,
            lineStyle: a.active ? 2 : 1,
            title: '',
          }),
        )
      }
    alertLinesRef.current = next
  }, [alerts, resetKey])

  // Writes the chart's framing (zoom window, pane heights, price scales) back into the persisted
  // store, so a reload restores it. Driven by the time scale's own range-change event - the one
  // thing the chart actually tells us about - rather than a timer.
  //
  // Only writes when something moved: the event also fires on every new bar and on our own restore
  // call, and a no-op write would churn the store and localStorage on each step.
  //
  // ponytail: a pane-separator drag and a price-axis drag emit nothing of their own, so they are
  // saved on the next pan/zoom or bar step rather than immediately. Add a second listener when
  // that lag is actually annoying.
  useEffect(() => {
    const chart = chartRef.current
    if (!chart) return
    const timeScale = chart.timeScale()

    const sample = (range?: { from: number; to: number } | null) => {
      // Before the initial framing has run, the range on offer is lightweight-charts' default -
      // storing it would overwrite the very window we are about to restore.
      if (!hasFitRef.current) return

      // the relative framing, for charts that carry it from stock to stock
      if (range && onFrameChangeRef.current && barCountRef.current) {
        const next = {
          span: Math.round((range.to - range.from) * 100) / 100,
          gap: Math.round((range.to - (barCountRef.current - 1)) * 100) / 100,
        }
        const prev = frameRef.current
        if (!prev || Math.abs(prev.span - next.span) > 0.05 || Math.abs(prev.gap - next.gap) > 0.05)
          onFrameChangeRef.current(next)
      }

      // Keyed by what each pane shows, not by its index - see store.js's paneHeights.
      const heights: Record<string, number> = {}
      const priceRanges: ReplayView['priceRanges'] = {}
      chart.panes().forEach((pane, index) => {
        const key = paneKeyAt(index, oscillatorTypesRef.current)
        heights[key] = pane.getStretchFactor()
        const priceScale = paneScale(pane, index, candleSeriesRef.current)
        if (!priceScale) return
        // autoScale is the question being answered here, not the range: a scale left on auto has a
        // visible range too, and storing it would silently pin the scale on the next reload.
        priceRanges[key] = priceScale.options().autoScale ? null : priceScale.getVisibleRange()
      })

      const prev: Partial<ReplayView> = viewRef.current ?? {}
      const movedRange =
        range && (range.from !== prev.logicalRange?.from || range.to !== prev.logicalRange?.to)
      const movedPanes = Object.entries(heights).some(([key, value]) => prev.paneHeights?.[key] !== value)
      const movedScales = Object.entries(priceRanges).some(
        ([key, value]) =>
          !(key in (prev.priceRanges ?? {})) || !sameRange(prev.priceRanges?.[key] ?? null, value),
      )
      if (!movedRange && !movedPanes && !movedScales) return

      // The chart's own state is what the next sample diffs against - nothing flows back in from
      // the store, so this has to be kept current here.
      viewRef.current = {
        ...DEFAULT_VIEW_STATE,
        ...prev,
        ...(movedRange && range ? { logicalRange: { from: range.from, to: range.to } } : {}),
        paneHeights: { ...prev.paneHeights, ...heights },
        priceRanges: { ...prev.priceRanges, ...priceRanges },
      }

      onViewChangeRef.current?.({
        ...(movedRange ? { logicalRange: { from: range.from, to: range.to } } : {}),
        // Merged over what's already stored, not replacing it: an oscillator that isn't on the
        // chart right now keeps its saved height, so re-adding it later brings back the size you
        // left it at rather than the default.
        ...(movedPanes ? { paneHeights: { ...prev.paneHeights, ...heights } } : {}),
        ...(movedScales ? { priceRanges: { ...prev.priceRanges, ...priceRanges } } : {}),
      })
    }

    timeScale.subscribeVisibleLogicalRangeChange(sample)
    return () => timeScale.unsubscribeVisibleLogicalRangeChange(sample)
    // Re-subscribes when the chart is recreated (resetKey) - the old chart, and its subscription,
    // are gone with it.
  }, [resetKey])

  // Keeps every floating pill sitting on its own price line, and every drawing on its own bars.
  // Both are HTML/SVG over a canvas, so nothing tells React when the mapping moves - panning,
  // zooming, autoscaling to a new bar and dragging a level all shift it without any prop changing.
  //
  // ponytail: one rAF loop writing attributes directly, running only while there's something to
  // place. It re-reads coordinates ~60x/s instead of reacting to actual scale changes, and skips
  // React entirely so it costs a transform, not a render. If that ever shows up in a profile, swap
  // it for the chart's own subscribeVisibleLogicalRangeChange plus a ResizeObserver.
  const hasDrawings = drawings.length > 0 || !!draft || !!measure || !!paths?.length
  useEffect(() => {
    if (orders.length === 0 && alerts.length === 0 && !hasDrawings) return
    let raf = 0
    const tick = () => {
      const series = candleSeriesRef.current
      const root = overlayRef.current
      if (series && root) {
        for (const el of root.querySelectorAll<HTMLElement>('[data-price]')) {
          const y = series.priceToCoordinate(Number(el.dataset.price))
          // Off-scale (scrolled out of the visible price range) hides rather than clamps - a pill
          // pinned to the top edge would claim a level is there when it isn't.
          el.style.visibility = y == null ? 'hidden' : 'visible'
          if (y != null) el.style.top = `${y}px`
        }
      }
      paintDrawings(chartRef.current, series, drawLayerRef.current)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [orders.length, alerts.length, hasDrawings])

  // A measurement belongs to the bars it was drawn across. Switching symbol or timeframe replaces
  // those bars under the same anchors, so it is dropped rather than left pointing at whatever now
  // sits at that index.
  useEffect(() => setMeasure(null), [resetKey])

  // Arming a tool has to pause the chart's own pan/zoom BEFORE the press lands: the chart's
  // handler lives on a descendant canvas and sees pointerdown first, so switching it off from
  // inside the handler would be too late to stop it panning under the drag.
  useEffect(() => {
    const chart = chartRef.current
    const container = containerRef.current
    if (!chart || !container) return
    chart.applyOptions({ handleScroll: !tool, handleScale: !tool })
    container.style.cursor = tool ? 'crosshair' : ''
  }, [tool, resetKey])

  // Escape disarms (or drops a half-drawn shape); Delete/Backspace removes the selected drawing.
  // Window-level rather than on the container: the chart canvas never takes focus, so there is no
  // focused element to hang a keydown on.
  useEffect(() => {
    if (!tool && !draft && !selectedId && !measure) return
    const onKey = (e: any) => {
      if (e.key === 'Escape') {
        setTool(null)
        setDraft(null)
        setSelectedId(null)
        if (measureRef.current) {
          chartRef.current?.applyOptions({ handleScroll: true, handleScale: true })
          setMeasure(null)
        }
        return
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId) {
        const el = document.activeElement
        // Never eat a Backspace meant for a qty input or the symbol search.
        if (
          el instanceof HTMLElement &&
          (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)
        )
          return
        e.preventDefault()
        onDrawingsRef.current?.(drawingsRef.current.filter((d: Drawing) => d.id !== selectedId))
        setSelectedId(null)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [tool, draft, selectedId, measure])

  // Live preview lines while the order ticket is open (dotted, distinct from confirmed orders'
  // lines above) - updates as the user edits the dialog, before anything is actually placed.
  useEffect(() => {
    const candles = candleSeriesRef.current
    if (!candles) return
    previewLinesRef.current.forEach((line) => candles.removePriceLine(line))
    previewLinesRef.current = []
    if (previewOrder) {
      previewLinesRef.current.push(
        candles.createPriceLine({
          price: previewOrder.entry,
          color: '#9ca3af',
          lineWidth: 1,
          lineStyle: 1,
          title: previewOrder.direction === 'long' ? 'Buy' : 'Sell',
        }),
      )
      ;(previewOrder.stop_losses ?? []).forEach((price: number, i: number, arr) => {
        previewLinesRef.current.push(
          candles.createPriceLine({
            price,
            color: COLORS.down,
            lineWidth: 1,
            lineStyle: 1,
            title: arr.length > 1 ? `SL${i + 1}` : 'SL',
          }),
        )
      })
      ;(previewOrder.targets ?? []).forEach((price: number, i: number, arr) => {
        previewLinesRef.current.push(
          candles.createPriceLine({
            price,
            color: COLORS.up,
            lineWidth: 1,
            lineStyle: 1,
            title: arr.length > 1 ? `T${i + 1}` : 'Target',
          }),
        )
      })
    }
  }, [previewOrder, resetKey])

  // The hovered bar, falling back to the newest one so the legend reads out the current candle
  // when the pointer is away - same as every charting package. Index, not just the bar, because
  // the change is against the previous close.
  const legendIndex =
    hoverTime == null ? bars.length - 1 : bars.findIndex((b: ReplayBar) => b.time === hoverTime)
  const legendBar = legendIndex >= 0 ? bars[legendIndex] : null

  return (
    <div ref={containerRef} className="absolute inset-0 z-0">
      {bars.length === 0 && (
        <div className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">
          Pick a symbol and start replay.
        </div>
      )}

      {/* Drawing layer. pointer-events-none throughout: selection runs through the same pointer
          handler as the order lines (see hitDrawing), so the canvas underneath keeps every drag,
          click and wheel it would otherwise lose to an SVG sitting on top of it. */}
      <svg
        ref={drawLayerRef}
        className="pointer-events-none absolute inset-0 z-[5] h-full w-full"
        aria-hidden="true"
      >
        <title>Chart drawings</title>
        {paths?.map((p) => (
          <line
            key={p.id}
            data-shape="line"
            data-a={`${barIndexAt(bars, p.from.time as number)},${p.from.price}`}
            data-b={`${barIndexAt(bars, p.to.time as number)},${p.to.price}`}
            stroke={p.color}
            strokeWidth={1.5}
            strokeDasharray="4 3"
            vectorEffect="non-scaling-stroke"
            x1={0}
            y1={0}
            x2={0}
            y2={0}
          />
        ))}
        {drawings.map((d: Drawing) => (
          <DrawnShape key={d.id} drawing={d} selected={d.id === selectedId} />
        ))}
        {draft && <DrawnShape drawing={draft} selected dashed />}
        {measure && <MeasureBox measure={measure} bars={bars} />}
      </svg>

      {/* Top-left stack: the hovered bar's OHLCV, and what drawing tool is armed. One column so
          the two never sit on top of each other. */}
      <div className="pointer-events-none absolute top-2 left-2 z-20 flex flex-col items-start gap-1">
        {legendBar && (
          <OhlcvLegend bar={legendBar} prev={bars[legendIndex - 1] ?? null} blind={!!settings.blind} />
        )}
        {topLeft && <div className="pointer-events-auto">{topLeft}</div>}
        {tool && (
          <div className="rounded border bg-background/90 px-2 py-1 text-[12px] text-muted-foreground shadow-sm backdrop-blur-sm">
            {DRAW_TOOLS[tool].label} — {DRAW_TOOLS[tool].hint.toLowerCase()} · Esc to cancel
          </div>
        )}
        {/* Click-move-click gives no clue that a second click is what ends it, so the band says so
            while it is live, and how to get rid of it once it isn't. */}
        {measure && (
          <div className="rounded border bg-background/90 px-2 py-1 text-[12px] text-muted-foreground shadow-sm backdrop-blur-sm">
            {measure.locked
              ? 'Measure — click anywhere to clear · Esc'
              : 'Measure — click to lock · Esc to cancel'}
          </div>
        )}
      </div>

      {/* Floating controls sitting on their own price lines (TradingView's on-chart position
          widget). Rendered as HTML rather than through the chart, because lightweight-charts'
          price-line titles are plain text - they can show the % but can't hold a button. The
          canvas underneath still owns dragging; these only add the actions. */}
      <div ref={overlayRef} className="pointer-events-none absolute inset-0 z-10">
        {orders.map((order: ReplayOrder) => (
          <PositionPills
            key={order.id}
            order={order}
            lastClose={bars.length ? bars[bars.length - 1].close : null}
            onRemoveLevel={onRemoveLevel}
            onAdjustLegQty={onAdjustLegQty}
            onRequestClose={onRequestClose}
            onCancelPending={onCancelPending}
            onMoveToBreakeven={onMoveToBreakeven}
            readOnly={readOnly}
          />
        ))}
        {alerts.map((a) => (
          <AlertPills key={a.id} alert={a} onRemove={onRemoveAlert} />
        ))}
      </div>

      {ctxMenu && (
        <ContextMenu
          x={ctxMenu.x}
          y={ctxMenu.y}
          price={ctxMenu.price}
          orders={orders}
          onClose={() => setCtxMenu(null)}
          onPlaceLevel={readOnly ? undefined : onPlaceLevel}
          onMoveToBreakeven={onMoveToBreakeven}
          onCancelPending={onCancelPending}
          onAddAlert={onAddAlert}
          onNewOrder={onNewOrder}
          onAdjustOrder={readOnly ? undefined : onAdjustOrder}
        />
      )}
    </div>
  )
})

export default ReplayChart

// One pill per price line, centred 80% of the way along it (`data-price` is what the rAF loop
// above reads for its vertical position). Deliberately NOT at the right end: that is where the
// price scale lives, so a pill there sits half under the axis labels and gets clipped.
//
// `pointer-events-auto` per-pill, since the overlay wrapper is pointer-events-none - the chart
// must keep receiving the drags and clicks that land anywhere else.
// The hovered bar, read out TradingView-style. Prices are plain numbers rather than inr(): the
// axis already carries the currency, and eight ₹ signs in one line is noise. Colour follows the
// candle's own direction (close vs open), so the legend agrees with the bar it describes.
function OhlcvLegend({ bar, prev, blind }: { bar: ReplayBar; prev: ReplayBar | null; blind: boolean }) {
  const up = bar.close >= bar.open
  const tone = up ? 'text-up' : 'text-down'
  const change = prev ? bar.close - prev.close : null
  const changePct = prev && prev.close && change !== null ? (change / prev.close) * 100 : null

  return (
    <div className="flex flex-wrap items-center gap-x-2 rounded border bg-background/85 px-2 py-1 text-[12px] tabular-nums shadow-sm backdrop-blur-sm">
      {!blind && <span className="text-muted-foreground">{stamp(bar)}</span>}
      {(
        [
          ['O', bar.open],
          ['H', bar.high],
          ['L', bar.low],
          ['C', bar.close],
        ] as [string, number][]
      ).map(([label, value]) => (
        <span key={label}>
          <span className="text-muted-foreground">{label}</span> <span className={tone}>{price(value)}</span>
        </span>
      ))}
      {change != null && (
        <span className={tone}>
          {change >= 0 ? '+' : ''}
          {price(change)} ({change >= 0 ? '+' : ''}
          {changePct?.toFixed(2)}%)
        </span>
      )}
      <span>
        <span className="text-muted-foreground">Vol</span> <span className={tone}>{compact(bar.volume)}</span>
      </span>
    </div>
  )
}

// Intraday bars key on a unix timestamp and daily ones on a "YYYY-MM-DD" business day, so the
// legend follows the axis: date only for daily, date + time for intraday. UTC getters, because
// intraday bar times are pre-shifted to IST and the chart renders them as UTC (see minute_data.py).
const stamp = (bar: ReplayBar) =>
  typeof bar.time === 'number'
    ? new Date(bar.time * 1000).toISOString().slice(0, 16).replace('T', ' ')
    : (bar.date ?? bar.time)

// Two decimals, thousands separated - the axis format minus the ₹.
const price = (v: number) =>
  v == null ? '—' : v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

const PILL =
  'absolute left-[80%] -translate-x-1/2 -translate-y-1/2 pointer-events-auto flex items-center ' +
  'rounded border bg-background/90 text-[12px] whitespace-nowrap tabular-nums shadow-sm backdrop-blur-sm'

function PillButton({
  label,
  title,
  onClick,
  className = '',
}: {
  label: ReactNode
  title?: string
  onClick?: () => void
  className?: string
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={onClick}
      className={`px-1.5 py-0.5 hover:bg-muted ${className}`}
    >
      {label}
    </button>
  )
}

// One leg of either ladder, with its quantity editable in place. Enter (or blur) commits, Escape
// reverts. `draft` is null whenever the input is showing the committed value, so a REJECTED edit
// (see orderEngine's setLegQty - the legs on one side can't sum past the position) needs nothing
// but clearing it: the input snaps straight back to the leg's unchanged qty.
function LegPill({
  order,
  leg,
  label,
  kind,
  pct,
  tone,
  onRemoveLevel,
  onAdjustLegQty,
  readOnly,
}: {
  order: ReplayOrder
  leg: ReplayLeg
  label: string
  kind: 'stopLoss' | 'target'
  /** Formats a price as its distance from entry - the caller owns the trade context. */
  pct: (price: number) => string
  tone?: string
  onRemoveLevel?: (orderId: string, kind: 'stopLoss' | 'target', legId: string) => void
  onAdjustLegQty?: (orderId: string, kind: 'stopLoss' | 'target', legId: string, qty: number) => void
  readOnly?: boolean
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const commit = () => {
    const qty = Number(draft)
    if (draft != null && draft.trim() !== '' && qty !== leg.qty) onAdjustLegQty?.(order.id, kind, leg.id, qty)
    setDraft(null)
  }
  if (readOnly) {
    return (
      <div data-price={leg.price} className={`${PILL} ${tone}`}>
        <span className="px-1.5 py-0.5">
          {label} {leg.qty} {pct(leg.price)}
        </span>
      </div>
    )
  }

  return (
    <div data-price={leg.price} className={`${PILL} ${tone}`}>
      <span className="py-0.5 pl-1.5">{label}</span>
      <input
        value={draft ?? String(leg.qty)}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
          if (e.key === 'Escape') {
            setDraft(null)
            e.currentTarget.blur()
          }
        }}
        onBlur={commit}
        inputMode="numeric"
        title={`Quantity (of ${order.quantity}) - Enter to apply`}
        aria-label={`${label} quantity`}
        className="mx-1 w-8 rounded bg-transparent py-0.5 text-center tabular-nums outline-none hover:bg-muted focus:bg-muted"
      />
      <span className="py-0.5 pr-1.5">{pct(leg.price)}</span>
      <PillButton
        label="✕"
        title={`Remove ${label}`}
        onClick={() => onRemoveLevel?.(order.id, kind, leg.id)}
        className="border-l"
      />
    </div>
  )
}

const ALERT_COLOR = '#f59e0b'
const ALERT_PILL =
  'absolute left-[62%] -translate-x-1/2 -translate-y-1/2 pointer-events-auto flex items-center ' +
  'rounded border bg-background/90 text-[12px] whitespace-nowrap tabular-nums shadow-sm backdrop-blur-sm'

/** A pill on each alert level: what it watches, and ✕ to delete it. Drag the line to move it. */
function AlertPills({ alert, onRemove }: { alert: ChartAlert; onRemove?: (id: number) => void }) {
  const tone = alert.active ? 'border-warning/70 text-warning' : 'border-dashed text-muted-foreground'
  const word =
    CHART_ALERT_KINDS.find(([k]) => k === alert.condition)?.[1] ??
    (alert.condition ?? 'crossing').replace(/_/g, ' ')
  return (
    <>
      {(['price', 'price2'] as const).map((which) =>
        alert[which] == null ? null : (
          <div
            key={which}
            data-price={alert[which]}
            className={`${ALERT_PILL} ${tone}`}
            title={`${alert.note ? `${alert.note} - ` : ''}drag the line to move it${alert.active ? '' : ' (paused)'}`}
          >
            <span className="flex items-center gap-1 px-1.5 py-0.5">
              <BellIcon className="size-3" />
              {word} {inr(alert[which]!)}
              {!alert.active && ' · paused'}
            </span>
            {onRemove && (
              <PillButton
                label="✕"
                title="Delete alert"
                onClick={() => onRemove(alert.id)}
                className="border-l"
              />
            )}
          </div>
        ),
      )}
    </>
  )
}

function PositionPills({
  order,
  lastClose,
  onRemoveLevel,
  onAdjustLegQty,
  onRequestClose,
  onCancelPending,
  onMoveToBreakeven,
  readOnly,
}: {
  order: ReplayOrder
  /** The current bar's close, for the live P&L on the pill. */
  lastClose?: number | null
  onRemoveLevel?: (orderId: string, kind: 'stopLoss' | 'target', legId: string) => void
  onAdjustLegQty?: (orderId: string, kind: 'stopLoss' | 'target', legId: string, qty: number) => void
  onRequestClose?: (order: ReplayOrder) => void
  onCancelPending?: (orderId: string) => void
  onMoveToBreakeven?: (orderId: string) => void
  readOnly?: boolean
}) {
  const pending = order.status === 'pending'
  const pct = (price: number) =>
    pctFromEntry({ direction: order.direction, entry_price: order.entryPrice, exit_price: price })
  const { rr } = riskReward({
    direction: order.direction,
    entryPrice: order.entryPrice,
    stopLosses: order.stopLosses,
    targets: order.targets,
  })

  return (
    <>
      {/* Entry line: the position's own controls. Pending gets a dashed amber pill matching its
          entry line's dashed amber; filled positions get the neutral one. */}
      <div
        data-price={order.entryPrice}
        className={`${PILL} ${pending ? 'border-dashed border-warning/70 text-warning' : 'border-primary/60'}`}
      >
        <span className="border-r px-1.5 py-0.5 font-medium">
          {order.draft
            ? `Order${order.quantity ? ` ${order.quantity}` : ''}`
            : pending
              ? `Limit ${order.quantity}`
              : `${order.quantity}  ${pct(lastClose ?? 0)}`}
        </span>
        {/* Move-to-breakeven only makes sense once the position has an SL to move. Absent for
            pending orders (nothing to move to what isn't entered yet) and for open positions
            without any stop leg. */}
        {!readOnly && !pending && order.stopLosses?.length > 0 && (
          <PillButton
            label="BE"
            title="Move stop-loss to breakeven"
            onClick={() => onMoveToBreakeven?.(order.id)}
          />
        )}
        {/* Blended across every leg on both ladders (see orderEngine's riskReward) - the same
            number the order ticket showed before this was placed. Absent until BOTH a stop and a
            target exist, since a ratio with one side missing isn't a ratio. */}
        {rr != null && (
          <span className="border-l px-1.5 py-0.5 text-muted-foreground" title="Risk / reward">
            {rr.toFixed(2)}R
          </span>
        )}
        {!readOnly && (
          <PillButton
            label="✕"
            title={
              order.draft ? 'Clear the order ticket' : pending ? 'Cancel pending order' : 'Close position'
            }
            className="border-l"
            onClick={() => (pending ? onCancelPending?.(order.id) : onRequestClose?.(order))}
          />
        )}
      </div>

      {/* One pill per leg on each ladder. Removing a leg only drops its protection - it never
          closes any part of the position (see BarReplay's removeLevel). */}
      {(order.targets ?? []).map((leg: ReplayLeg, i: number, arr) => (
        <LegPill
          key={leg.id}
          order={order}
          leg={leg}
          kind="target"
          label={arr.length > 1 ? `T${i + 1}` : 'T'}
          pct={pct}
          readOnly={readOnly}
          tone="border-up/60 text-up"
          onRemoveLevel={onRemoveLevel}
          onAdjustLegQty={onAdjustLegQty}
        />
      ))}
      {(order.stopLosses ?? []).map((leg: ReplayLeg, i: number, arr) => (
        <LegPill
          key={leg.id}
          order={order}
          leg={leg}
          kind="stopLoss"
          label={arr.length > 1 ? `SL${i + 1}` : 'SL'}
          pct={pct}
          readOnly={readOnly}
          tone="border-down/60 text-down"
          onRemoveLevel={onRemoveLevel}
          onAdjustLegQty={onAdjustLegQty}
        />
      ))}
    </>
  )
}

// Right-click menu at the pointer - the single entry point for adding SL/target legs, moving
// stops to breakeven, and cancelling pendings. Deliberately not a shadcn ContextMenu component:
// there's no <ContextMenu> in this UI kit, and this menu is small enough that a bare positioned
// div with click-outside dismissal is a smaller diff than porting one in.
//
// One section per order: single-position sessions collapse to one section (the common case),
// multi-position sessions still work without any nearest-position guessing.
function ContextMenu({
  x,
  y,
  price,
  orders,
  onClose,
  onPlaceLevel,
  onMoveToBreakeven,
  onCancelPending,
  onAddAlert,
  onNewOrder,
  onAdjustOrder,
}: {
  /** Where the right-click landed, in container pixels, and the price under it. */
  x: number
  y: number
  price: number
  orders: ReplayOrder[]
  onClose: () => void
  onPlaceLevel?: (orderId: string, kind: 'stopLoss' | 'target', price: number) => void
  onMoveToBreakeven?: (orderId: string) => void
  onCancelPending?: (orderId: string) => void
  onAddAlert?: (price: number, kind: ChartAlertKind) => void
  onNewOrder?: (direction: 'long' | 'short', price: number | null) => void
  onAdjustOrder?: (
    orderId: string,
    field: 'entry' | 'stopLoss' | 'target',
    price: number,
    legId: string,
  ) => void
}) {
  useEffect(() => {
    const onKey = (e: any) => e.key === 'Escape' && onClose()
    const onClick = () => onClose()
    // Delay attaching the outside-click listener a tick - otherwise the same click that opened
    // the menu (contextmenu fires first, then click on many systems) immediately dismisses it.
    const id = setTimeout(() => window.addEventListener('click', onClick), 0)
    window.addEventListener('keydown', onKey)
    return () => {
      clearTimeout(id)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('click', onClick)
    }
  }, [onClose])

  // Keep the menu inside the chart: measured after it renders (its height depends on which
  // sections apply), it opens up and/or left of the pointer when there's no room below/right, like
  // a native menu, and is clamped to a 4px margin. Taller than the chart, it scrolls. Hidden until
  // placed so it never flashes at the unclamped spot.
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number; maxHeight: number } | null>(null)
  useLayoutEffect(() => {
    const el = ref.current
    const box = el?.offsetParent as HTMLElement | null
    if (!el || !box) return
    const M = 4
    const maxHeight = box.clientHeight - 2 * M
    const w = el.offsetWidth
    const h = Math.min(el.scrollHeight, maxHeight)
    const left = x + w + M > box.clientWidth ? x - w : x
    const top = y + h + M > box.clientHeight ? y - h : y
    setPos({
      left: Math.max(M, Math.min(left, box.clientWidth - w - M)),
      top: Math.max(M, Math.min(top, box.clientHeight - h - M)),
      maxHeight,
    })
  }, [x, y])

  // A read-only chart passes no onPlaceLevel: its positions are a record, so no level actions
  // a ticket's draft gets the same level actions as a position, plus "entry here"
  const openOrders = onPlaceLevel ? orders.filter((o) => o.status === 'open' || o.draft) : []
  const pendingOrders = onPlaceLevel ? orders.filter((o) => o.status === 'pending' && !o.draft) : []
  const hasAny = openOrders.length + pendingOrders.length > 0 || !!onAddAlert || !!onNewOrder
  if (!hasAny) return null

  const label = (o: ReplayOrder) => `${o.direction} ${o.quantity} @ ${inr(o.entryPrice)}`
  return (
    <div
      ref={ref}
      className="absolute z-30 min-w-56 overflow-y-auto rounded-md border bg-popover p-1 text-sm shadow-md"
      style={
        pos
          ? { left: pos.left, top: pos.top, maxHeight: pos.maxHeight }
          : { left: x, top: y, visibility: 'hidden' }
      }
      // Stop propagation so a click on the menu itself doesn't fire the outside-click dismisser.
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="px-2 py-1 text-xs text-muted-foreground">At {inr(price)}</div>
      {onNewOrder && (
        // First: on a stock you don't hold, starting a trade is the reason to right-click at all.
        <div className="border-t pt-1 first:border-t-0">
          <div className="flex items-center gap-1.5 px-2 py-0.5 text-[11px] uppercase text-muted-foreground">
            Trade here
          </div>
          <MenuItem onClick={() => (onNewOrder('long', price), onClose())}>
            <span className="text-up">Buy limit</span> at {inr(price)}
          </MenuItem>
          <MenuItem onClick={() => (onNewOrder('short', price), onClose())}>
            <span className="text-down">Sell limit</span> at {inr(price)}
          </MenuItem>
          <MenuItem onClick={() => (onNewOrder('long', null), onClose())}>
            <span className="text-up">Buy</span> at market
          </MenuItem>
          <MenuItem onClick={() => (onNewOrder('short', null), onClose())}>
            <span className="text-down">Sell</span> at market
          </MenuItem>
        </div>
      )}
      {onAddAlert && (
        <div className="border-t pt-1 first:border-t-0">
          <div className="flex items-center gap-1.5 px-2 py-0.5 text-[11px] uppercase text-muted-foreground">
            <BellIcon className="size-3" style={{ color: ALERT_COLOR }} /> Alert here
          </div>
          {CHART_ALERT_KINDS.map(([kind, label]) => (
            <MenuItem key={kind} onClick={() => (onAddAlert(price, kind), onClose())}>
              {label}
              {kind.endsWith('_channel') && <span className="ml-1.5 text-xs text-muted-foreground">±1%</span>}
            </MenuItem>
          ))}
        </div>
      )}
      {openOrders.map((order: ReplayOrder) => (
        <div key={order.id} className="border-t pt-1 first:border-t-0">
          <div className="px-2 py-0.5 text-[11px] uppercase text-muted-foreground">
            {order.draft
              ? `New order · ${order.direction === 'long' ? 'buy' : 'sell'} (ticket)`
              : label(order)}
          </div>
          {order.draft && onAdjustOrder && (
            <MenuItem onClick={() => (onAdjustOrder(order.id, 'entry', price, ''), onClose())}>
              Entry here (limit)
            </MenuItem>
          )}
          <MenuItem onClick={() => (onPlaceLevel?.(order.id, 'stopLoss', price), onClose())}>
            Add stop-loss here
          </MenuItem>
          <MenuItem onClick={() => (onPlaceLevel?.(order.id, 'target', price), onClose())}>
            Add target here
          </MenuItem>
          {!order.draft && order.stopLosses?.length > 0 && (
            <MenuItem onClick={() => (onMoveToBreakeven?.(order.id), onClose())}>
              Move stop to breakeven
            </MenuItem>
          )}
        </div>
      ))}
      {pendingOrders.map((order: ReplayOrder) => (
        <div key={order.id} className="border-t pt-1">
          <div className="px-2 py-0.5 text-[11px] uppercase text-muted-foreground">
            {label(order)} · pending
          </div>
          <MenuItem onClick={() => (onCancelPending?.(order.id), onClose())}>Cancel pending</MenuItem>
        </div>
      ))}
    </div>
  )
}

function MenuItem({ onClick, children }: { onClick?: () => void; children?: ReactNode }) {
  return (
    <button
      type="button"
      className="block w-full rounded px-2 py-1 text-left hover:bg-muted"
      onClick={onClick}
    >
      {children}
    </button>
  )
}
