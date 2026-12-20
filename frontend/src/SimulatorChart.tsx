// The Simulator's candle chart: today's 5-minute bars so far, the chosen strategy's trades on them and,
// along the bottom, what mood the market was in. The chart is made once per stock and fed new data, so
// zoom and scroll survive the redraws.
import { useEffect, useRef } from 'react'
import {
  CandlestickSeries,
  HistogramSeries,
  LineSeries,
  createChart,
  createSeriesMarkers,
} from 'lightweight-charts'
import type {
  IChartApi,
  IPriceLine,
  ISeriesApi,
  ISeriesMarkersPluginApi,
  SeriesMarker,
  Time,
  UTCTimestamp,
} from 'lightweight-charts'
import { useChartColors } from '@/design-system'
import { ascending } from '@/lib/chartData'
import { barOf, look, moodAt, price } from '@/lib/simulator'
import type { SimStock, SimStrategy } from '@/services/api'

const at = (t: number) => barOf(t) as UTCTimestamp
const BARS = 75 // 5-minute bars in a session

type Parts = {
  chart: IChartApi
  candles: ISeriesApi<'Candlestick'>
  moods: ISeriesApi<'Histogram'>
  markers: ISeriesMarkersPluginApi<Time>
  paths: ISeriesApi<'Line'>[]
  drawn: string
  held: IPriceLine | null
}

export default function SimulatorChart({
  stock,
  strategy,
  day,
  className = 'h-80',
}: {
  stock: SimStock
  strategy?: SimStrategy
  day: string
  className?: string
}) {
  const COLORS = useChartColors()
  const box = useRef<HTMLDivElement>(null)
  const parts = useRef<Parts | null>(null)

  useEffect(() => {
    if (!box.current) return
    const chart = createChart(box.current, {
      autoSize: true,
      layout: { background: { color: 'transparent' }, textColor: COLORS.mutedText, attributionLogo: false },
      grid: { vertLines: { visible: false }, horzLines: { color: COLORS.grid } },
      timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.08, bottom: 0.12 } },
      localization: { priceFormatter: price },
    })
    const candles = chart.addSeries(CandlestickSeries, {
      upColor: COLORS.up,
      downColor: COLORS.down,
      wickUpColor: COLORS.up,
      wickDownColor: COLORS.down,
      borderVisible: false,
    })
    const moods = chart.addSeries(HistogramSeries, {
      priceScaleId: 'mood',
      priceLineVisible: false,
      lastValueVisible: false,
    })
    moods.priceScale().applyOptions({ scaleMargins: { top: 0.97, bottom: 0 } })
    // the whole session's width from the start, so the bars fill in rather than shrink
    chart.timeScale().setVisibleLogicalRange({ from: -1, to: BARS })
    parts.current = {
      chart,
      candles,
      moods,
      markers: createSeriesMarkers(candles, []),
      paths: [],
      drawn: '',
      held: null,
    }
    return () => {
      parts.current = null
      chart.remove()
    }
  }, [COLORS, stock.symbol, day])

  useEffect(() => {
    const p = parts.current
    if (!p) return
    p.candles.setData(
      ascending(
        stock.bars.map(([t, open, high, low, close]) => ({
          time: t as UTCTimestamp,
          open,
          high,
          low,
          close,
        })),
      ),
    )
    p.moods.setData(
      ascending(
        stock.bars.flatMap(([t]) => {
          const m = moodAt(stock, t)
          return m ? [{ time: t as UTCTimestamp, value: 1, color: look(m).color }] : []
        }),
      ),
    )

    const first = stock.bars[0]?.[0] ?? Infinity
    const trades = (strategy?.trades ?? []).filter((t) => t[0] === stock.symbol && t[1] >= first)
    const held = strategy?.positions.find((x) => x.symbol === stock.symbol)
    // the marks change only when an order fills: leave them alone otherwise
    const key = JSON.stringify([strategy?.name, trades, held?.since, held?.qty, held?.avg])
    if (key === p.drawn) return
    p.drawn = key
    const mark = (t: number, qty: number): SeriesMarker<Time> => ({
      time: at(t),
      position: qty > 0 ? 'belowBar' : 'aboveBar',
      shape: qty > 0 ? 'arrowUp' : 'arrowDown',
      color: qty > 0 ? COLORS.accent : COLORS.text,
      text: `${qty > 0 ? 'Buy' : 'Sell'} ${Math.abs(qty)}`,
    })
    p.markers.setMarkers(
      inOrder([
        ...trades.flatMap((t) => [mark(t[1], t[3]), mark(t[2], -t[3])]),
        ...(held ? [mark(held.since, held.qty)] : []),
      ]),
    )
    for (const s of p.paths) p.chart.removeSeries(s)
    p.paths = trades
      .filter((t) => at(t[1]) < at(t[2]))
      .map((t) => {
        const line = p.chart.addSeries(LineSeries, {
          color: t[6] >= 0 ? COLORS.up : COLORS.down,
          lineWidth: 1,
          lineStyle: 2,
          priceLineVisible: false,
          lastValueVisible: false,
          crosshairMarkerVisible: false,
          autoscaleInfoProvider: () => null,
        })
        line.setData([
          { time: at(t[1]), value: t[4] },
          { time: at(t[2]), value: t[5] },
        ])
        return line
      })
    if (p.held) p.candles.removePriceLine(p.held)
    p.held = held
      ? p.candles.createPriceLine({
          price: held.avg,
          color: COLORS.accent,
          lineWidth: 1,
          lineStyle: 2,
          axisLabelVisible: true,
          title: held.qty > 0 ? 'Bought' : 'Sold',
        })
      : null
  }, [stock, strategy, COLORS, day])

  return (
    <div
      ref={box}
      role="img"
      aria-label={`${stock.symbol}, 5-minute candles so far today`}
      className={className}
    />
  )
}

/** Markers in time order. Two may share a bar, so ascending() (one per time) is not for them. */
const inOrder = (xs: SeriesMarker<Time>[]) => xs.sort((a, b) => Number(a.time) - Number(b.time))
